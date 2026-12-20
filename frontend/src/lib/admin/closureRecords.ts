import { mapRoadClosure, type DbRoadClosureRow } from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import type { RoadClosure } from "@/types/road-closure";

// Shared in-memory cache of closures from V_ROAD_CLOSURES_STATE (no localStorage or mock JSON).
let closuresCache: RoadClosure[] = [];
let closureStatesCache: Record<string, string> = {};

const CLOSURE_SELECT =
    "closure_id, kind, title, road, area, reason, alternative, pedestrian, extent, hours_from, hours_to, path, latitude, longitude, start_at, end_at, status, created_by, created_by_label, created_at, state";

export async function fetchClosureRecords(): Promise<RoadClosure[]> {
    const { data, error } = await supabase
        .from("v_road_closures_state")
        .select(CLOSURE_SELECT)
        .order("start_at", { ascending: false });
    assertNoError(error, "Could not load road closures.");
    const rows = (data ?? []) as DbRoadClosureRow[];
    closuresCache = rows.map(mapRoadClosure);
    closureStatesCache = Object.fromEntries(
        rows.filter((row) => row.state).map((row) => [row.closure_id, row.state as string]),
    );
    return closuresCache;
}

export const readClosureRecords = (): RoadClosure[] => closuresCache;
export const readClosureStatesCache = (): Record<string, string> => closureStatesCache;
export const setClosureRecordsCache = (items: RoadClosure[]): void => {
    closuresCache = items;
};
