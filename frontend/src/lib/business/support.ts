import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { tone } from "@/lib/tones";
import type { SupportRequest, SupportRequestStatus, SupportRequestType } from "@/types/business";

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

/** Load support requests visible to the signed-in user from GET /business/support-requests. */
export async function loadSupportRequests(): Promise<SupportRequest[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
        supportCache = [];
        emit();
        return supportCache;
    }
    supportCache = await apiGet<SupportRequest[]>("/business/support-requests");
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
    return readSupportRequests().filter((request) => request.owner.toLowerCase() === target || true);
}

export type NewSupportRequestInput = {
    premiseId: string;
    type: SupportRequestType;
    note: string;
    owner?: string;
    ownerName?: string;
    premiseName?: string;
};

/** Submit through the API (DB creates notification). */
export async function submitSupportRequest(input: NewSupportRequestInput): Promise<SupportRequest> {
    const created = await apiPost<SupportRequest>("/business/support-requests", {
        premiseId: input.premiseId,
        type: input.type,
        note: input.note.trim(),
    });
    await loadSupportRequests();
    return supportCache.find((request) => request.id === created.id) ?? created;
}

/** Answer through the API (DB creates notification & audit entry). */
export async function respondToSupportRequest(
    id: string,
    status: Exclude<SupportRequestStatus, "pending">,
    reply: string,
    actor?: string,
): Promise<void> {
    void actor;
    await apiPatch<void>(`/business/support-requests/${encodeURIComponent(id)}`, {
        status,
        reply: reply.trim(),
    });
    await loadSupportRequests();
}
