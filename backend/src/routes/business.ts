import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { decodeDataUrl, documentUploadLimits, sanitizeStorageFileName } from "../lib/files.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import { signedUrls } from "../lib/storage.js";
import { requireAuth } from "../middleware/auth.js";
import {
    mapBusinessApplication,
    mapPremise,
    mapSupportRequest,
    type DbApplicationDocument,
    type DbApplicationQueueRow,
    type DbPremiseRow,
    type DbSupportQueueRow,
} from "../mappers.js";

export const businessRouter = Router();

const APPLICATION_SELECT =
    "application_id, kind, status, applicant_id, applicant_name, applicant_email, business_name, reg_no, business_type, contact_phone, premise_address, latitude, longitude, submitted_at, rejection_reason, reviewed_by_name, reviewed_at, documents";

const SUPPORT_SELECT =
    "request_id, status, type, note, owner_id, owner_name, premise_id, premise_name, submitted_at, reply, replied_at, replied_by_name";

const businessType = z.enum(["food_beverage", "retail", "services", "health", "lodging", "other"]);
const supportType = z.enum(["signage", "delivery", "parking"]);

const uploadFileSchema = z.object({
    name: z.string().trim().min(1).max(200),
    dataUrl: z.string().min(1),
});
const documentRefSchema = z.object({
    name: z.string().trim().min(1).max(200),
    path: z.string().min(1).max(500),
});

const uploadsSchema = z.object({ files: z.array(uploadFileSchema).min(1).max(5) });
const signedUrlsSchema = z.object({ paths: z.array(z.string().min(1).max(500)).max(20) });

const applicationSchema = z.object({
    kind: z.enum(["account", "premise"]).optional(),
    businessName: z.string().trim().min(1, "Business name is required.").max(120),
    registrationNumber: z.string().trim().min(1, "SSM registration number is required.").max(100),
    businessType,
    contactPhone: z.string().trim().min(1, "Contact phone is required.").max(60),
    premiseAddress: z.string().trim().min(1, "Premise address is required.").max(300),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    documents: z.array(documentRefSchema).max(5).optional(),
    files: z.array(uploadFileSchema).max(5).optional(),
});

const reviewSchema = z.object({
    approve: z.boolean(),
    reason: z.string().trim().max(500).nullable().optional(),
});

const supportSubmitSchema = z.object({
    premiseId: z.string().trim().min(1).max(100),
    type: supportType,
    note: z.string().trim().min(1, "Describe what you need.").max(1000),
});

const supportReplySchema = z.object({
    status: z.enum(["arranged", "declined"]),
    reply: z.string().trim().min(1, "A reply is required.").max(1000),
});

async function uploadBusinessDocuments(
    db: SupabaseClient,
    userId: string,
    files: Array<{ name: string; dataUrl: string }>,
): Promise<DbApplicationDocument[]> {
    const limits = documentUploadLimits();
    const uploaded: DbApplicationDocument[] = [];
    try {
        for (const file of files) {
            const decoded = decodeDataUrl(file.dataUrl, limits.allowedMimeTypes, limits.maxBytes, file.name);
            const safeName = sanitizeStorageFileName(file.name);
            const path = `${userId}/${safeName}`;
            const { error } = await db.storage.from("business-documents").upload(path, decoded.buffer, {
                contentType: decoded.mime,
                upsert: false,
            });
            if (error) {
                console.error("[business-document-upload]", error);
                throw new HttpError(400, `Could not upload ${file.name}.`, "UPLOAD_FAILED");
            }
            uploaded.push({ name: file.name, path });
        }
    } catch (error) {
        if (uploaded.length > 0) {
            await db.storage.from("business-documents").remove(uploaded.map((item) => item.path));
        }
        throw error;
    }
    return uploaded;
}

async function fetchApplication(db: SupabaseClient, applicationId: string) {
    const { data, error } = await db
        .from("v_application_queue")
        .select(APPLICATION_SELECT)
        .eq("application_id", applicationId)
        .maybeSingle();
    throwIfError(error, "Could not reload application details.");
    if (!data) {
        throw new HttpError(500, "Application submitted, but could not reload its details. Refresh the page.", "RELOAD_FAILED");
    }
    return mapBusinessApplication(data as DbApplicationQueueRow);
}

async function fetchSupportRequest(db: SupabaseClient, requestId: string) {
    const { data, error } = await db
        .from("v_support_queue")
        .select(SUPPORT_SELECT)
        .eq("request_id", requestId)
        .maybeSingle();
    throwIfError(error, "Could not reload support request.");
    if (!data) {
        throw new HttpError(500, "Support request sent, but could not reload the list.", "RELOAD_FAILED");
    }
    return mapSupportRequest(data as DbSupportQueueRow);
}

