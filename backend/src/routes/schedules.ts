import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { authDb, requireAuth } from "../middleware/auth.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import { letterSchema, saveLetter } from "../lib/storage.js";
import { mapSchedule, type DbScheduleDetailRow } from "../mappers.js";

export const schedulesRouter = Router();

const SCHEDULE_SELECT =
    "schedule_id, title, description, area, starts_at, ends_at, status, letter_path, updated_by_label, updated_at, station_ids, closure_ids, announcement_ids";

const idList = z.array(z.string().min(1).max(100)).max(500).optional();

const scheduleFields = {
    title: z.string().trim().min(1, "Title is required.").max(200),
    description: z.string().trim().max(5000),
    area: z.string().trim().max(120),
    startsAt: z.string().min(1),
    endsAt: z.string().min(1),
    status: z.enum(["upcoming", "ongoing", "completed"]),
};

const createSchema = z.object({
    ...scheduleFields,
    stationIds: idList,
    closureIds: idList,
    announcementIds: idList,
    actor: z.string().trim().max(120).optional(),
});

const updateSchema = z.object({
    title: scheduleFields.title.optional(),
    description: scheduleFields.description.optional(),
    area: scheduleFields.area.optional(),
    startsAt: scheduleFields.startsAt.optional(),
    endsAt: scheduleFields.endsAt.optional(),
    status: scheduleFields.status.optional(),
    stationIds: idList,
    closureIds: idList,
    announcementIds: idList,
    actor: z.string().trim().max(120).optional(),
});

async function fetchScheduleDetail(db: SupabaseClient, scheduleId: string) {
    const { data, error } = await db
        .from("v_schedule_detail")
        .select(SCHEDULE_SELECT)
        .eq("schedule_id", scheduleId)
        .maybeSingle();
    throwIfError(error, "Could not load construction schedule.");
    if (!data) throw new HttpError(404, "Construction schedule not found.", "NOT_FOUND");
    return mapSchedule(data as DbScheduleDetailRow);
}

async function syncScheduleLinks(
    db: SupabaseClient,
    scheduleId: string,
    stationIds: string[],
    closureIds: string[],
    announcementIds: string[],
): Promise<void> {
    const [closuresRes, announcementsRes, existingClosuresRes, existingAnnouncementsRes] = await Promise.all([
        db.from("road_closures").select("closure_id, kind"),
        db.from("announcements").select("announcement_id, source_closure_id"),
        db.from("schedule_closures").select("closure_id").eq("schedule_id", scheduleId),
        db.from("schedule_announcements").select("announcement_id").eq("schedule_id", scheduleId),
    ]);
    throwIfError(closuresRes.error, "Could not load closures for schedule validation.");
    throwIfError(announcementsRes.error, "Could not load announcements for schedule validation.");
    throwIfError(existingClosuresRes.error, "Could not load existing closure links.");
    throwIfError(existingAnnouncementsRes.error, "Could not load existing announcement links.");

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
        throw new HttpError(
            400,
            "Reassign road closures to another schedule before removing their links.",
            "VALIDATION_ERROR",
        );
    }

    const generated = (announcementsRes.data ?? []).filter((row) => row.source_closure_id);
    const generatedIds = new Set(generated.map((row) => row.announcement_id as string));

    // Final announcement links: manual links + generated advisories for owned closures.
    const nextAnnouncementIds = [
        ...new Set([
            ...announcementIds.filter((id) => !generatedIds.has(id)),
            ...generated
                .filter((row) => ownedClosures.includes(row.source_closure_id as string))
                .map((row) => row.announcement_id as string),
        ]),
    ];

    // Move newly claimed road closures and their generated advisories off other schedules.
    if (ownedClosures.length > 0) {
        const { error: moveClosureErr } = await db
            .from("schedule_closures")
            .delete()
            .in("closure_id", ownedClosures)
            .neq("schedule_id", scheduleId);
        throwIfError(moveClosureErr, "Could not reassign road closure from its previous schedule.");
    }
    const ownedGeneratedIds = generated
        .filter((row) => ownedClosures.includes(row.source_closure_id as string))
        .map((row) => row.announcement_id as string);
    if (ownedGeneratedIds.length > 0) {
        const { error: moveAnnErr } = await db
            .from("schedule_announcements")
            .delete()
            .in("announcement_id", ownedGeneratedIds)
            .neq("schedule_id", scheduleId);
        throwIfError(moveAnnErr, "Could not move generated announcement link.");
    }

    // Replace station links.
    const { error: delStErr } = await db.from("schedule_stations").delete().eq("schedule_id", scheduleId);
    throwIfError(delStErr, "Could not update station links.");
    if (stationIds.length > 0) {
        const { error: insStErr } = await db.from("schedule_stations").insert(
            stationIds.map((stationId) => ({ schedule_id: scheduleId, station_id: stationId })),
        );
        throwIfError(insStErr, "Could not save station links.");
    }

    // Replace closure links (road closures are preserved by the invariant above).
    const { error: delClErr } = await db.from("schedule_closures").delete().eq("schedule_id", scheduleId);
    throwIfError(delClErr, "Could not update closure links.");
    if (closureIds.length > 0) {
        const { error: insClErr } = await db.from("schedule_closures").insert(
            closureIds.map((closureId) => ({ schedule_id: scheduleId, closure_id: closureId })),
        );
        throwIfError(insClErr, "Could not save closure links.");
    }

    // Replace announcement links only if they changed.
    const prevAnnSet = new Set((existingAnnouncementsRes.data ?? []).map((row) => row.announcement_id as string));
    const annChanged =
        prevAnnSet.size !== nextAnnouncementIds.length || nextAnnouncementIds.some((id) => !prevAnnSet.has(id));
    if (annChanged) {
        const { error: delAnnErr } = await db
            .from("schedule_announcements")
            .delete()
            .eq("schedule_id", scheduleId);
        throwIfError(delAnnErr, "Could not update announcement links.");
        if (nextAnnouncementIds.length > 0) {
            const { error: insAnnErr } = await db.from("schedule_announcements").insert(
                nextAnnouncementIds.map((announcementId) => ({
                    schedule_id: scheduleId,
                    announcement_id: announcementId,
                })),
            );
            throwIfError(insAnnErr, "Could not save announcement links.");
        }
    }
}

