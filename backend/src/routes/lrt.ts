import { Router } from "express";
import { z } from "zod";
import { authDb, requireAuth } from "../middleware/auth.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import {
    mapLrtLine,
    mapLrtStation,
    type DbLrtLineRow,
    type DbLrtStationRow,
} from "../mappers.js";

export const lrtRouter = Router();

/** GET /api/lrt — public LRT line and station metadata. */
lrtRouter.get("/", async (req, res) => {
    const db = authDb(req);
    const [linesRes, stationsRes] = await Promise.all([
        db.from("lrt_lines").select("line_id, name, badge, color").order("line_id", { ascending: true }),
        db
            .from("lrt_stations")
            .select(
                "station_id, code, name, line_id, zone, area, structure_type, status, current_phase, works_updated_on, works_source_url, description, landmark, facilities, latitude, longitude, svg_x, svg_y, label_position",
            )
            .order("code", { ascending: true }),
    ]);
    throwIfError(linesRes.error, "Could not load LRT lines.");
    throwIfError(stationsRes.error, "Could not load LRT stations.");
    const lines = ((linesRes.data ?? []) as DbLrtLineRow[]).map(mapLrtLine);
    const stations = ((stationsRes.data ?? []) as DbLrtStationRow[]).map(mapLrtStation);
    res.json({ lines, stations });
});

const worksSchema = z.object({
    status: z.enum(["upcoming", "ongoing", "completed"]),
    currentPhase: z.string().trim().min(1, "Describe the latest works.").max(300),
    worksUpdatedOn: z.string().date().refine((day) => new Date(`${day}T00:00:00+08:00`) <= new Date(), "The date cannot be in the future."),
    worksSourceUrl: z.string().trim().url().startsWith("https://", "Use a link that starts with https://").max(500),
});

/** PATCH /api/lrt/stations/:id — admins update a station's latest works (row access is checked by RLS). */
lrtRouter.patch("/stations/:id", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(worksSchema, req.body);
    const { data, error } = await auth.db
        .from("lrt_stations")
        .update({
            status: input.status,
            current_phase: input.currentPhase,
            works_updated_on: input.worksUpdatedOn,
            works_source_url: input.worksSourceUrl,
        })
        .eq("station_id", req.params.id)
        .select("station_id")
        .maybeSingle();
    throwIfError(error, "Could not update the station.");
    if (!data) throw new HttpError(404, "Station not found, or you cannot edit it.", "NOT_FOUND");
    res.status(204).end();
});
