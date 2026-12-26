import { Router } from "express";
import { authDb } from "../middleware/auth.js";
import { throwIfError } from "../lib/http.js";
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
