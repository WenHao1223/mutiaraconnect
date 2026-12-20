import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { authDb, requireAuth } from "../middleware/auth.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import { mapRoadClosure, type DbRoadClosureRow } from "../mappers.js";

export const closuresRouter = Router();

const CLOSURE_SELECT =
    "closure_id, kind, title, road, area, reason, alternative, pedestrian, extent, hours_from, hours_to, path, latitude, longitude, start_at, end_at, status, created_by_label, state";

const INSERT_SELECT =
    "closure_id, kind, title, road, area, reason, alternative, pedestrian, extent, hours_from, hours_to, path, latitude, longitude, start_at, end_at, status, created_by_label";

const pointSchema = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
});

const hoursSchema = z.object({
    from: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:mm."),
    to: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:mm."),
});

const closureBaseSchema = z.object({
    title: z.string().trim().min(1, "Title is required.").max(200),
    area: z.string().trim().max(120),
    alternative: z.string().trim().max(1000),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    startAt: z.string().min(1),
    endAt: z.string().min(1),
    pedestrian: z.string().trim().max(1000).optional(),
    hours: hoursSchema.optional(),
    path: z.array(pointSchema).max(500).optional(),
    actor: z.string().trim().max(120).optional(),
});

const createClosureSchema = closureBaseSchema.extend({
    road: z.string().trim().min(1, "Road is required.").max(200),
    reason: z.string().trim().max(1000),
    extent: z.enum(["full", "partial"]).optional(),
    status: z.enum(["active", "ended"]),
    scheduleId: z.string().trim().min(1).max(100).optional(),
});

const createAccessSchema = closureBaseSchema;
const statusSchema = z.object({ status: z.enum(["active", "ended"]) });
const scheduleSchema = z.object({ scheduleId: z.string().trim().min(1).max(100) });
const notifySchema = z.object({ radiusM: z.number().min(1).max(5000).optional() });

function assertDateOrder(startAt: string, endAt: string): void {
    const start = Date.parse(startAt);
    const end = Date.parse(endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        throw new HttpError(400, "The closure end must be after its start.", "VALIDATION_ERROR");
    }
}

async function verifySchedule(db: SupabaseClient, scheduleId: string) {
    const { data, error } = await db
        .from("construction_schedules")
        .select("schedule_id")
        .eq("schedule_id", scheduleId)
        .maybeSingle();
    throwIfError(error, "Could not verify construction schedule.");
    if (!data) throw new HttpError(400, "Select a valid construction schedule.", "VALIDATION_ERROR");
}

async function insertClosureRow(
    db: SupabaseClient,
    kind: "closure" | "access",
    input: z.infer<typeof createClosureSchema> | z.infer<typeof createAccessSchema>,
    actor?: string,
) {
    const fields: Record<string, unknown> =
        kind === "closure"
            ? {
                  kind,
                  title: input.title,
                  road: (input as z.infer<typeof createClosureSchema>).road,
                  area: input.area,
                  reason: (input as z.infer<typeof createClosureSchema>).reason,
                  alternative: input.alternative,
                  pedestrian: input.pedestrian || null,
                  extent: (input as z.infer<typeof createClosureSchema>).extent ?? "full",
                  hours_from: input.hours?.from ?? null,
                  hours_to: input.hours?.to ?? null,
                  path: input.path && input.path.length > 0 ? input.path : null,
                  latitude: input.latitude,
                  longitude: input.longitude,
                  start_at: input.startAt,
                  end_at: input.endAt,
                  status: (input as z.infer<typeof createClosureSchema>).status,
                  created_by_label: actor?.trim() || "",
              }
            : {
                  kind,
                  title: input.title,
                  road: "",
                  area: input.area,
                  reason: "",
                  alternative: input.alternative,
                  pedestrian: input.pedestrian || null,
                  extent: null,
                  hours_from: null,
                  hours_to: null,
                  path: input.path && input.path.length > 0 ? input.path : null,
                  latitude: input.latitude,
                  longitude: input.longitude,
                  start_at: input.startAt,
                  end_at: input.endAt,
                  status: "active",
                  created_by_label: actor?.trim() || "",
              };

    const { data, error } = await db.from("road_closures").insert(fields).select(INSERT_SELECT).single();
    throwIfError(error, "Could not publish road closure.");
    return mapRoadClosure(data as DbRoadClosureRow);
}

