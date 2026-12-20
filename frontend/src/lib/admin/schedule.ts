import { loadAnnouncements, notifyAnnouncementsChanged } from "@/lib/admin/announcements";
import { fetchClosureRecords } from "@/lib/admin/closureRecords";
import {
    fetchScheduleRecords,
    normalizeSchedule,
    readScheduleRecords,
} from "@/lib/admin/scheduleRecords";
import { mapSchedule, type DbScheduleDetailRow } from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import { tone } from "@/lib/tones";
import type { ConstructionSchedule, ScheduleStatus } from "@/types/schedule";

/**
 * Supabase-backed construction schedule service.
 * Writes directly to CONSTRUCTION_SCHEDULES and its three join tables under RLS;
 * triggers stamp UPDATED_BY / UPDATED_AT and write AUDIT_LOGS (no duplicate client audit).
 */
export const scheduleStatusLabels: Record<ScheduleStatus, string> = {
    ongoing: "Ongoing Works",
    upcoming: "Upcoming",
    completed: "Completed",
};

export const scheduleStatusTone: Record<ScheduleStatus, string> = {
    upcoming: tone.info,
    ongoing: tone.warning,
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

async function syncScheduleLinks(
    scheduleId: string,
    stationIds: string[],
    closureIds: string[],
    announcementIds: string[],
): Promise<void> {
    const [closuresRes, announcementsRes, existingClosuresRes, existingAnnouncementsRes] = await Promise.all([
        supabase.from("road_closures").select("closure_id, kind"),
        supabase.from("announcements").select("announcement_id, source_closure_id"),
        supabase.from("schedule_closures").select("closure_id").eq("schedule_id", scheduleId),
        supabase.from("schedule_announcements").select("announcement_id").eq("schedule_id", scheduleId),
    ]);
    assertNoError(closuresRes.error, "Could not load closures for schedule validation.");
    assertNoError(announcementsRes.error, "Could not load announcements for schedule validation.");
    assertNoError(existingClosuresRes.error, "Could not load existing closure links.");
    assertNoError(existingAnnouncementsRes.error, "Could not load existing announcement links.");

    const roadClosureIds = new Set(
        (closuresRes.data ?? [])
            .filter((row) => row.kind === "closure")
            .map((row) => row.closure_id as string),
    );
    const ownedClosures = closureIds.filter((id) => roadClosureIds.has(id));
    const previousRoadClosures = (existingClosuresRes.data ?? [])
        .map((row) => row.closure_id as string)
        .filter((id) => roadClosureIds.has(id));

    // Invariant: road closures cannot be orphaned from their schedule; reassign them instead.
    if (previousRoadClosures.some((id) => !ownedClosures.includes(id))) {
        throw new Error("Reassign road closures to another schedule before removing their links.");
    }

    const generated = (announcementsRes.data ?? []).filter((row) => row.source_closure_id);
    const generatedIds = new Set(generated.map((row) => row.announcement_id as string));

    // Compute final announcement links: manual links + generated advisories for owned closures.
    const nextAnnouncementIds = Array.from(
        new Set([
            ...announcementIds.filter((id) => !generatedIds.has(id)),
            ...generated
                .filter((row) => ownedClosures.includes(row.source_closure_id as string))
                .map((row) => row.announcement_id as string),
        ]),
    );

    // Move any newly claimed road closures (and their generated advisories) off other schedules.
    if (ownedClosures.length > 0) {
        const { error: moveClosureErr } = await supabase
            .from("schedule_closures")
            .delete()
            .in("closure_id", ownedClosures)
            .neq("schedule_id", scheduleId);
        assertNoError(moveClosureErr, "Could not reassign road closure from its previous schedule.");
    }
    const ownedGeneratedIds = generated
        .filter((row) => ownedClosures.includes(row.source_closure_id as string))
        .map((row) => row.announcement_id as string);
    if (ownedGeneratedIds.length > 0) {
        const { error: moveAnnErr } = await supabase
            .from("schedule_announcements")
            .delete()
            .in("announcement_id", ownedGeneratedIds)
            .neq("schedule_id", scheduleId);
        assertNoError(moveAnnErr, "Could not move generated announcement link.");
    }

    // Replace station links
    const { error: delStErr } = await supabase.from("schedule_stations").delete().eq("schedule_id", scheduleId);
    assertNoError(delStErr, "Could not update station links.");
    if (stationIds.length > 0) {
        const { error: insStErr } = await supabase.from("schedule_stations").insert(
            stationIds.map((stationId) => ({ schedule_id: scheduleId, station_id: stationId })),
        );
        assertNoError(insStErr, "Could not save station links.");
    }

    // Replace closure links (existing road closures are preserved by invariant above)
    const { error: delClErr } = await supabase.from("schedule_closures").delete().eq("schedule_id", scheduleId);
    assertNoError(delClErr, "Could not update closure links.");
    if (closureIds.length > 0) {
        const { error: insClErr } = await supabase.from("schedule_closures").insert(
            closureIds.map((closureId) => ({ schedule_id: scheduleId, closure_id: closureId })),
        );
        assertNoError(insClErr, "Could not save closure links.");
    }

    // Replace announcement links (only if changed or fresh)
    const prevAnnSet = new Set((existingAnnouncementsRes.data ?? []).map((row) => row.announcement_id as string));
    const annChanged =
        prevAnnSet.size !== nextAnnouncementIds.length ||
        nextAnnouncementIds.some((id) => !prevAnnSet.has(id));
    if (annChanged) {
        const { error: delAnnErr } = await supabase
            .from("schedule_announcements")
            .delete()
            .eq("schedule_id", scheduleId);
        assertNoError(delAnnErr, "Could not update announcement links.");
        if (nextAnnouncementIds.length > 0) {
            const { error: insAnnErr } = await supabase.from("schedule_announcements").insert(
                nextAnnouncementIds.map((announcementId) => ({
                    schedule_id: scheduleId,
                    announcement_id: announcementId,
                })),
            );
            assertNoError(insAnnErr, "Could not save announcement links.");
        }
    }
}

export async function createScheduleItem(
    input: NewScheduleInput,
    actor?: string,
): Promise<ConstructionSchedule> {
    const { data, error } = await supabase
        .from("construction_schedules")
        .insert({
            title: input.title.trim(),
            description: input.description.trim(),
            area: input.area.trim(),
            starts_at: input.startsAt,
            ends_at: input.endsAt,
            status: input.status,
            updated_by_label: actor?.trim() || "",
        })
        .select("schedule_id")
        .single();
    assertNoError(error, "Could not create construction schedule.");
    const scheduleId = (data as { schedule_id: string }).schedule_id;

    await syncScheduleLinks(
        scheduleId,
        [...new Set(input.stationIds ?? [])],
        [...new Set(input.closureIds ?? [])],
        [...new Set(input.announcementIds ?? [])],
    );

    const [, , detailRes] = await Promise.all([
        fetchScheduleRecords(),
        fetchClosureRecords(),
        supabase
            .from("v_schedule_detail")
            .select(
                "schedule_id, title, description, area, starts_at, ends_at, status, updated_by_label, updated_at, station_ids, closure_ids, announcement_ids",
            )
            .eq("schedule_id", scheduleId)
            .single(),
    ]);
    await loadAnnouncements();
    assertNoError(detailRes.error, "Could not reload created schedule.");
    return normalizeSchedule(mapSchedule(detailRes.data as DbScheduleDetailRow));
}

export async function updateScheduleItem(
    id: string,
    patch: Partial<NewScheduleInput>,
    actor?: string,
    options: { notify?: boolean } = {},
): Promise<void> {
    const current = readScheduleRecords().find((item) => item.id === id);
    if (!current) {
        await fetchScheduleRecords();
    }
    const existing = readScheduleRecords().find((item) => item.id === id);
    if (!existing) throw new Error("Construction schedule not found.");

    const nextStationIds = [...new Set(patch.stationIds ?? existing.stationIds ?? [])];
    const nextClosureIds = [...new Set(patch.closureIds ?? existing.closureIds ?? [])];
    const nextAnnouncementIds = [...new Set(patch.announcementIds ?? existing.announcementIds ?? [])];

    // Check invariants before mutating the parent row.
    await syncScheduleLinks(id, nextStationIds, nextClosureIds, nextAnnouncementIds);

    const updatePayload: Record<string, unknown> = {
        updated_by_label: actor?.trim() || existing.updatedBy || "",
    };
    if (patch.title !== undefined) updatePayload.title = patch.title.trim();
    if (patch.description !== undefined) updatePayload.description = patch.description.trim();
    if (patch.area !== undefined) updatePayload.area = patch.area.trim();
    if (patch.startsAt !== undefined) updatePayload.starts_at = patch.startsAt;
    if (patch.endsAt !== undefined) updatePayload.ends_at = patch.endsAt;
    if (patch.status !== undefined) updatePayload.status = patch.status;

    const { error } = await supabase
        .from("construction_schedules")
        .update(updatePayload)
        .eq("schedule_id", id);
    assertNoError(error, "Could not update construction schedule.");

    await Promise.all([fetchScheduleRecords(), fetchClosureRecords(), loadAnnouncements()]);
    if (options.notify !== false) notifyAnnouncementsChanged();
}
