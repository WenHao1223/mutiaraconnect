import { activeClosures } from "@/lib/admin/closures";
import { readSchedule } from "@/lib/admin/schedule";
import {
    mapBusinessApplication,
    mapPremise,
    type DbApplicationDocument,
    type DbApplicationQueueRow,
    type DbPremiseRow,
    type ExtendedBusinessApplication,
} from "@/lib/mappers";
import { assertNoError, createSignedUrls, sanitizeStorageFileName, supabase } from "@/lib/supabase";
import { tone } from "@/lib/tones";
import type { ApplicationStatus, BusinessApplication, BusinessType } from "@/types/business";
import type { ClosureKind, RoadClosure } from "@/types/road-closure";
import type { ConstructionSchedule } from "@/types/schedule";
import type { BusinessProfile } from "@/types/user";

const APPLICATION_SELECT =
    "application_id, kind, status, applicant_id, applicant_name, applicant_email, business_name, reg_no, business_type, contact_phone, premise_address, latitude, longitude, submitted_at, rejection_reason, reviewed_by_name, reviewed_at, documents";

let applicationsCache: ExtendedBusinessApplication[] = [];
let ownPremisesCache: BusinessProfile[] = [];
const listeners = new Set<() => void>();

function emit() {
    listeners.forEach((listener) => listener());
}

export function subscribeBusinessData(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export const businessTypeLabels: Record<BusinessType, string> = {
    food_beverage: "Food & beverage",
    retail: "Retail",
    services: "Services",
    health: "Health & wellness",
    lodging: "Lodging",
    other: "Other",
};

export const applicationStatusMeta: Record<ApplicationStatus, { label: string; badge: string }> = {
    pending: { label: "Pending review", badge: tone.warning },
    approved: { label: "Approved", badge: tone.success },
    rejected: { label: "Rejected", badge: tone.danger },
};

/** Load applications visible to the signed-in user from V_APPLICATION_QUEUE (own or admin queue). */
export async function loadApplications(): Promise<ExtendedBusinessApplication[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
        applicationsCache = [];
        emit();
        return applicationsCache;
    }
    const { data, error } = await supabase
        .from("v_application_queue")
        .select(APPLICATION_SELECT)
        .order("submitted_at", { ascending: false });
    assertNoError(error, "Could not load business applications.");
    applicationsCache = ((data ?? []) as DbApplicationQueueRow[]).map(mapBusinessApplication);
    emit();
    return applicationsCache;
}

/** Load active premises owned by the current signed-in user. */
export async function loadOwnPremises(): Promise<BusinessProfile[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user?.id;
    if (!userId) {
        ownPremisesCache = [];
        emit();
        return ownPremisesCache;
    }
    const { data, error } = await supabase
        .from("business_premises")
        .select("premise_id, owner_id, name, reg_no, business_type, address, latitude, longitude, is_active, created_at")
        .eq("owner_id", userId)
        .eq("is_active", true)
        .order("created_at", { ascending: true });
    assertNoError(error, "Could not load your business premises.");
    ownPremisesCache = ((data ?? []) as DbPremiseRow[]).map(mapPremise);
    emit();
    return ownPremisesCache;
}

export const readApplications = (): ExtendedBusinessApplication[] => applicationsCache;

export const isAccountApplication = (application: BusinessApplication) => application.kind !== "premise";

/** Latest business-account application for the given applicant (email or UUID). */
export function findApplication(applicant?: string): ExtendedBusinessApplication | undefined {
    if (!applicant) return undefined;
    const target = applicant.trim().toLowerCase();
    return applicationsCache.find(
        (application) =>
            isAccountApplication(application) &&
            (application.applicantId.toLowerCase() === target ||
                application.applicant.toLowerCase() === target ||
                application.email?.toLowerCase() === target),
    );
}

/** A business account's requests to add another premise, newest first. */
export function premiseRequestsFor(owner?: string): ExtendedBusinessApplication[] {
    if (!owner) return [];
    const target = owner.trim().toLowerCase();
    return applicationsCache.filter(
        (application) =>
            !isAccountApplication(application) &&
            (application.applicantId.toLowerCase() === target ||
                application.applicant.toLowerCase() === target ||
                application.email?.toLowerCase() === target),
    );
}

export function applicationForPremise(
    owner: string,
    premise: Pick<BusinessProfile, "name" | "latitude" | "longitude">,
): ExtendedBusinessApplication | undefined {
    const target = owner.trim().toLowerCase();
    return applicationsCache.find(
        (application) =>
            application.status === "approved" &&
            (application.applicantId.toLowerCase() === target ||
                application.applicant.toLowerCase() === target ||
                application.email?.toLowerCase() === target) &&
            application.businessName === premise.name &&
            Math.abs(application.latitude - premise.latitude) < 0.0005 &&
            Math.abs(application.longitude - premise.longitude) < 0.0005,
    );
}

