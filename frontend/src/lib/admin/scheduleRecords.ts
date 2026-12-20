import { apiGet } from "@/lib/api";
import type { ConstructionSchedule } from "@/types/schedule";

// Shared in-memory cache of schedules from GET /api/schedules (no localStorage or mock JSON).
let scheduleCache: ConstructionSchedule[] = [];

export function normalizeSchedule(item: ConstructionSchedule): ConstructionSchedule {
    return {
        ...item,
        stationIds: [...new Set(item.stationIds ?? [])],
        closureIds: [...new Set(item.closureIds ?? [])],
        announcementIds: [...new Set(item.announcementIds ?? [])],
    };
}

export async function fetchScheduleRecords(): Promise<ConstructionSchedule[]> {
    const rows = await apiGet<ConstructionSchedule[]>("/schedules");
    scheduleCache = rows.map(normalizeSchedule);
    return scheduleCache;
}

export const readScheduleRecords = (): ConstructionSchedule[] => scheduleCache;
export const setScheduleRecordsCache = (items: ConstructionSchedule[]): void => {
    scheduleCache = items.map(normalizeSchedule);
};