/** GET /api/schedules — public construction schedule detail. */
schedulesRouter.get("/", async (req, res) => {
    const db = authDb(req);
    const { data, error } = await db
        .from("v_schedule_detail")
        .select(SCHEDULE_SELECT)
        .order("starts_at", { ascending: true });
    throwIfError(error, "Could not load construction schedule.");
    res.json(((data ?? []) as DbScheduleDetailRow[]).map(mapSchedule));
});

/** POST /api/schedules — create a schedule and its links. */
schedulesRouter.post("/", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(createSchema, req.body);
    const db = auth.db;

    const { data, error } = await db
        .from("construction_schedules")
        .insert({
            title: input.title,
            description: input.description,
            area: input.area,
            starts_at: input.startsAt,
            ends_at: input.endsAt,
            status: input.status,
            updated_by_label: input.actor || "",
        })
        .select("schedule_id")
        .single();
    throwIfError(error, "Could not create construction schedule.");
    const scheduleId = (data as { schedule_id: string }).schedule_id;

    await syncScheduleLinks(
        db,
        scheduleId,
        [...new Set(input.stationIds ?? [])],
        [...new Set(input.closureIds ?? [])],
        [...new Set(input.announcementIds ?? [])],
    );
    const created = await fetchScheduleDetail(db, scheduleId);
    res.status(201).json(created);
});

/** PATCH /api/schedules/:id — update schedule fields and replace links safely. */
schedulesRouter.patch("/:id", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(updateSchema, req.body);
    const db = auth.db;
    const scheduleId = req.params.id;
    const existing = await fetchScheduleDetail(db, scheduleId);

    const nextStationIds = [...new Set(input.stationIds ?? existing.stationIds ?? [])];
    const nextClosureIds = [...new Set(input.closureIds ?? existing.closureIds ?? [])];
    const nextAnnouncementIds = [...new Set(input.announcementIds ?? existing.announcementIds ?? [])];
    await syncScheduleLinks(db, scheduleId, nextStationIds, nextClosureIds, nextAnnouncementIds);

    const updatePayload: Record<string, unknown> = {
        updated_by_label: input.actor || existing.updatedBy || "",
    };
    if (input.title !== undefined) updatePayload.title = input.title;
    if (input.description !== undefined) updatePayload.description = input.description;
    if (input.area !== undefined) updatePayload.area = input.area;
    if (input.startsAt !== undefined) updatePayload.starts_at = input.startsAt;
    if (input.endsAt !== undefined) updatePayload.ends_at = input.endsAt;
    if (input.status !== undefined) updatePayload.status = input.status;

    const { error } = await db.from("construction_schedules").update(updatePayload).eq("schedule_id", scheduleId);
    throwIfError(error, "Could not update construction schedule.");
    res.status(204).end();
});

/** POST /api/schedules/:id/letter — add or replace the official letter PDF. */
schedulesRouter.post("/:id/letter", async (req, res) => {
    const { db } = requireAuth(req);
    const { dataUrl } = parseBody(letterSchema, req.body);
    await saveLetter(db, { table: "construction_schedules", key: "schedule_id", id: req.params.id }, dataUrl);
    res.status(204).end();
});

/** DELETE /api/schedules/:id/letter — remove the official letter. */
schedulesRouter.delete("/:id/letter", async (req, res) => {
    await saveLetter(requireAuth(req).db, { table: "construction_schedules", key: "schedule_id", id: req.params.id });
    res.status(204).end();
});

/** DELETE /api/schedules/:id — delete a schedule and its letter; the database refuses while a road closure is linked. */
schedulesRouter.delete("/:id", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("construction_schedules")
        .delete()
        .eq("schedule_id", req.params.id)
        .select("letter_path")
        .maybeSingle();
    throwIfError(error, "Could not delete construction schedule.");
    if (!data) throw new HttpError(404, "This schedule no longer exists.", "NOT_FOUND");
    if (data.letter_path) await auth.db.storage.from("announcement-letters").remove([data.letter_path]);
    res.status(204).end();
});