/** Upload supporting files to private `business-documents/<userId>/<file>`. */
export async function uploadApplicationDocuments(files: File[]): Promise<DbApplicationDocument[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user?.id;
    if (!userId) throw new Error("Sign in to upload supporting documents.");
    if (files.length < 1 || files.length > 5) {
        throw new Error("Attach between 1 and 5 supporting documents.");
    }

    const uploaded: DbApplicationDocument[] = [];
    try {
        for (const file of files) {
            const safeName = sanitizeStorageFileName(file.name);
            const path = `${userId}/${safeName}`;
            const { error } = await supabase.storage
                .from("business-documents")
                .upload(path, file, {
                    contentType: file.type || "application/octet-stream",
                    upsert: false,
                });
            assertNoError(error, `Could not upload ${file.name}.`);
            uploaded.push({ name: file.name, path });
        }
    } catch (err) {
        // Clean up any files already uploaded during this failed batch.
        if (uploaded.length > 0) {
            await supabase.storage
                .from("business-documents")
                .remove(uploaded.map((item) => item.path));
        }
        throw err;
    }
    return uploaded;
}

/** Create short-lived signed URLs for private application documents. */
export async function getApplicationDocumentUrls(paths: string[]): Promise<Record<string, string>> {
    return createSignedUrls("business-documents", paths);
}

export type NewApplicationInput = {
    kind?: "account" | "premise";
    businessName: string;
    registrationNumber: string;
    businessType: BusinessType;
    contactPhone: string;
    premiseAddress: string;
    latitude: number;
    longitude: number;
    /** Uploaded supporting files (required by FN_SUBMIT_BUSINESS_APPLICATION). */
    files?: File[];
    /** Already-uploaded document references ({ name, path }). */
    documentItems?: DbApplicationDocument[];
};

/** Submit an application via FN_SUBMIT_BUSINESS_APPLICATION (DB writes notification). */
export async function submitApplication(input: NewApplicationInput): Promise<ExtendedBusinessApplication> {
    let docs = input.documentItems ?? [];
    if (input.files && input.files.length > 0) {
        docs = await uploadApplicationDocuments(input.files);
    }
    if (docs.length < 1 || docs.length > 5) {
        throw new Error("Attach between 1 and 5 supporting documents (PDF, JPEG, or PNG).");
    }

    const kind = input.kind ?? "account";
    const { data: appId, error } = await supabase.rpc("fn_submit_business_application", {
        p_kind: kind,
        p_business_name: input.businessName.trim(),
        p_reg_no: input.registrationNumber.trim(),
        p_business_type: input.businessType,
        p_contact_phone: input.contactPhone.trim(),
        p_address: input.premiseAddress.trim(),
        p_latitude: input.latitude,
        p_longitude: input.longitude,
        p_documents: docs,
    });
    if (error) {
        // Clean up newly uploaded files if the RPC rejects the submission.
        if (input.files && input.files.length > 0 && docs.length > 0) {
            await supabase.storage
                .from("business-documents")
                .remove(docs.map((item) => item.path));
        }
        assertNoError(error, "Could not submit business application.");
    }

    await loadApplications();
    const created = applicationsCache.find((item) => item.id === (appId as string));
    if (created) return created;
    throw new Error("Application submitted, but could not reload its details. Refresh the page.");
}

/** Cached premises for the signed-in owner. */
export function readPremises(owner?: string): BusinessProfile[] {
    void owner;
    return ownPremisesCache;
}

/** Returns empty array — removed premises are filtered server-side by IS_ACTIVE = TRUE. */
export function readRemovedPremiseIds(owner?: string): string[] {
    void owner;
    return [];
}

/** Soft-remove an owned premise via FN_REMOVE_PREMISE. */
export async function removePremise(_owner: string, id: string): Promise<void> {
    const { error } = await supabase.rpc("fn_remove_premise", { p_premise_id: id });
    assertNoError(error, "Could not remove business premise.");
    await loadOwnPremises();
}

/** Owner's current active premises (from auth profile or cached own premises query). */
export function premisesFor(_owner: string | undefined, seeded: BusinessProfile[] = []): BusinessProfile[] {
    if (ownPremisesCache.length > 0) return ownPremisesCache;
    return seeded;
}

/** Closures and access notices businesses should still see: not ended and not past endAt. */
export function currentNotices(): RoadClosure[] {
    const now = Date.now();
    return activeClosures().filter((closure) => new Date(closure.endAt).getTime() >= now);
}

/** Construction works near a premise that aren't finished yet (matches area name). */
export function worksNear(premise: BusinessProfile): ConstructionSchedule[] {
    const now = Date.now();
    const address = premise.address.toLowerCase();
    return readSchedule().filter(
        (item) =>
            item.status !== "completed" &&
            new Date(item.endsAt).getTime() >= now &&
            address.includes(item.area.toLowerCase()),
    );
}

/** Colours per notice type, matching the announcement bell's closure / construction / general tags. */
export const noticeTypeStyles: Record<ClosureKind | "construction", { label: string; tag: string; edge: string }> = {
    closure: { label: "Road closure", tag: tone.danger, edge: "border-l-destructive" },
    construction: { label: "Construction", tag: tone.warning, edge: "border-l-hazard" },
    access: { label: "Access info", tag: tone.info, edge: "border-l-info" },
};
