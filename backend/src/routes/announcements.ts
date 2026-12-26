import { Router } from "express";
import { z } from "zod";
import { authDb, requireAuth } from "../middleware/auth.js";
import { decodeDataUrl, documentUploadLimits } from "../lib/files.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mapAnnouncement, type DbAnnouncementFeedRow } from "../mappers.js";

export const announcementsRouter = Router();

const FEED_SELECT =
    "announcement_id, title, body, type, area, pinned, published_at, updated_at, created_by_label, source_closure_id, letter_path, closure_state, read_at, is_read";

const announcementType = z.enum(["closure", "construction", "general"]);

const publishSchema = z.object({
    title: z.string().trim().min(1, "Title is required.").max(200),
    body: z.string().trim().min(1, "Message is required.").max(5000),
    type: announcementType,
    area: z.string().trim().max(120).optional(),
    pinned: z.boolean().optional(),
    sourceClosureId: z.string().trim().min(1).max(100).optional(),
    actor: z.string().trim().max(120).optional(),
});

const pinSchema = z.object({ pinned: z.boolean() });
const letterSchema = z.object({ dataUrl: z.string().min(1) });
const readSchema = z.object({ announcementId: z.string().min(1).max(100) });
const readAllSchema = z.object({ ids: z.array(z.string().min(1).max(100)).max(1000).optional() });
const syncClosureSchema = z.object({
    closureId: z.string().min(1).max(100),
    title: z.string().min(1).max(200),
    body: z.string().min(1).max(5000),
    area: z.string().max(120).optional(),
});

/** GET /api/announcements — feed with per-user read state when authenticated. */
announcementsRouter.get("/", async (req, res) => {
    const db = authDb(req);
    const { data, error } = await db
        .from("v_announcement_feed")
        .select(FEED_SELECT)
        .order("pinned", { ascending: false })
        .order("published_at", { ascending: false });
    throwIfError(error, "Could not load announcements.");
    res.json(((data ?? []) as DbAnnouncementFeedRow[]).map(mapAnnouncement));
});

/** POST /api/announcements — publish a manual advisory or one generated notice per closure. */
announcementsRouter.post("/", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(publishSchema, req.body);
    const db = auth.db;

    if (input.sourceClosureId) {
        if (input.type !== "closure") {
            throw new HttpError(400, "A closure advisory must use the road closure category.", "VALIDATION_ERROR");
        }
        const { data: existing, error: existingError } = await db
            .from("v_announcement_feed")
            .select(FEED_SELECT)
            .eq("source_closure_id", input.sourceClosureId)
            .maybeSingle();
        throwIfError(existingError, "Could not check for an existing closure advisory.");
        if (existing) {
            res.json(mapAnnouncement(existing as DbAnnouncementFeedRow));
            return;
        }
    }

    const { data, error } = await db
        .from("announcements")
        .insert({
            title: input.title,
            body: input.body,
            type: input.type,
            area: input.area || null,
            pinned: Boolean(input.pinned),
            created_by_label: input.actor || "",
            source_closure_id: input.sourceClosureId ?? null,
        })
        .select(
            "announcement_id, title, body, type, area, pinned, published_at, updated_at, created_by_label, source_closure_id, letter_path",
        )
        .single();
    throwIfError(error, "Could not publish announcement.");
    res.status(201).json(mapAnnouncement(data as DbAnnouncementFeedRow));
});

/** PATCH /api/announcements/:id/pin — explicitly set pinned state. */
announcementsRouter.patch("/:id/pin", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(pinSchema, req.body);
    const { error } = await auth.db
        .from("announcements")
        .update({ pinned: body.pinned })
        .eq("announcement_id", req.params.id);
    throwIfError(error, "Could not update announcement pin status.");
    res.status(204).end();
});

/** Point an announcement at a new letter (null = none), then delete the PDF it used before. */
async function setLetter(db: SupabaseClient, id: string, path: string | null) {
    const { data, error } = await db.from("announcements").select("letter_path").eq("announcement_id", id).maybeSingle();
    throwIfError(error, "Could not load announcement.");
    if (!data) throw new HttpError(404, "This announcement no longer exists.", "NOT_FOUND");
    const { error: updateError } = await db.from("announcements").update({ letter_path: path }).eq("announcement_id", id);
    throwIfError(updateError, "Could not update the official letter.");
    if (data.letter_path) await db.storage.from("announcement-letters").remove([data.letter_path]);
}

