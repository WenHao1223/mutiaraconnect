import { mapNotification, type DbNotificationRow } from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import type { AccountNotification } from "@/types/notification";

/**
 * Supabase-backed account notifications.
 *  - Only FN_NOTIFY (inside SECURITY DEFINER DB functions) creates rows.
 *  - Recipients read, mark read/unread via NOTIFICATIONS.READ_AT, and delete their own rows.
 */
const NOTIFICATIONS_EVENT = "mutiaraconnect:notifications-changed";

let notificationsCache: AccountNotification[] = [];
let readIdsCache: string[] = [];
let loadedForUserId: string | null = null;
let loadingPromise: Promise<AccountNotification[]> | null = null;

function notifyNotificationsChanged(): void {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(NOTIFICATIONS_EVENT));
    }
}

/** Load the signed-in user's notifications from Supabase. Guests get an empty list. */
export async function loadNotifications(): Promise<AccountNotification[]> {
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
        const { data: sessionData } = await supabase.auth.getSession();
        const userId = sessionData.session?.user?.id ?? null;
        if (!userId) {
            notificationsCache = [];
            readIdsCache = [];
            loadedForUserId = null;
            notifyNotificationsChanged();
            return notificationsCache;
        }
        const { data, error } = await supabase
            .from("notifications")
            .select("notification_id, recipient_id, type, title, body, destination, reference_id, premise_id, created_at, read_at")
            .order("created_at", { ascending: false });
        assertNoError(error, "Could not load notifications.");
        const rows = (data ?? []) as DbNotificationRow[];
        notificationsCache = rows.map(mapNotification);
        readIdsCache = rows.filter((row) => row.read_at !== null).map((row) => row.notification_id);
        loadedForUserId = userId;
        notifyNotificationsChanged();
        return notificationsCache;
    })().finally(() => {
        loadingPromise = null;
    });
    return loadingPromise;
}

/** Reset cached notifications (e.g. on sign-out). */
export function clearNotificationsCache(): void {
    notificationsCache = [];
    readIdsCache = [];
    loadedForUserId = null;
    notifyNotificationsChanged();
}

/** Notifications for the currently signed-in account (newest first). */
export function notificationsFor(recipient?: string): AccountNotification[] {
    if (!recipient) return [];
    return notificationsCache;
}

/** IDs of notifications whose READ_AT is set in Supabase. */
export function readNotificationIds(recipient?: string): string[] {
    if (!recipient) return [];
    return readIdsCache;
}

export function markNotificationRead(_recipient: string, id: string): string[] {
    if (!readIdsCache.includes(id)) {
        readIdsCache = [...readIdsCache, id];
        notifyNotificationsChanged();
    }
    void supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("notification_id", id)
        .then(({ error }) => {
            if (error) void loadNotifications();
        });
    return readIdsCache;
}

export function markNotificationUnread(_recipient: string, id: string): string[] {
    readIdsCache = readIdsCache.filter((item) => item !== id);
    notifyNotificationsChanged();
    void supabase
        .from("notifications")
        .update({ read_at: null })
        .eq("notification_id", id)
        .then(({ error }) => {
            if (error) void loadNotifications();
        });
    return readIdsCache;
}

export function markAllNotificationsRead(recipient: string): string[] {
    void recipient;
    const unreadIds = notificationsCache.map((item) => item.id).filter((id) => !readIdsCache.includes(id));
    if (unreadIds.length === 0) return readIdsCache;
    readIdsCache = notificationsCache.map((item) => item.id);
    notifyNotificationsChanged();
    void supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .in("notification_id", unreadIds)
        .then(({ error }) => {
            if (error) void loadNotifications();
        });
    return readIdsCache;
}

/** Refresh subscribers after notification changes in this tab. */
export function subscribeNotifications(listener: () => void): () => void {
    if (typeof window === "undefined") return () => {};
    if (!loadedForUserId && !loadingPromise) {
        void loadNotifications();
    }
    window.addEventListener(NOTIFICATIONS_EVENT, listener);
    return () => {
        window.removeEventListener(NOTIFICATIONS_EVENT, listener);
    };
}