/** GET /api/closures — all closures/access notices plus derived time-state labels. */
closuresRouter.get("/closures", async (req, res) => {
    const db = authDb(req);
    const { data, error } = await db
        .from("v_road_closures_state")
        .select(CLOSURE_SELECT)
        .order("start_at", { ascending: false });
    throwIfError(error, "Could not load road closures.");
    const rows = (data ?? []) as DbRoadClosureRow[];
    const items = rows.map(mapRoadClosure);
    const states = Object.fromEntries(
        rows.filter((row) => row.state).map((row) => [row.closure_id, row.state as string]),
    );
    res.json({ items, states });
});

/** POST /api/closures — insert a temporary road closure. */
closuresRouter.post("/closures", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(createClosureSchema, req.body);
    assertDateOrder(input.startAt, input.endAt);
    if (input.scheduleId) {
        await verifySchedule(auth.db, input.scheduleId);
    }
    const closure = await insertClosureRow(auth.db, "closure", input, input.actor);
    res.status(201).json(closure);
});

/** POST /api/access-notices — publish access information for nearby businesses. */
closuresRouter.post("/access-notices", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(createAccessSchema, req.body);
    assertDateOrder(input.startAt, input.endAt);
    const notice = await insertClosureRow(auth.db, "access", input, input.actor);
    res.status(201).json(notice);
});

/** PATCH /api/closures/:id/status — end or reactivate a closure. */
closuresRouter.patch("/closures/:id/status", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(statusSchema, req.body);
    const { error } = await auth.db
        .from("road_closures")
        .update({ status: body.status })
        .eq("closure_id", req.params.id);
    throwIfError(error, "Could not update road closure status.");
    res.status(204).end();
});

/** POST /api/closures/:id/schedule — move a closure and its generated advisory to a schedule. */
closuresRouter.post("/closures/:id/schedule", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(scheduleSchema, req.body);
    const db = auth.db;
    const closureId = req.params.id;

    const { data: closure, error: cErr } = await db
        .from("road_closures")
        .select("closure_id, kind")
        .eq("closure_id", closureId)
        .maybeSingle();
    throwIfError(cErr, "Could not verify road closure.");
    if (!closure || closure.kind !== "closure") {
        throw new HttpError(404, "Road closure not found.", "NOT_FOUND");
    }

    await verifySchedule(db, body.scheduleId);

    const { error: delClosureErr } = await db
        .from("schedule_closures")
        .delete()
        .eq("closure_id", closureId)
        .neq("schedule_id", body.scheduleId);
    throwIfError(delClosureErr, "Could not update previous schedule link.");

    const { error: insClosureErr } = await db
        .from("schedule_closures")
        .upsert({ schedule_id: body.scheduleId, closure_id: closureId }, { onConflict: "schedule_id,closure_id" });
    throwIfError(insClosureErr, "Could not link closure to schedule.");

    const { data: generated, error: generatedErr } = await db
        .from("announcements")
        .select("announcement_id")
        .eq("source_closure_id", closureId);
    throwIfError(generatedErr, "Could not load generated advisory links.");
    const noticeIds = (generated ?? []).map((row) => row.announcement_id as string);
    if (noticeIds.length > 0) {
        const { error: delAnnErr } = await db
            .from("schedule_announcements")
            .delete()
            .in("announcement_id", noticeIds)
            .neq("schedule_id", body.scheduleId);
        throwIfError(delAnnErr, "Could not move generated advisory link.");

        const { error: insAnnErr } = await db
            .from("schedule_announcements")
            .upsert(
                noticeIds.map((announcementId) => ({ schedule_id: body.scheduleId, announcement_id: announcementId })),
                { onConflict: "schedule_id,announcement_id" },
            );
        throwIfError(insAnnErr, "Could not link generated advisory to schedule.");
    }

    res.status(204).end();
});

/** POST /api/closures/:id/notify — notify nearby active business owners via RPC. */
closuresRouter.post("/closures/:id/notify", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(notifySchema, req.body);
    const { data, error } = await auth.db.rpc("fn_notify_nearby_premises", {
        p_closure_id: req.params.id,
        p_radius_m: body.radiusM ?? 300,
    });
    throwIfError(error, "Could not notify nearby business owners.");
    res.json({ count: Number(data ?? 0) });
});
