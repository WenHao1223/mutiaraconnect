import { useSyncExternalStore } from "react";
import { apiGet, apiPatch } from "@/lib/api";
import { distanceInKm } from "@/lib/maps/geo";
import type { Coordinates } from "@/lib/maps/maps";
import type { LrtLineInfo, LrtLineSegment, LrtStation } from "@/types/lrt";

/** Shared mutable cache references kept in sync with GET /api/lrt. */
export const LRT_LINES: LrtLineInfo[] = [];
let stationsCache: LrtStation[] = [];
let loaded = false;
let version = 0;
let loadingPromise: Promise<{ lines: LrtLineInfo[]; stations: LrtStation[] }> | null = null;
const listeners = new Set<() => void>();

function emit() {
    version += 1;
    listeners.forEach((listener) => listener());
}

export function subscribeLrtData(listener: () => void): () => void {
    listeners.add(listener);
    if (!loaded && !loadingPromise) {
        void loadLrtData();
    }
    return () => {
        listeners.delete(listener);
    };
}

/** Load LRT lines and stations from the API. Concurrent callers share one request. */
export async function loadLrtData(force = false): Promise<{ lines: LrtLineInfo[]; stations: LrtStation[] }> {
    if (loaded && !force) {
        return { lines: LRT_LINES, stations: stationsCache };
    }
    if (loadingPromise && !force) {
        return loadingPromise;
    }
    loadingPromise = (async () => {
        const response = await apiGet<{ lines: LrtLineInfo[]; stations: LrtStation[] }>("/lrt");
        LRT_LINES.splice(0, LRT_LINES.length, ...response.lines);
        stationsCache = response.stations;
        loaded = true;
        emit();
        return { lines: LRT_LINES, stations: stationsCache };
    })().finally(() => {
        loadingPromise = null;
    });
    return loadingPromise;
}

/** Admin: save a station's latest works, then reload so every page shows them. */
export async function updateStationWorks(
    id: string,
    works: Pick<LrtStation, "status" | "currentPhase" | "worksUpdatedOn" | "worksSourceUrl">,
): Promise<void> {
    await apiPatch<void>(`/lrt/stations/${encodeURIComponent(id)}`, works);
    await loadLrtData(true);
}

/** React hook that keeps consumers updated once LRT data finishes loading. */
export function useLrtData() {
    useSyncExternalStore(subscribeLrtData, () => version, () => 0);
    return {
        lines: LRT_LINES,
        stations: stationsCache,
        loaded,
    };
}

/** Returns all cached LRT lines. */
export function readLrtLines(): LrtLineInfo[] {
    return [...LRT_LINES];
}

/** Returns all cached LRT stations ordered by station code (A01, S02 -> S31). */
export function readLrtStations(): LrtStation[] {
    return [...stationsCache].sort((a, b) => a.code.localeCompare(b.code));
}

/** Returns stations filtered by line segment. */
export function readStationsByLine(line?: LrtLineSegment | "all"): LrtStation[] {
    const all = readLrtStations();
    if (!line || line === "all") return all;
    if (line === "cross_channel") {
        // Include Macallum as the interchange origin plus the mainland stations
        return all.filter((station) => station.line === "cross_channel" || station.id === "st-macallum");
    }
    return all.filter((station) => station.line === line);
}

/** Unique corridor area names for dropdowns in Admin and filter bars. */
export function getStationAreas(): string[] {
    return Array.from(new Set(stationsCache.map((station) => station.area)));
}

/** The station closest to a pin, and how far away it is; undefined until stations are loaded. */
export function nearestStation(point: Coordinates): { station: LrtStation; km: number } | undefined {
    if (stationsCache.length === 0) return undefined;
    return stationsCache
        .map((station) => ({ station, km: distanceInKm(point, station) }))
        .reduce((closest, next) => (next.km < closest.km ? next : closest));
}

/** The station closest to a ticket's pin; undefined when the ticket was never pinned or stations aren't loaded. */
export function stationNear(point: Partial<Coordinates>): LrtStation | undefined {
    if (typeof point.latitude !== "number" || typeof point.longitude !== "number") return undefined;
    return nearestStation({ latitude: point.latitude, longitude: point.longitude })?.station;
}
