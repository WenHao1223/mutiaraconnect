import { useSyncExternalStore } from "react";
import { loadAnnouncements, readAnnouncements, subscribeAnnouncements } from "@/lib/admin/announcements";
import { fetchClosureRecords, readClosureStatesCache } from "@/lib/admin/closureRecords";
import { readClosures } from "@/lib/admin/closures";
import { fetchScheduleRecords } from "@/lib/admin/scheduleRecords";
import { readSchedule } from "@/lib/admin/schedule";
import { timeStatus } from "@/lib/road/closureDisplay";

function readData() {
    const closures = readClosures();
    const dbStates = readClosureStatesCache();
    return {
        closures,
        schedules: readSchedule(),
        announcements: readAnnouncements(),
        closureStates: Object.fromEntries(
            closures.map((item) => [item.id, dbStates[item.id] ?? timeStatus(item).state]),
        ),
    };
}

let snapshot: ReturnType<typeof readData> | undefined;
let signature = "";
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;
let initialFetchStarted = false;

function refreshLocal() {
    const next = readData();
    const nextSignature = JSON.stringify(next);
    if (signature === nextSignature) return;
    snapshot = next;
    signature = nextSignature;
    listeners.forEach((listener) => listener());
}

/** Pull fresh closures, schedules, and announcements from Supabase. */
export async function refreshConstructionData(): Promise<void> {
    try {
        await Promise.all([fetchClosureRecords(), fetchScheduleRecords(), loadAnnouncements()]);
    } catch {
        // Keep last good snapshot on transient network error.
    }
    refreshLocal();
}

function getSnapshot() {
    if (!snapshot) {
        snapshot = readData();
        signature = JSON.stringify(snapshot);
    }
    return snapshot;
}

/** Shared store keeps public construction data fresh across views and tabs via Supabase. */
export function subscribeConstructionData(listener: () => void) {
    listeners.add(listener);
    if (!stop) {
        const unsubscribe = subscribeAnnouncements(refreshLocal);
        const onFocus = () => {
            void refreshConstructionData();
        };
        window.addEventListener("focus", onFocus);
        document.addEventListener("visibilitychange", onFocus);
        const timer = window.setInterval(() => {
            void refreshConstructionData();
        }, 60_000);
        stop = () => {
            unsubscribe();
            window.removeEventListener("focus", onFocus);
            document.removeEventListener("visibilitychange", onFocus);
            window.clearInterval(timer);
        };
    }
    if (!initialFetchStarted) {
        initialFetchStarted = true;
        void refreshConstructionData();
    } else {
        refreshLocal();
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
            stop?.();
            stop = undefined;
        }
    };
}

export function useConstructionData() {
    return useSyncExternalStore(subscribeConstructionData, getSnapshot);
}
