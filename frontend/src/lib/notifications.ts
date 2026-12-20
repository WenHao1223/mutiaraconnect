import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import type { AccountNotification } from "@/types/notification";

/**
 * API-backed account notifications.
 *  - Only server-side DB functions create notification rows.
 *  - Recipients read and mark read/unread through /api/notifications routes.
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

/** Load the signed-in user's notifications from the API. Guests get an empty list. */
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
        const response = await apiGet<{ items: AccountNotification[]; readIds: string[] }>("/notifications");
        notificationsCache = response.items;
        readIdsCache = response.readIds;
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

/** IDs of notifications whose read timestamp is set. */
export function readNotificationIds(recipient?: string): string[] {
    if (!recipient) return [];
    return readIdsCache;
}

export function markNotificationRead(_recipient: string, id: string): string[] {
    if (!readIdsCache.includes(id)) {
        readIdsCache = [...readIdsCache, id];
        notifyNotificationsChanged();
    }
    void apiPatch<void>(`/notifications/${encodeURIComponent(id)}/read`, { read: true }).catch(() => {
        void loadNotifications();
    });
    return readIdsCache;
}

export function markNotificationUnread(_recipient: string, id: string): string[] {
    readIdsCache = readIdsCache.filter((item) => item !== id);
    notifyNotificationsChanged();
    void apiPatch<void>(`/notifications/${encodeURIComponent(id)}/read`, { read: false }).catch(() => {
        void loadNotifications();
    });
    return readIdsCache;
}

export function markAllNotificationsRead(recipient: string): string[] {
    void recipient;
    const unreadIds = notificationsCache.map((item) => item.id).filter((id) => !readIdsCache.includes(id));
    if (unreadIds.length === 0) return readIdsCache;
    readIdsCache = notificationsCache.map((item) => item.id);
    notifyNotificationsChanged();
    void apiPost<void>("/notifications/read-all", { ids: unreadIds }).catch(() => {
        void loadNotifications();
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
