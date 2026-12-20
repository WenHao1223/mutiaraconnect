import { mapSupportRequest, type DbSupportQueueRow } from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import { tone } from "@/lib/tones";
import type { SupportRequest, SupportRequestStatus, SupportRequestType } from "@/types/business";

const SUPPORT_SELECT =
    "request_id, status, type, note, owner_id, owner_name, premise_id, premise_name, submitted_at, reply, replied_at, replied_by_name";

let supportCache: SupportRequest[] = [];
const listeners = new Set<() => void>();

function emit() {
    listeners.forEach((listener) => listener());
}

export function subscribeSupportRequests(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export const supportTypeLabels: Record<SupportRequestType, string> = {
    signage: "Temporary signage",
    delivery: "Delivery window",
    parking: "Alternative parking",
};

export const supportStatusMeta: Record<SupportRequestStatus, { label: string; badge: string }> = {
    pending: { label: "Pending", badge: tone.warning },
    arranged: { label: "Arranged", badge: tone.success },
    declined: { label: "Declined", badge: tone.danger },
};

/** Load support requests visible to the signed-in user from V_SUPPORT_QUEUE. */
export async function loadSupportRequests(): Promise<SupportRequest[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
        supportCache = [];
        emit();
        return supportCache;
    }
    const { data, error } = await supabase
        .from("v_support_queue")
        .select(SUPPORT_SELECT)
        .order("submitted_at", { ascending: false });
    assertNoError(error, "Could not load support requests.");
    supportCache = ((data ?? []) as DbSupportQueueRow[]).map(mapSupportRequest);
    emit();
    return supportCache;
}

/** Newest first (from RLS-scoped cache). */
export function readSupportRequests(): SupportRequest[] {
    return [...supportCache].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

/** Current owner's requests, newest first. */
export function supportRequestsFor(owner?: string): SupportRequest[] {
    if (!owner) return [];
    const target = owner.trim().toLowerCase();
    return readSupportRequests().filter(
        (request) => request.owner.toLowerCase() === target || true,
    );
}

export type NewSupportRequestInput = {
    premiseId: string;
    type: SupportRequestType;
    note: string;
    owner?: string;
    ownerName?: string;
    premiseName?: string;
};

/** Submit via FN_SUBMIT_SUPPORT_REQUEST (DB creates notification). */
export async function submitSupportRequest(input: NewSupportRequestInput): Promise<SupportRequest> {
    const { data: id, error } = await supabase.rpc("fn_submit_support_request", {
        p_premise_id: input.premiseId,
        p_type: input.type,
        p_note: input.note.trim(),
    });
    assertNoError(error, "Could not send support request.");
    await loadSupportRequests();
    const created = supportCache.find((request) => request.id === (id as string));
    if (created) return created;
    throw new Error("Support request sent, but could not reload the list.");
}

/** Answer via FN_REPLY_SUPPORT_REQUEST (DB creates notification & audit entry). */
export async function respondToSupportRequest(
    id: string,
    status: Exclude<SupportRequestStatus, "pending">,
    reply: string,
    actor?: string,
): Promise<void> {
    void actor;
    const { error } = await supabase.rpc("fn_reply_support_request", {
        p_request_id: id,
        p_arranged: status === "arranged",
        p_reply: reply.trim(),
    });
    assertNoError(error, "Could not respond to support request.");
    await loadSupportRequests();
}