/** POST /api/announcements/:id/letter — add or replace the official letter PDF. */
announcementsRouter.post("/:id/letter", async (req, res) => {
    const { db } = requireAuth(req);
    const { dataUrl } = parseBody(letterSchema, req.body);
    const file = decodeDataUrl(dataUrl, ["application/pdf"], documentUploadLimits().maxBytes, "The letter");
    // A new name each time, so browsers never show a cached copy of the old letter.
    const path = `${req.params.id}-${Date.now()}.pdf`;
    const { error } = await db.storage.from("announcement-letters").upload(path, file.buffer, { contentType: file.mime });
    if (error) {
        console.error("[announcement-letter-upload]", error);
        throw new HttpError(400, "Could not upload the letter.", "UPLOAD_FAILED");
    }
    try {
        await setLetter(db, req.params.id, path);
    } catch (failure) {
        await db.storage.from("announcement-letters").remove([path]);
        throw failure;
    }
    res.status(204).end();
});

/** DELETE /api/announcements/:id/letter — remove the official letter. */
announcementsRouter.delete("/:id/letter", async (req, res) => {
    await setLetter(requireAuth(req).db, req.params.id, null);
    res.status(204).end();
});

/** DELETE /api/announcements/:id — delete a notice and its letter; database cascades related links. */
announcementsRouter.delete("/:id", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("announcements").delete().eq("announcement_id", req.params.id).select("letter_path").maybeSingle();
    throwIfError(error, "Could not delete announcement.");
    if (data?.letter_path) await auth.db.storage.from("announcement-letters").remove([data.letter_path]);
    res.status(204).end();
});

/** POST /api/announcements/reads — upsert the signed-in user's read timestamp. */
announcementsRouter.post("/reads", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(readSchema, req.body);
    const { error } = await auth.db.from("announcement_reads").upsert(
        {
            profile_id: auth.userId,
            announcement_id: body.announcementId,
            read_at: new Date().toISOString(),
        },
        { onConflict: "profile_id,announcement_id" },
    );
    throwIfError(error, "Could not mark announcement as read.");
    res.status(204).end();
});

/** DELETE /api/announcements/reads/:id — remove the signed-in user's read mark. */
announcementsRouter.delete("/reads/:id", async (req, res) => {
    const auth = requireAuth(req);
    const { error } = await auth.db
        .from("announcement_reads")
        .delete()
        .eq("profile_id", auth.userId)
        .eq("announcement_id", req.params.id);
    throwIfError(error, "Could not mark announcement as unread.");
    res.status(204).end();
});

/** POST /api/announcements/reads/all — mark a set of announcements (or the whole feed) read. */
announcementsRouter.post("/reads/all", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(readAllSchema, req.body);
    let ids = body.ids;
    if (!ids) {
        const { data, error } = await auth.db.from("v_announcement_feed").select("announcement_id");
        throwIfError(error, "Could not load announcements.");
        ids = ((data ?? []) as Array<{ announcement_id: string }>).map((row) => row.announcement_id);
    }
    if (ids.length === 0) {
        res.status(204).end();
        return;
    }
    const now = new Date().toISOString();
    const { error } = await auth.db.from("announcement_reads").upsert(
        ids.map((announcementId) => ({
            profile_id: auth.userId,
            announcement_id: announcementId,
            read_at: now,
        })),
        { onConflict: "profile_id,announcement_id" },
    );
    throwIfError(error, "Could not mark announcements as read.");
    res.status(204).end();
});

/** POST /api/announcements/sync-closure — update existing closure-linked advisory text only. */
announcementsRouter.post("/sync-closure", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(syncClosureSchema, req.body);
    const { data: existing, error: fetchError } = await auth.db
        .from("announcements")
        .select("announcement_id")
        .eq("source_closure_id", input.closureId);
    throwIfError(fetchError, "Could not look up linked closure advisory.");
    if (!existing || existing.length === 0) {
        res.status(204).end();
        return;
    }
    const { error } = await auth.db
        .from("announcements")
        .update({
            title: input.title,
            body: input.body,
            area: input.area || null,
        })
        .eq("source_closure_id", input.closureId);
    throwIfError(error, "Could not update linked closure advisory.");
    res.status(204).end();
});
