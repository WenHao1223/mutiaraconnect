import { useSyncExternalStore } from "react";
import { distanceInKm } from "@/lib/maps/geo";
import type { Coordinates } from "@/lib/maps/maps";
import {
    mapLrtLine,
    mapLrtStation,
    type DbLrtLineRow,
    type DbLrtStationRow,
} from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import type { LrtLineInfo, LrtLineSegment, LrtStation } from "@/types/lrt";

/** Shared mutable cache references kept in sync with Supabase LRT_LINES / LRT_STATIONS. */
export const LRT_LINES: LrtLineInfo[] = [];
let stationsCache: LrtStation[] = [];
let loaded = false;
let loadingPromise: Promise<{ lines: LrtLineInfo[]; stations: LrtStation[] }> | null = null;
const listeners = new Set<() => void>();

function emit() {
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

/** Load LRT lines and stations from Supabase. Concurrent callers share one request. */
export async function loadLrtData(force = false): Promise<{ lines: LrtLineInfo[]; stations: LrtStation[] }> {
    if (loaded && !force) {
        return { lines: LRT_LINES, stations: stationsCache };
    }
    if (loadingPromise && !force) {
        return loadingPromise;
    }
    loadingPromise = (async () => {
        const [linesRes, stationsRes] = await Promise.all([
            supabase
                .from("lrt_lines")
                .select("line_id, name, badge, color, length_km, station_count, summary")
                .order("line_id", { ascending: true }),
            supabase
                .from("lrt_stations")
                .select(
                    "station_id, code, name, line_id, zone, area, structure_type, status, progress, current_phase, target_completion, description, landmark, facilities, latitude, longitude, svg_x, svg_y, label_position",
                )
                .order("code", { ascending: true }),
        ]);
        assertNoError(linesRes.error, "Could not load LRT lines.");
        assertNoError(stationsRes.error, "Could not load LRT stations.");

        const lines = ((linesRes.data ?? []) as DbLrtLineRow[]).map(mapLrtLine);
        const stations = ((stationsRes.data ?? []) as DbLrtStationRow[]).map(mapLrtStation);
        LRT_LINES.splice(0, LRT_LINES.length, ...lines);
        stationsCache = stations;
        loaded = true;
        emit();
        return { lines: LRT_LINES, stations: stationsCache };
    })().finally(() => {
        loadingPromise = null;
    });
    return loadingPromise;
}

/** React hook that keeps consumers updated once Supabase LRT data finishes loading. */
export function useLrtData() {
    const version = useSyncExternalStore(
        subscribeLrtData,
        () => `${LRT_LINES.length}:${stationsCache.length}:${loaded ? 1 : 0}`,
        () => "0:0:0",
    );
    void version;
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

/** Returns all cached LRT stations ordered by station code (S01 -> S20). */
export function readLrtStations(): LrtStation[] {
    return [...stationsCache].sort((a, b) => a.code.localeCompare(b.code));
}

/** Returns stations filtered by line segment. */
export function readStationsByLine(line?: LrtLineSegment | "all"): LrtStation[] {
    const all = readLrtStations();
    if (!line || line === "all") return all;
    if (line === "cross_channel") {
        // Include Macallum (S18) as the interchange origin plus Penang Sentral (S20)
        return all.filter((station) => station.line === "cross_channel" || station.code === "S18");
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
