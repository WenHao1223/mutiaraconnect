import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { decodeDataUrl, photoUploadLimits, sanitizeStorageFileName } from "../lib/files.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import { signedUrls } from "../lib/storage.js";
import { authDb, requireAuth } from "../middleware/auth.js";
import {
    mapTicket,
    mapTrackedTicket,
    type DbTicketDetailRow,
    type DbTrackTicketRow,
} from "../mappers.js";
import type { Ticket } from "../domain.js";

export const ticketsRouter = Router();

const TICKET_DETAIL_SELECT =
    "ticket_id, category, location, latitude, longitude, description, status, submitted_at, updated_at, submitted_by, submitted_by_email, premise_id, premise_name, updates, photo_paths";

const ticketCategory = z.enum([
    "noise",
    "dust",
    "traffic",
    "pedestrian_access",
    "business_access",
    "safety",
    "other",
]);
const ticketStatus = z.enum(["received", "under_review", "in_progress", "resolved"]);

const submitSchema = z.object({
    email: z.string().max(254).optional(),
    category: ticketCategory,
    description: z.string().trim().min(1, "Description is required.").max(2000),
    location: z.string().trim().min(1, "Location is required.").max(200),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    premise: z.string().trim().max(200).optional(),
    premiseId: z.string().trim().max(100).optional(),
    photos: z.array(z.string().min(1)).max(5).optional(),
});

const trackSchema = z.object({ id: z.string().trim().min(1).max(64) });
const resolvedQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
});
const statusSchema = z.object({
    status: ticketStatus,
    message: z.string().trim().min(1, "Write a short update message.").max(2000),
    by: z.string().trim().max(120).optional(),
});

/** "fb1" / " FB-1 " / "1" -> "FB-1"; UUID/hex IDs like "fb-a1b2c3d4" -> "FB-A1B2C3D4". */
function normalizeTicketId(raw: string): string {
    const text = raw.trim().toUpperCase().replace(/\s+/g, "");
    const digits = text.match(/^(?:FB-?)?(\d+)$/)?.[1];
    return digits ? `FB-${digits}` : text;
}

async function loadTicketsFor(db: SupabaseClient): Promise<Ticket[]> {
    const { data, error } = await db
        .from("v_ticket_detail")
        .select(TICKET_DETAIL_SELECT)
        .order("updated_at", { ascending: false });
    throwIfError(error, "Could not load tickets.");
    const rows = (data ?? []) as DbTicketDetailRow[];
    const allPaths = rows.flatMap((row) => (Array.isArray(row.photo_paths) ? row.photo_paths : []));
    const urls = await signedUrls(db, "ticket-photos", allPaths);
    return rows.map((row) => mapTicket(row, urls));
}

async function trackTicketWith(db: SupabaseClient, id: string): Promise<Ticket | null> {
    const { data, error } = await db.rpc("fn_track_ticket", { p_ticket_id: id });
    throwIfError(error, "Could not look up ticket.");
    const row = Array.isArray(data) ? (data[0] as DbTrackTicketRow | undefined) : undefined;
    return row ? mapTrackedTicket(row) : null;
}

/** GET /api/tickets — signed-in tickets visible under RLS, with signed photo URLs. */
ticketsRouter.get("/", async (req, res) => {
    requireAuth(req);
    const tickets = await loadTicketsFor(authDb(req));
    res.json(tickets);
});

/** GET /api/tickets/resolved — public recently resolved tickets. */
ticketsRouter.get("/resolved", async (req, res) => {
    const query = resolvedQuerySchema.safeParse(req.query);
    if (!query.success) throw new HttpError(400, "Invalid limit.", "VALIDATION_ERROR");
    const limit = query.data.limit ?? 20;
    const db = authDb(req);
    const { data, error } = await db.rpc("fn_public_resolved_tickets", { p_limit: limit });
    throwIfError(error, "Could not load resolved tickets.");
    type ResolvedRow = {
        ticket_id: string;
        category: string;
        location: string;
        submitted_at: string;
        resolved_at: string;
        resolution: string | null;
    };
    const tickets: Ticket[] = ((data ?? []) as ResolvedRow[]).map((row) => ({
        id: row.ticket_id,
        category: row.category,
        location: row.location,
        description: "",
        status: "resolved",
        submittedAt: row.submitted_at,
        updatedAt: row.resolved_at,
        updates: row.resolution
            ? [{ status: "resolved", message: row.resolution, by: "Community Liaison", at: row.resolved_at }]
            : [],
    }));
    res.json(tickets);
});

