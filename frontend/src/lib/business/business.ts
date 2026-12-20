import { activeClosures } from "@/lib/admin/closures";
import { readSchedule } from "@/lib/admin/schedule";
import { apiDelete, apiGet, apiPost, fileToDataUrl } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { tone } from "@/lib/tones";
import type {
    ApplicationDocument,
    ApplicationStatus,
    BusinessApplication,
    BusinessType,
    ExtendedBusinessApplication,
} from "@/types/business";
import type { ClosureKind, RoadClosure } from "@/types/road-closure";
import type { ConstructionSchedule } from "@/types/schedule";
import type { BusinessProfile } from "@/types/user";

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

/** Load applications visible to the signed-in user from GET /business/applications (own or admin queue). */
export async function loadApplications(): Promise<ExtendedBusinessApplication[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
        applicationsCache = [];
        emit();
        return applicationsCache;
    }
    applicationsCache = await apiGet<ExtendedBusinessApplication[]>("/business/applications");
    emit();
    return applicationsCache;
}

/** Load active premises owned by the current signed-in user. */
export async function loadOwnPremises(): Promise<BusinessProfile[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user?.id) {
        ownPremisesCache = [];
        emit();
        return ownPremisesCache;
    }
    ownPremisesCache = await apiGet<BusinessProfile[]>("/business/premises");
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

async function encodeFiles(files: File[]): Promise<Array<{ name: string; dataUrl: string }>> {
    return Promise.all(
        files.map(async (file) => ({
            name: file.name,
            dataUrl: await fileToDataUrl(file),
        })),
    );
}

/** Upload supporting files through the API to the private business-documents bucket. */
export async function uploadApplicationDocuments(files: File[]): Promise<ApplicationDocument[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user?.id) throw new Error("Sign in to upload supporting documents.");
    if (files.length < 1 || files.length > 5) {
        throw new Error("Attach between 1 and 5 supporting documents.");
    }
    return apiPost<ApplicationDocument[]>("/business/documents", { files: await encodeFiles(files) });
}

/** Create short-lived signed URLs for private application documents. */
export async function getApplicationDocumentUrls(paths: string[]): Promise<Record<string, string>> {
    if (paths.length === 0) return {};
    return apiPost<Record<string, string>>("/business/documents/signed-urls", { paths });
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
    documentItems?: ApplicationDocument[];
};

/** Submit an application through the API; the server uploads files and calls the DB RPC. */
export async function submitApplication(input: NewApplicationInput): Promise<ExtendedBusinessApplication> {
    if (!input.files || input.files.length === 0) {
        const docs = input.documentItems ?? [];
        if (docs.length < 1 || docs.length > 5) {
            throw new Error("Attach between 1 and 5 supporting documents (PDF, JPEG, or PNG).");
        }
    }
    const files = input.files && input.files.length > 0 ? await encodeFiles(input.files) : undefined;
    const created = await apiPost<ExtendedBusinessApplication>("/business/applications", {
        kind: input.kind ?? "account",
        businessName: input.businessName.trim(),
        registrationNumber: input.registrationNumber.trim(),
        businessType: input.businessType,
        contactPhone: input.contactPhone.trim(),
        premiseAddress: input.premiseAddress.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
        documents: input.documentItems,
        files,
    });
    await loadApplications();
    return applicationsCache.find((item) => item.id === created.id) ?? created;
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

/** Soft-remove an owned premise through the API. */
export async function removePremise(_owner: string, id: string): Promise<void> {
    await apiDelete(`/business/premises/${encodeURIComponent(id)}`);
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
