import {
    loadAnnouncements,
    notifyAnnouncementsChanged,
    publishAnnouncement,
    syncClosureAnnouncement,
} from "@/lib/admin/announcements";
import { fetchClosureRecords, readClosureRecords } from "@/lib/admin/closureRecords";
import { fetchScheduleRecords } from "@/lib/admin/scheduleRecords";
import { apiPatch, apiPost } from "@/lib/api";
import { AFFECTED_RADIUS_KM } from "@/lib/maps/geo";
import { closureAnnouncementFields } from "@/lib/road/closureAnnouncement";
import type {
    ClosureExtent,
    ClosureHours,
    ClosureStatus,
    RoadClosure,
    RoadPoint,
} from "@/types/road-closure";

/**
 * API-backed closures and business access notices service.
 * Admin writes go through authenticated API routes; the database enforces RLS and
 * triggers stamp author/audit fields. No duplicate client-side audit writes are emitted.
 */
export async function loadClosures(): Promise<RoadClosure[]> {
    const items = await fetchClosureRecords();
    notifyAnnouncementsChanged();
    return items;
}

/** All closures and access notices, newest start first. */
export function readClosures(): RoadClosure[] {
    return [...readClosureRecords()].sort((a, b) => b.startAt.localeCompare(a.startAt));
}

/** Closures that are planned or active right now. */
export function activeClosures(): RoadClosure[] {
    return readClosures().filter((closure) => closure.status !== "ended");
}

interface BaseInput {
    title: string;
    area: string;
    reason: string;
    alternative: string;
    latitude: number;
    longitude: number;
    startAt: string;
    endAt: string;
    status: ClosureStatus;
}

export interface NewClosureInput extends BaseInput {
    road: string;
    pedestrian?: string;
    extent?: ClosureExtent;
    hours?: ClosureHours;
    path?: RoadPoint[];
}

/** Move a road closure (and any generated announcement for it) to one owning schedule. */
export async function setClosureSchedule(id: string, scheduleId: string): Promise<void> {
    await apiPost<void>(`/closures/${encodeURIComponent(id)}/schedule`, { scheduleId });
    await Promise.all([fetchClosureRecords(), fetchScheduleRecords(), loadAnnouncements()]);
    notifyAnnouncementsChanged();
}

/** Publishes a temporary road closure, its public advisory, and links both to the selected schedule. */
export async function createClosure(
    input: NewClosureInput & { scheduleId: string },
    actor?: string,
): Promise<RoadClosure> {
    const { scheduleId, ...details } = input;
    const closure = await apiPost<RoadClosure>("/closures", {
        kind: "closure",
        scheduleId,
        title: details.title.trim(),
        road: details.road.trim(),
        area: details.area.trim(),
        reason: details.reason.trim(),
        alternative: details.alternative.trim(),
        pedestrian: details.pedestrian?.trim() || undefined,
        extent: details.extent ?? "full",
        hours: details.hours,
        path: details.path,
        latitude: details.latitude,
        longitude: details.longitude,
        startAt: details.startAt,
        endAt: details.endAt,
        status: details.status,
        actor: actor?.trim() || undefined,
    });
    await publishAnnouncement(
        {
            ...closureAnnouncementFields(closure),
            sourceClosureId: closure.id,
        },
        actor,
        { notify: false },
    );
    await setClosureSchedule(closure.id, scheduleId);
    return closure;
}

/** Shares a piece of access information with businesses near a pinned location. */
export async function createAccessInfo(
    input: Omit<BaseInput, "reason" | "status">,
    actor?: string,
): Promise<RoadClosure> {
    const notice = await apiPost<RoadClosure>("/access-notices", {
        title: input.title.trim(),
        area: input.area.trim(),
        alternative: input.alternative.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
        startAt: input.startAt,
        endAt: input.endAt,
        actor: actor?.trim() || undefined,
    });
    await fetchClosureRecords();
    notifyAnnouncementsChanged();
    return notice;
}

/** Notifies active business owners within radiusM of a closure/notice via the API. */
export async function notifyNearbyPremises(closureId: string, radiusM = AFFECTED_RADIUS_KM * 1000): Promise<number> {
    const response = await apiPost<{ count: number }>(`/closures/${encodeURIComponent(closureId)}/notify`, {
        radiusM,
    });
    return Number(response.count ?? 0);
}

export async function setClosureStatus(id: string, status: ClosureStatus): Promise<void> {
    const existing = readClosureRecords().find((closure) => closure.id === id);
    if (existing && existing.status === status) return;
    await apiPatch<void>(`/closures/${encodeURIComponent(id)}/status`, { status });
    await fetchClosureRecords();
    await syncClosureAnnouncement(id);
    await loadAnnouncements();
    notifyAnnouncementsChanged();
}