/** POST /api/tickets/track — public progress-only lookup by tracking ID. */
ticketsRouter.post("/track", async (req, res) => {
    const body = parseBody(trackSchema, req.body);
    const normalized = normalizeTicketId(body.id);
    const ticket = await trackTicketWith(authDb(req), normalized);
    res.json({ ticket });
});

/** POST /api/tickets — submit a ticket as guest or signed-in user, uploading photos server-side. */
ticketsRouter.post("/", async (req, res) => {
    const input = parseBody(submitSchema, req.body);
    const auth = req.auth;
    if (!auth) throw new HttpError(500, "Request authentication context is missing.", "INTERNAL_ERROR");
    const db = auth.db;
    const userId = auth.userId;

    // Resolve premise_id if only a premise name was passed.
    let premiseId: string | null = input.premiseId ?? null;
    if (!premiseId && input.premise && userId) {
        const { data: ownPremises, error: premisesError } = await db
            .from("business_premises")
            .select("premise_id, name")
            .eq("owner_id", userId)
            .eq("is_active", true);
        throwIfError(premisesError, "Could not verify business premise.");
        const match = (ownPremises ?? []).find(
            (p) => p.premise_id === input.premise || p.name === input.premise,
        );
        premiseId = match ? (match.premise_id as string) : null;
    }

    const { data: ticketIdData, error } = await db.rpc("fn_submit_ticket", {
        p_category: input.category,
        p_location: input.location,
        p_description: input.description,
        p_latitude: input.latitude,
        p_longitude: input.longitude,
        p_premise_id: premiseId,
    });
    throwIfError(error, "Could not submit ticket.");
    const createdId = ticketIdData as string;

    const photos = input.photos ?? [];
    const uploadedPaths: string[] = [];
    if (userId && photos.length > 0) {
        try {
            const limits = photoUploadLimits();
            for (let i = 0; i < Math.min(photos.length, 5); i += 1) {
                const decoded = decodeDataUrl(photos[i]!, limits.allowedMimeTypes, limits.maxBytes, `Photo ${i + 1}`);
                const safeName = sanitizeStorageFileName(`photo-${i + 1}.${decoded.extension}`);
                const path = `${createdId}/${safeName}`;
                const { error: uploadError } = await db.storage
                    .from("ticket-photos")
                    .upload(path, decoded.buffer, { contentType: decoded.mime, upsert: false });
                if (uploadError) {
                    console.error("[ticket-photo-upload]", uploadError);
                    throw new HttpError(400, "Could not upload ticket photo.", "UPLOAD_FAILED");
                }
                uploadedPaths.push(path);
                const { error: rpcError } = await db.rpc("fn_attach_ticket_photo", {
                    p_ticket_id: createdId,
                    p_file_path: path,
                });
                if (rpcError) {
                    await db.storage.from("ticket-photos").remove([path]);
                    uploadedPaths.pop();
                    throwIfError(rpcError, "Could not attach photo to ticket.");
                }
            }
        } catch (error) {
            if (uploadedPaths.length > 0) {
                await db.storage.from("ticket-photos").remove(uploadedPaths);
            }
            throw error;
        }
    }

    if (userId) {
        const tickets = await loadTicketsFor(db);
        const found = tickets.find((ticket) => ticket.id === createdId);
        if (found) {
            res.status(201).json(found);
            return;
        }
    }

    const tracked = await trackTicketWith(db, createdId);
    if (tracked) {
        res.status(201).json({ ...tracked, description: input.description });
        return;
    }

    const now = new Date().toISOString();
    const fallback: Ticket = {
        id: createdId,
        category: input.category,
        location: input.location,
        latitude: input.latitude,
        longitude: input.longitude,
        description: input.description,
        status: "received",
        submittedAt: now,
        updatedAt: now,
        premise: input.premise,
        hasPhoto: Boolean(userId && photos.length > 0),
        updates: [{ status: "received", message: "We have received your ticket.", by: "System", at: now }],
    };
    res.status(201).json(fallback);
});

/** PATCH /api/tickets/:id/status — admin status update via DB RPC. */
ticketsRouter.patch("/:id/status", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(statusSchema, req.body);
    const ticketId = req.params.id;
    const { error } = await auth.db.rpc("fn_add_ticket_update", {
        p_ticket_id: ticketId,
        p_status: body.status,
        p_message: body.message,
        p_by_label: body.by || "Community Liaison",
    });
    throwIfError(error, "Could not update ticket status.");
    const tickets = await loadTicketsFor(auth.db);
    res.json({ ticket: tickets.find((ticket) => ticket.id === ticketId) ?? null });
});

