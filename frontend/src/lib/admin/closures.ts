import {
    loadAnnouncements,
    notifyAnnouncementsChanged,
    publishAnnouncement,
    syncClosureAnnouncement,
} from "@/lib/admin/announcements";
import { fetchClosureRecords, readClosureRecords } from "@/lib/admin/closureRecords";
import { fetchScheduleRecords } from "@/lib/admin/scheduleRecords";
import { mapRoadClosure, type DbRoadClosureRow } from "@/lib/mappers";
import { closureAnnouncementFields } from "@/lib/road/closureAnnouncement";
import { assertNoError, supabase } from "@/lib/supabase";
import type {
    ClosureExtent,
    ClosureHours,
    ClosureKind,
    ClosureStatus,
    RoadClosure,
    RoadPoint,
} from "@/types/road-closure";

/**
 * Supabase-backed closures and business access notices service.
 * Admin writes go directly to ROAD_CLOSURES under RLS (triggers stamp author & audit log).
 * No duplicate client-side audit writes are emitted.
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

async function insertClosureRow(kind: ClosureKind, input: NewClosureInput, actor?: string): Promise<RoadClosure> {
    const { data, error } = await supabase
        .from("road_closures")
        .insert({
            kind,
            title: input.title.trim(),
            road: input.road.trim(),
            area: input.area.trim(),
            reason: input.reason.trim(),
            alternative: input.alternative.trim(),
            pedestrian: input.pedestrian?.trim() || null,
            extent: kind === "closure" ? (input.extent ?? "full") : null,
            hours_from: input.hours ? input.hours.from : null,
            hours_to: input.hours ? input.hours.to : null,
            path: input.path && input.path.length > 0 ? input.path : null,
            latitude: input.latitude,
            longitude: input.longitude,
            start_at: input.startAt,
            end_at: input.endAt,
            status: input.status,
            created_by_label: actor?.trim() || "",
        })
        .select(
            "closure_id, kind, title, road, area, reason, alternative, pedestrian, extent, hours_from, hours_to, path, latitude, longitude, start_at, end_at, status, created_by, created_by_label, created_at",
        )
        .single();
    assertNoError(error, "Could not publish road closure.");
    return mapRoadClosure(data as DbRoadClosureRow);
}

/** Move a road closure (and any generated announcement for it) to one owning schedule. */
export async function setClosureSchedule(id: string, scheduleId: string): Promise<void> {
    const { data: closure, error: cErr } = await supabase
        .from("road_closures")
        .select("closure_id, kind")
        .eq("closure_id", id)
        .maybeSingle();
    assertNoError(cErr, "Could not verify road closure.");
    if (!closure || closure.kind !== "closure") {
        throw new Error("Road closure not found.");
    }

    const { data: schedule, error: sErr } = await supabase
        .from("construction_schedules")
        .select("schedule_id")
        .eq("schedule_id", scheduleId)
        .maybeSingle();
    assertNoError(sErr, "Could not verify construction schedule.");
    if (!schedule) {
        throw new Error("Select a valid construction schedule.");
    }

    // Remove closure from any other schedules (single-schedule ownership invariant).
    const { error: delClosureErr } = await supabase
        .from("schedule_closures")
        .delete()
        .eq("closure_id", id)
        .neq("schedule_id", scheduleId);
    assertNoError(delClosureErr, "Could not update previous schedule link.");

    const { error: insClosureErr } = await supabase
        .from("schedule_closures")
        .upsert({ schedule_id: scheduleId, closure_id: id }, { onConflict: "schedule_id,closure_id" });
    assertNoError(insClosureErr, "Could not link closure to schedule.");

    // Keep any generated announcement linked to the same schedule as its source closure.
    const { data: generated } = await supabase
        .from("announcements")
        .select("announcement_id")
        .eq("source_closure_id", id);
    const noticeIds = (generated ?? []).map((row) => row.announcement_id as string);
    if (noticeIds.length > 0) {
        const { error: delAnnErr } = await supabase
            .from("schedule_announcements")
            .delete()
            .in("announcement_id", noticeIds)
            .neq("schedule_id", scheduleId);
        assertNoError(delAnnErr, "Could not move generated advisory link.");
        const { error: insAnnErr } = await supabase
            .from("schedule_announcements")
            .upsert(
                noticeIds.map((announcementId) => ({ schedule_id: scheduleId, announcement_id: announcementId })),
                { onConflict: "schedule_id,announcement_id" },
            );
        assertNoError(insAnnErr, "Could not link generated advisory to schedule.");
    }

    await Promise.all([fetchClosureRecords(), fetchScheduleRecords(), loadAnnouncements()]);
    notifyAnnouncementsChanged();
}

/** Publishes a temporary road closure, its public advisory, and links both to the selected schedule. */
export async function createClosure(
    input: NewClosureInput & { scheduleId: string },
    actor?: string,
): Promise<RoadClosure> {
    const { scheduleId, ...details } = input;
    const { data: schedule, error: sErr } = await supabase
        .from("construction_schedules")
        .select("schedule_id")
        .eq("schedule_id", scheduleId)
        .maybeSingle();
    assertNoError(sErr, "Could not verify construction schedule.");
    if (!schedule) {
        throw new Error("Select a valid construction schedule.");
    }
    const start = Date.parse(details.startAt);
    const end = Date.parse(details.endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        throw new Error("The closure end must be after its start.");
    }

    const closure = await insertClosureRow("closure", details, actor);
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
    const notice = await insertClosureRow(
        "access",
        { ...input, road: "", reason: "", status: "active" },
        actor,
    );
    await fetchClosureRecords();
    notifyAnnouncementsChanged();
    return notice;
}

/** Calls FN_NOTIFY_NEARBY_PREMISES to notify active business owners within radiusM of a closure/notice. */
export async function notifyNearbyPremises(closureId: string, radiusM = 300): Promise<number> {
    const { data, error } = await supabase.rpc("fn_notify_nearby_premises", {
        p_closure_id: closureId,
        p_radius_m: radiusM,
    });
    assertNoError(error, "Could not notify nearby business owners.");
    return Number(data ?? 0);
}

export async function setClosureStatus(id: string, status: ClosureStatus): Promise<void> {
    const existing = readClosureRecords().find((closure) => closure.id === id);
    if (existing && existing.status === status) return;
    const { error } = await supabase
        .from("road_closures")
        .update({ status })
        .eq("closure_id", id);
    assertNoError(error, "Could not update road closure status.");
    await fetchClosureRecords();
    await syncClosureAnnouncement(id);
    await loadAnnouncements();
    notifyAnnouncementsChanged();
}
