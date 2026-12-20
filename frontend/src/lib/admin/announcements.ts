import { readClosureRecords } from "@/lib/admin/closureRecords";
import { fetchScheduleRecords } from "@/lib/admin/scheduleRecords";
import { readJson, writeJson } from "@/lib/admin/store";
import { mapAnnouncement, type DbAnnouncementFeedRow } from "@/lib/mappers";
import { closureAnnouncementFields } from "@/lib/road/closureAnnouncement";
import { assertNoError, supabase } from "@/lib/supabase";
import type { Announcement } from "@/types/announcement";

/**
 * Supabase-backed announcements service.
 *  - Reads from V_ANNOUNCEMENT_FEED (includes closure_state and signed-in is_read).
 *  - Admin writes go directly to ANNOUNCEMENTS under RLS (triggers stamp author & audit).
 *  - Signed-in read marks live in ANNOUNCEMENT_READS; guest read marks stay browser-only.
 */
const READ_ANNOUNCEMENTS_KEY =
    (import.meta.env.VITE_ANNOUNCEMENTS_READ_STORAGE_KEY as string | undefined) ??
    "mutiaraconnect.announcements.read";
const ANNOUNCEMENTS_EVENT =
    (import.meta.env.VITE_ANNOUNCEMENTS_EVENT as string | undefined) ?? "mutiaraconnect:announcements-changed";

const FEED_SELECT =
    "announcement_id, title, body, type, area, pinned, published_at, updated_at, created_by_label, source_closure_id, letter_path, closure_state, read_at, is_read";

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

