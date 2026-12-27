import { loadAnnouncements, notifyAnnouncementsChanged } from "@/lib/admin/announcements";
import { fetchClosureRecords } from "@/lib/admin/closureRecords";
import {
    fetchScheduleRecords,
    normalizeSchedule,
    readScheduleRecords,
} from "@/lib/admin/scheduleRecords";
import { apiDelete, apiPatch, apiPost, fileToDataUrl } from "@/lib/api";
import { tone } from "@/lib/tones";
import type { ConstructionSchedule, ScheduleStatus } from "@/types/schedule";

/**
 * API-backed construction schedule service. The server writes CONSTRUCTION_SCHEDULES and
 * its join tables with the caller's JWT; DB triggers stamp audit fields.
 */
export const scheduleStatusLabels: Record<ScheduleStatus, string> = {
    ongoing: "Ongoing Works",
    upcoming: "Upcoming",
    delayed: "Delayed",
    completed: "Completed",
};

export const scheduleStatusTone: Record<ScheduleStatus, string> = {
    upcoming: tone.info,
    ongoing: tone.warning,
    delayed: tone.danger,
    completed: tone.success,
};

export async function loadSchedule(): Promise<ConstructionSchedule[]> {
    const items = await fetchScheduleRecords();
    notifyAnnouncementsChanged();
    return items;
}

/** Schedule items, soonest start first, with missing relationship arrays defaulted to empty. */
export function readSchedule(): ConstructionSchedule[] {
    return [...readScheduleRecords()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export interface NewScheduleInput
    extends Pick<ConstructionSchedule, "stationIds" | "closureIds" | "announcementIds"> {
    title: string;
    description: string;
    area: string;
    startsAt: string;
    endsAt: string;
    status: ScheduleStatus;
}

export async function createScheduleItem(
    input: NewScheduleInput,
    actor?: string,
): Promise<ConstructionSchedule> {
    const created = await apiPost<ConstructionSchedule>("/schedules", {
        title: input.title.trim(),
        description: input.description.trim(),
        area: input.area.trim(),
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        status: input.status,
        stationIds: [...new Set(input.stationIds ?? [])],
        closureIds: [...new Set(input.closureIds ?? [])],
        announcementIds: [...new Set(input.announcementIds ?? [])],
        actor: actor?.trim() || undefined,
    });
    await Promise.all([fetchScheduleRecords(), fetchClosureRecords(), loadAnnouncements()]);
    return normalizeSchedule(created);
}

export async function updateScheduleItem(
    id: string,
    patch: Partial<NewScheduleInput>,
    actor?: string,
    options: { notify?: boolean } = {},
): Promise<void> {
    await apiPatch<void>(`/schedules/${encodeURIComponent(id)}`, {
        title: patch.title !== undefined ? patch.title.trim() : undefined,
        description: patch.description !== undefined ? patch.description.trim() : undefined,
        area: patch.area !== undefined ? patch.area.trim() : undefined,
        startsAt: patch.startsAt,
        endsAt: patch.endsAt,
        status: patch.status,
        stationIds: patch.stationIds,
        closureIds: patch.closureIds,
        announcementIds: patch.announcementIds,
        actor: actor?.trim() || undefined,
    });
    await Promise.all([fetchScheduleRecords(), fetchClosureRecords(), loadAnnouncements()]);
    if (options.notify !== false) notifyAnnouncementsChanged();
}

/** Add or replace the official letter PDF, or remove it when no file is given. */
export async function saveScheduleLetter(id: string, file?: File): Promise<void> {
    const path = `/schedules/${encodeURIComponent(id)}/letter`;
    if (file) await apiPost<void>(path, { dataUrl: await fileToDataUrl(file) });
    else await apiDelete(path);
    await loadSchedule();
}

export async function deleteScheduleItem(id: string): Promise<void> {
    await apiDelete(`/schedules/${encodeURIComponent(id)}`);
    await loadSchedule();
}
