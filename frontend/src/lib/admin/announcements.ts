import { readClosureRecords } from "@/lib/admin/closureRecords";
import { fetchScheduleRecords } from "@/lib/admin/scheduleRecords";
import { apiDelete, apiGet, apiPatch, apiPost, fileToDataUrl } from "@/lib/api";
import { closureAnnouncementFields } from "@/lib/road/closureAnnouncement";
import { supabase } from "@/lib/supabase";
import type { Announcement } from "@/types/announcement";

/**
 * API-backed announcements service.
 *  - Reads come from GET /api/announcements (the server maps the feed view).
 *  - Admin writes go through authenticated API routes; the database still enforces RLS,
 *    stamps authors and writes audit entries in triggers/RPCs.
 *  - Signed-in read marks are synced via /api/announcements/reads; guests have no read state.
 */
const ANNOUNCEMENTS_EVENT =
    (import.meta.env.VITE_ANNOUNCEMENTS_EVENT as string | undefined) ?? "mutiaraconnect:announcements-changed";

let announcementsCache: Announcement[] = [];
let signedInReadIdsCache: string[] = [];
let isSignedInUser = false;
let currentUserId: string | null = null;
let loaded = false;
let loadingPromise: Promise<Announcement[]> | null = null;

async function syncSession(): Promise<string | null> {
    const { data } = await supabase.auth.getSession();
    currentUserId = data.session?.user?.id ?? null;
    isSignedInUser = Boolean(currentUserId);
    return currentUserId;
}

export function notifyAnnouncementsChanged(): void {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(ANNOUNCEMENTS_EVENT));
    }
}

/** Load announcements from the API and update cache + read-state cache. */
export async function loadAnnouncements(): Promise<Announcement[]> {
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
        await syncSession();
        const rows = await apiGet<Announcement[]>("/announcements");
        announcementsCache = rows;
        if (isSignedInUser) {
            signedInReadIdsCache = rows.filter((row) => row.readAt).map((row) => row.id);
        }
        loaded = true;
        notifyAnnouncementsChanged();
        return announcementsCache;
    })().finally(() => {
        loadingPromise = null;
    });
    return loadingPromise;
}

/** Newest first (pinned preserved from view ordering; closure-derived text stays fresh). */
export function readAnnouncements(): Announcement[] {
    const closures = new Map(
        readClosureRecords()
            .filter((item) => item.kind === "closure")
            .map((item) => [item.id, item]),
    );
    return announcementsCache.map((item) => {
        const closure = item.sourceClosureId ? closures.get(item.sourceClosureId) : undefined;
        return closure ? { ...item, ...closureAnnouncementFields(closure) } : item;
    });
}

/** Update existing closure-linked advisories only; an explicitly deleted notice must not be recreated. */
export async function syncClosureAnnouncement(closureId: string): Promise<void> {
    const closure = readClosureRecords().find((item) => item.id === closureId && item.kind === "closure");
    if (!closure) return;
    const fields = closureAnnouncementFields(closure);
    await apiPost<void>("/announcements/sync-closure", {
        closureId,
        title: fields.title,
        body: fields.body,
        area: fields.area || undefined,
    });
}

export interface NewAnnouncementInput {
    title: string;
    body: string;
    type: Announcement["type"];
    area?: string;
    pinned?: boolean;
    sourceClosureId?: string;
}

/**
 * Publish a new announcement through the API. The server/DB stamps author and writes AUDIT_LOGS.
 * Does NOT duplicate audit writes on the client.
 */
export async function publishAnnouncement(
    input: NewAnnouncementInput,
    _actor?: string,
    options: { notify?: boolean } = {},
): Promise<Announcement> {
    const item = await apiPost<Announcement>("/announcements", {
        title: input.title.trim(),
        body: input.body.trim(),
        type: input.type,
        area: input.area?.trim() || undefined,
        pinned: Boolean(input.pinned),
        sourceClosureId: input.sourceClosureId,
        actor: _actor?.trim() || undefined,
    });
    await loadAnnouncements();
    if (options.notify !== false) notifyAnnouncementsChanged();
    return item;
}

