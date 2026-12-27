import { useEffect, useRef } from "react";

/** Sign signed-in users out after 30 minutes without interaction. */
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const IDLE_TIMEOUT_MINUTES = IDLE_TIMEOUT_MS / 60_000;
export const IDLE_ACTIVITY_KEY = "mutiaraconnect.auth.last-activity";

const WRITE_THROTTLE_MS = 5_000;
const CHECK_INTERVAL_MS = 15_000;
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

interface StoredActivity {
    userId: string;
    at: number;
}

function parseStored(raw: string | null): StoredActivity | null {
    if (!raw) return null;
    try {
        const value = JSON.parse(raw) as Partial<StoredActivity>;
        if (typeof value.userId === "string" && typeof value.at === "number" && Number.isFinite(value.at)) {
            return { userId: value.userId, at: value.at };
        }
    } catch {
        // Ignore malformed or legacy values.
    }
    return null;
}

/** Read the last recorded activity timestamp for a specific signed-in user. */
export function readLastActivity(userId: string): number | null {
    try {
        const stored = parseStored(window.localStorage.getItem(IDLE_ACTIVITY_KEY));
        return stored?.userId === userId ? stored.at : null;
    } catch {
        return null;
    }
}

/** Record activity for a signed-in user, including across page reloads and tabs. */
export function writeLastActivity(userId: string, timestamp = Date.now()): void {
    try {
        const value: StoredActivity = { userId, at: timestamp };
        window.localStorage.setItem(IDLE_ACTIVITY_KEY, JSON.stringify(value));
    } catch {
        // Storage may be unavailable (private mode); in-memory tracking still applies.
    }
}

export function clearLastActivity(): void {
    try {
        window.localStorage.removeItem(IDLE_ACTIVITY_KEY);
    } catch {
        // Ignore storage errors during sign-out.
    }
}

export function isIdleExpired(lastActivity: number | null, now = Date.now()): boolean {
    if (lastActivity === null) return false;
    return now - lastActivity >= IDLE_TIMEOUT_MS;
}

/**
 * Tracks user activity while `userId` is signed in. When the inactivity window
 * elapses, clears the stored timestamp and invokes `onTimeout` once.
 */
export function useIdleTimeout(userId: string | null, onTimeout: () => void): void {
    const onTimeoutRef = useRef(onTimeout);

    useEffect(() => {
        onTimeoutRef.current = onTimeout;
    }, [onTimeout]);

    useEffect(() => {
        if (!userId) return;

        const stored = readLastActivity(userId);
        let lastActivity = stored ?? Date.now();
        let lastWritten = stored ?? 0;
        if (stored === null) {
            lastWritten = lastActivity;
            writeLastActivity(userId, lastActivity);
        }

        let timedOut = false;
        const checkIdle = () => {
            if (timedOut) return;
            if (!isIdleExpired(lastActivity, Date.now())) return;
            timedOut = true;
            clearLastActivity();
            onTimeoutRef.current();
        };

        const recordActivity = () => {
            if (timedOut) return;
            const now = Date.now();
            lastActivity = now;
            if (now - lastWritten >= WRITE_THROTTLE_MS) {
                lastWritten = now;
                writeLastActivity(userId, now);
            }
        };

        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") checkIdle();
        };

        const onStorage = (event: StorageEvent) => {
            if (event.key !== IDLE_ACTIVITY_KEY) return;
            const updated = parseStored(event.newValue);
            if (updated?.userId === userId && updated.at > lastActivity) {
                lastActivity = updated.at;
                lastWritten = updated.at;
            }
            checkIdle();
        };

        for (const type of ACTIVITY_EVENTS) {
            window.addEventListener(type, recordActivity, { passive: true, capture: true });
        }
        document.addEventListener("visibilitychange", onVisibilityChange);
        window.addEventListener("storage", onStorage);
        const timer = window.setInterval(checkIdle, CHECK_INTERVAL_MS);
        checkIdle();

        return () => {
            window.clearInterval(timer);
            for (const type of ACTIVITY_EVENTS) {
                window.removeEventListener(type, recordActivity, { capture: true });
            }
            document.removeEventListener("visibilitychange", onVisibilityChange);
            window.removeEventListener("storage", onStorage);
        };
    }, [userId]);
}
