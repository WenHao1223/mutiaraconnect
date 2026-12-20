import { mapSchedule, type DbScheduleDetailRow } from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import type { ConstructionSchedule } from "@/types/schedule";

// Shared in-memory cache of schedules from V_SCHEDULE_DETAIL (no localStorage or mock JSON).
let scheduleCache: ConstructionSchedule[] = [];

const SCHEDULE_SELECT =
    "schedule_id, title, description, area, starts_at, ends_at, status, updated_by_label, updated_at, station_ids, closure_ids, announcement_ids";

export function normalizeSchedule(item: ConstructionSchedule): ConstructionSchedule {
    return {
        ...item,
        stationIds: [...new Set(item.stationIds ?? [])],
        closureIds: [...new Set(item.closureIds ?? [])],
        announcementIds: [...new Set(item.announcementIds ?? [])],
    };
}

export async function fetchScheduleRecords(): Promise<ConstructionSchedule[]> {
    const { data, error } = await supabase
        .from("v_schedule_detail")
        .select(SCHEDULE_SELECT)
        .order("starts_at", { ascending: true });
    assertNoError(error, "Could not load construction schedule.");
    scheduleCache = ((data ?? []) as DbScheduleDetailRow[]).map(mapSchedule).map(normalizeSchedule);
    return scheduleCache;
}

export const readScheduleRecords = (): ConstructionSchedule[] => scheduleCache;
export const setScheduleRecordsCache = (items: ConstructionSchedule[]): void => {
    scheduleCache = items.map(normalizeSchedule);
};