/** Load announcements from V_ANNOUNCEMENT_FEED and update cache + read-state cache. */
export async function loadAnnouncements(): Promise<Announcement[]> {
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
        await syncSession();
        const { data, error } = await supabase
            .from("v_announcement_feed")
            .select(FEED_SELECT)
            .order("pinned", { ascending: false })
            .order("published_at", { ascending: false });
        assertNoError(error, "Could not load announcements.");
        const rows = (data ?? []) as DbAnnouncementFeedRow[];
        announcementsCache = rows.map(mapAnnouncement);
        if (isSignedInUser) {
            signedInReadIdsCache = rows.filter((row) => row.is_read).map((row) => row.announcement_id);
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
    const { data: existing, error: fetchError } = await supabase
        .from("announcements")
        .select("announcement_id")
        .eq("source_closure_id", closureId);
    assertNoError(fetchError, "Could not look up linked closure advisory.");
    if (!existing || existing.length === 0) return;
    const fields = closureAnnouncementFields(closure);
    const { error } = await supabase
        .from("announcements")
        .update({
            title: fields.title,
            body: fields.body,
            area: fields.area || null,
        })
        .eq("source_closure_id", closureId);
    assertNoError(error, "Could not update linked closure advisory.");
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
 * Publish a new announcement under RLS (trigger stamps CREATED_BY/LABEL and writes AUDIT_LOGS).
 * Does NOT duplicate audit writes on the client.
 */
export async function publishAnnouncement(
    input: NewAnnouncementInput,
    _actor?: string,
    options: { notify?: boolean } = {},
): Promise<Announcement> {
    // One generated notice per closure; ordinary manual bulletins are never deduplicated.
    if (input.sourceClosureId) {
        if (input.type !== "closure") {
            throw new Error("A closure advisory must use the road closure category.");
        }
        const { data: existing } = await supabase
            .from("v_announcement_feed")
            .select(FEED_SELECT)
            .eq("source_closure_id", input.sourceClosureId)
            .maybeSingle();
        if (existing) {
            return mapAnnouncement(existing as DbAnnouncementFeedRow);
        }
    }
    const cleanedArea = input.area?.trim() || null;
    const { data, error } = await supabase
        .from("announcements")
        .insert({
            title: input.title.trim(),
            body: input.body.trim(),
            type: input.type,
            area: cleanedArea,
            pinned: Boolean(input.pinned),
            created_by_label: _actor?.trim() || "",
            source_closure_id: input.sourceClosureId ?? null,
        })
        .select("announcement_id, title, body, type, area, pinned, published_at, updated_at, created_by_label, source_closure_id, letter_path")
        .single();
    assertNoError(error, "Could not publish announcement.");
    const item = mapAnnouncement(data as DbAnnouncementFeedRow);
    await loadAnnouncements();
    if (options.notify !== false) notifyAnnouncementsChanged();
    return item;
}

export async function toggleAnnouncementPin(id: string): Promise<void> {
    const target = announcementsCache.find((item) => item.id === id);
    if (!target) return;
    const { error } = await supabase
        .from("announcements")
        .update({ pinned: !target.pinned })
        .eq("announcement_id", id);
    assertNoError(error, "Could not update announcement pin status.");
    await loadAnnouncements();
}

export async function deleteAnnouncement(id: string): Promise<void> {
    const { error } = await supabase
        .from("announcements")
        .delete()
        .eq("announcement_id", id);
    assertNoError(error, "Could not delete announcement.");
    // Cascades clear announcement_reads and schedule_announcements in Postgres.
    if (!isSignedInUser) {
        writeJson(
            READ_ANNOUNCEMENTS_KEY,
            readReadAnnouncementIds().filter((readId) => readId !== id),
        );
    }
    await Promise.all([loadAnnouncements(), fetchScheduleRecords()]);
}

/**
 * Read IDs:
 *  - Signed-in users: derived from V_ANNOUNCEMENT_FEED.IS_READ (ANNOUNCEMENT_READS).
 *  - Guests: browser-only localStorage list.
 */
export function readReadAnnouncementIds(): string[] {
    if (isSignedInUser) return signedInReadIdsCache;
    return readJson<string[]>(READ_ANNOUNCEMENTS_KEY, []);
}

export function markAnnouncementRead(id: string): string[] {
    if (isSignedInUser && currentUserId) {
        if (signedInReadIdsCache.includes(id)) return signedInReadIdsCache;
        const readAt = new Date().toISOString();
        signedInReadIdsCache = [...signedInReadIdsCache, id];
        announcementsCache = announcementsCache.map((item) =>
            item.id === id ? { ...item, readAt } : item,
        );
        notifyAnnouncementsChanged();
        void supabase
            .from("announcement_reads")
            .upsert(
                { profile_id: currentUserId, announcement_id: id, read_at: readAt },
                { onConflict: "profile_id,announcement_id" },
            )
            .then(({ error }) => {
                if (error) void loadAnnouncements();
            });
        return signedInReadIdsCache;
    }
    const current = readJson<string[]>(READ_ANNOUNCEMENTS_KEY, []);
    if (current.includes(id)) return current;
    const next = [...current, id];
    writeJson(READ_ANNOUNCEMENTS_KEY, next);
    notifyAnnouncementsChanged();
    return next;
}

export function markAnnouncementUnread(id: string): string[] {
    if (isSignedInUser && currentUserId) {
        signedInReadIdsCache = signedInReadIdsCache.filter((item) => item !== id);
        announcementsCache = announcementsCache.map((item) =>
            item.id === id ? { ...item, readAt: undefined } : item,
        );
        notifyAnnouncementsChanged();
        void supabase
            .from("announcement_reads")
            .delete()
            .eq("profile_id", currentUserId)
            .eq("announcement_id", id)
            .then(({ error }) => {
                if (error) void loadAnnouncements();
            });
        return signedInReadIdsCache;
    }
    const current = readJson<string[]>(READ_ANNOUNCEMENTS_KEY, []);
    const next = current.filter((item) => item !== id);
    writeJson(READ_ANNOUNCEMENTS_KEY, next);
    notifyAnnouncementsChanged();
    return next;
}

export function markAllAnnouncementsRead(ids?: string[]): string[] {
    const targetIds = ids ?? announcementsCache.map((item) => item.id);
    if (isSignedInUser && currentUserId) {
        const newlyRead = new Set(targetIds.filter((id) => !signedInReadIdsCache.includes(id)));
        const readAt = new Date().toISOString();
        const merged = Array.from(new Set([...signedInReadIdsCache, ...targetIds]));
        signedInReadIdsCache = merged;
        announcementsCache = announcementsCache.map((item) =>
            newlyRead.has(item.id) ? { ...item, readAt } : item,
        );
        notifyAnnouncementsChanged();
        const rows = Array.from(newlyRead).map((announcementId) => ({
            profile_id: currentUserId!,
            announcement_id: announcementId,
            read_at: readAt,
        }));
        if (rows.length > 0) {
            void supabase
                .from("announcement_reads")
                .upsert(rows, { onConflict: "profile_id,announcement_id" })
                .then(({ error }) => {
                    if (error) void loadAnnouncements();
                });
        }
        return merged;
    }
    const merged = Array.from(new Set([...readJson<string[]>(READ_ANNOUNCEMENTS_KEY, []), ...targetIds]));
    writeJson(READ_ANNOUNCEMENTS_KEY, merged);
    notifyAnnouncementsChanged();
    return merged;
}

/** Subscribe to any announcement list or read-state updates across components and tabs. */
export function subscribeAnnouncements(listener: () => void): () => void {
    if (typeof window === "undefined") {
        return () => {};
    }
    if (!loaded && !loadingPromise) {
        void loadAnnouncements();
    }
    const handleStorage = (event: StorageEvent) => {
        if (!isSignedInUser && (!event.key || event.key === READ_ANNOUNCEMENTS_KEY)) {
            listener();
        }
    };
    window.addEventListener(ANNOUNCEMENTS_EVENT, listener);
    window.addEventListener("storage", handleStorage);
    return () => {
        window.removeEventListener(ANNOUNCEMENTS_EVENT, listener);
        window.removeEventListener("storage", handleStorage);
    };
}