/** GET /api/business/applications — own applications or admin queue under RLS. */
businessRouter.get("/applications", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("v_application_queue")
        .select(APPLICATION_SELECT)
        .order("submitted_at", { ascending: false });
    throwIfError(error, "Could not load business applications.");
    res.json(((data ?? []) as DbApplicationQueueRow[]).map(mapBusinessApplication));
});

/** GET /api/business/premises — active premises owned by the signed-in user. */
businessRouter.get("/premises", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("business_premises")
        .select("premise_id, owner_id, name, reg_no, business_type, address, latitude, longitude, is_active, created_at")
        .eq("owner_id", auth.userId)
        .eq("is_active", true)
        .order("created_at", { ascending: true });
    throwIfError(error, "Could not load your business premises.");
    res.json(((data ?? []) as DbPremiseRow[]).map(mapPremise));
});

/** POST /api/business/documents — upload 1-5 private supporting documents. */
businessRouter.post("/documents", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(uploadsSchema, req.body);
    const docs = await uploadBusinessDocuments(auth.db, auth.userId, body.files);
    res.status(201).json(docs);
});

/** POST /api/business/documents/signed-urls — short-lived URLs for private application documents. */
businessRouter.post("/documents/signed-urls", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(signedUrlsSchema, req.body);
    const urls = await signedUrls(auth.db, "business-documents", body.paths);
    res.json(urls);
});

/** POST /api/business/applications — upload files if needed, submit via RPC, return created DTO. */
businessRouter.post("/applications", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(applicationSchema, req.body);
    const db = auth.db;

    let docs: DbApplicationDocument[] = input.documents ?? [];
    let uploadedDocs: DbApplicationDocument[] = [];
    if (input.files && input.files.length > 0) {
        uploadedDocs = await uploadBusinessDocuments(db, auth.userId, input.files);
        docs = uploadedDocs;
    }
    if (docs.length < 1 || docs.length > 5) {
        throw new HttpError(
            400,
            "Attach between 1 and 5 supporting documents (PDF, JPEG, or PNG).",
            "VALIDATION_ERROR",
        );
    }

    const kind = input.kind ?? "account";
    const { data: appId, error } = await db.rpc("fn_submit_business_application", {
        p_kind: kind,
        p_business_name: input.businessName,
        p_reg_no: input.registrationNumber,
        p_business_type: input.businessType,
        p_contact_phone: input.contactPhone,
        p_address: input.premiseAddress,
        p_latitude: input.latitude,
        p_longitude: input.longitude,
        p_documents: docs,
    });
    if (error) {
        if (uploadedDocs.length > 0) {
            await db.storage.from("business-documents").remove(uploadedDocs.map((item) => item.path));
        }
        throwIfError(error, "Could not submit business application.");
    }

    const created = await fetchApplication(db, appId as string);
    res.status(201).json(created);
});

/** DELETE /api/business/premises/:id — soft-remove an owned premise via RPC. */
businessRouter.delete("/premises/:id", async (req, res) => {
    const auth = requireAuth(req);
    const { error } = await auth.db.rpc("fn_remove_premise", { p_premise_id: req.params.id });
    throwIfError(error, "Could not remove business premise.");
    res.status(204).end();
});

/** GET /api/business/support-requests — visible support requests under RLS. */
businessRouter.get("/support-requests", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("v_support_queue")
        .select(SUPPORT_SELECT)
        .order("submitted_at", { ascending: false });
    throwIfError(error, "Could not load support requests.");
    res.json(((data ?? []) as DbSupportQueueRow[]).map(mapSupportRequest));
});

/** POST /api/business/support-requests — create via RPC and return the new DTO. */
businessRouter.post("/support-requests", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(supportSubmitSchema, req.body);
    const { data: id, error } = await auth.db.rpc("fn_submit_support_request", {
        p_premise_id: input.premiseId,
        p_type: input.type,
        p_note: input.note,
    });
    throwIfError(error, "Could not send support request.");
    const created = await fetchSupportRequest(auth.db, id as string);
    res.status(201).json(created);
});

/** PATCH /api/business/support-requests/:id — admin answer via RPC. */
businessRouter.patch("/support-requests/:id", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(supportReplySchema, req.body);
    const { error } = await auth.db.rpc("fn_reply_support_request", {
        p_request_id: req.params.id,
        p_arranged: input.status === "arranged",
        p_reply: input.reply,
    });
    throwIfError(error, "Could not respond to support request.");
    res.status(204).end();
});

/** POST /api/business/applications/:id/review — approve or reject via RPC. */
businessRouter.post("/applications/:id/review", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(reviewSchema, req.body);
    if (!input.approve && (input.reason?.trim().length ?? 0) < 5) {
        throw new HttpError(400, "Tell the applicant why, in a sentence or two.", "VALIDATION_ERROR");
    }
    const { error } = await auth.db.rpc("fn_review_application", {
        p_application_id: req.params.id,
        p_approve: input.approve,
        p_reason: input.approve ? null : input.reason?.trim() ?? null,
    });
    throwIfError(error, "Could not review application.");
    res.status(204).end();
});