export async function toggleAnnouncementPin(id: string): Promise<void> {
    const target = announcementsCache.find((item) => item.id === id);
    if (!target) return;
    await apiPatch<void>(`/announcements/${encodeURIComponent(id)}/pin`, { pinned: !target.pinned });
    await loadAnnouncements();
}

/** Add or replace the official letter PDF, or remove it when no file is given. */
export async function saveAnnouncementLetter(id: string, file?: File): Promise<void> {
    const path = `/announcements/${encodeURIComponent(id)}/letter`;
    if (file) await apiPost<void>(path, { dataUrl: await fileToDataUrl(file) });
    else await apiDelete(path);
    await loadAnnouncements();
}

export async function deleteAnnouncement(id: string): Promise<void> {
    await apiDelete(`/announcements/${encodeURIComponent(id)}`);
    // Database cascades clear reads and schedule links.
    await Promise.all([loadAnnouncements(), fetchScheduleRecords()]);
}

/**
 * Read IDs:
 *  - Signed-in users: derived from API feed readAt values.
 *  - Guests: no persisted read marks.
 */
export function readReadAnnouncementIds(): string[] {
    if (isSignedInUser) return signedInReadIdsCache;
    return [];
}

export function markAnnouncementRead(id: string): string[] {
    if (isSignedInUser && currentUserId) {
        if (signedInReadIdsCache.includes(id)) return signedInReadIdsCache;
        const readAt = new Date().toISOString();
        signedInReadIdsCache = [...signedInReadIdsCache, id];
        announcementsCache = announcementsCache.map((item) => (item.id === id ? { ...item, readAt } : item));
        notifyAnnouncementsChanged();
        void apiPost<void>("/announcements/reads", { announcementId: id }).catch(() => {
            void loadAnnouncements();
        });
        return signedInReadIdsCache;
    }
    return [];
}

export function markAnnouncementUnread(id: string): string[] {
    if (isSignedInUser && currentUserId) {
        signedInReadIdsCache = signedInReadIdsCache.filter((item) => item !== id);
        announcementsCache = announcementsCache.map((item) =>
            item.id === id ? { ...item, readAt: undefined } : item,
        );
        notifyAnnouncementsChanged();
        void apiDelete(`/announcements/reads/${encodeURIComponent(id)}`).catch(() => {
            void loadAnnouncements();
        });
        return signedInReadIdsCache;
    }
    return [];
}

export function markAllAnnouncementsRead(ids?: string[]): string[] {
    const targetIds = ids ?? announcementsCache.map((item) => item.id);
    if (isSignedInUser && currentUserId) {
        const newlyRead = new Set(targetIds.filter((id) => !signedInReadIdsCache.includes(id)));
        const readAt = new Date().toISOString();
        const merged = Array.from(new Set([...signedInReadIdsCache, ...targetIds]));
        signedInReadIdsCache = merged;
        announcementsCache = announcementsCache.map((item) => (newlyRead.has(item.id) ? { ...item, readAt } : item));
        notifyAnnouncementsChanged();
        if (newlyRead.size > 0) {
            void apiPost<void>("/announcements/reads/all", { ids: Array.from(newlyRead) }).catch(() => {
                void loadAnnouncements();
            });
        }
        return merged;
    }
    return [];
}

/** Subscribe to any announcement list or read-state updates across components and tabs. */
export function subscribeAnnouncements(listener: () => void): () => void {
    if (typeof window === "undefined") {
        return () => {};
    }
    if (!loaded && !loadingPromise) {
        void loadAnnouncements();
    }
    window.addEventListener(ANNOUNCEMENTS_EVENT, listener);
    return () => {
        window.removeEventListener(ANNOUNCEMENTS_EVENT, listener);
    };
}
