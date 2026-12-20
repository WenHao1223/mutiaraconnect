import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import {
    genderFromDb,
    genderToDb,
    mapNotification,
    mapPremise,
    roleFromDb,
    type DbNotificationRow,
    type DbPremiseRow,
    type DbProfileRow,
} from "../mappers.js";
import type { AppUser } from "../domain.js";

export const accountRouter = Router();

const profilePatchSchema = z.object({
    name: z.string().trim().min(2, "Enter your full name.").max(120).optional(),
    gender: z.enum(["male", "female"]).nullable().optional(),
});

const notificationPrefSchema = z.object({ enabled: z.boolean() });
const sessionEventSchema = z.object({ action: z.enum(["sign_in", "sign_out"]) });
const notificationReadSchema = z.object({ read: z.boolean() });
const readAllSchema = z.object({ ids: z.array(z.string().min(1).max(100)).max(1000).optional() });

async function loadCurrentUser(db: SupabaseClient, userId: string) {
    const { data: profile, error } = await db
        .from("profiles")
        .select("profile_id, email, role, disp_name, ic, gender, mydigital_id, is_active, notif_paused, created_at, updated_at")
        .eq("profile_id", userId)
        .maybeSingle();
    throwIfError(error, "Could not load your account profile.");
    if (!profile) throw new HttpError(404, "Account profile not found.", "NOT_FOUND");

    const row = profile as DbProfileRow;
    const role = roleFromDb(row.role);
    let businesses: AppUser["businesses"];
    if (role === "business_premise") {
        const { data: premises, error: premisesError } = await db
            .from("business_premises")
            .select("premise_id, owner_id, name, reg_no, business_type, address, latitude, longitude, is_active, created_at")
            .eq("owner_id", userId)
            .eq("is_active", true)
            .order("created_at", { ascending: true });
        throwIfError(premisesError, "Could not load your business premises.");
        businesses = ((premises ?? []) as DbPremiseRow[]).map(mapPremise);
    }

    const user: AppUser = {
        id: row.profile_id,
        name: row.disp_name,
        email: row.email,
        role,
        active: row.is_active,
        notifPaused: row.notif_paused,
        myDigitalId: row.mydigital_id ?? undefined,
        ic: row.ic ?? undefined,
        gender: genderFromDb(row.gender),
        businesses,
    };
    return user;
}

/** GET /api/me — signed-in profile plus owned premises for business accounts. */
accountRouter.get("/me", async (req, res) => {
    const auth = requireAuth(req);
    const user = await loadCurrentUser(auth.db, auth.userId);
    res.json(user);
});

/** PATCH /api/me — update editable profile fields. */
accountRouter.patch("/me", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(profilePatchSchema, req.body);
    const patch: Record<string, string | null> = {};
    if (body.name !== undefined) patch.disp_name = body.name;
    if (body.gender !== undefined) patch.gender = genderToDb(body.gender ?? undefined);
    if (Object.keys(patch).length === 0) {
        throw new HttpError(400, "Nothing to update.", "VALIDATION_ERROR");
    }
    const { error } = await auth.db.from("profiles").update(patch).eq("profile_id", auth.userId);
    throwIfError(error, "Could not update your profile.");
    res.status(204).end();
});

/** PATCH /api/me/notifications — pause or resume non-security notifications. */
accountRouter.patch("/me/notifications", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(notificationPrefSchema, req.body);
    const { error } = await auth.db
        .from("profiles")
        .update({ notif_paused: !body.enabled })
        .eq("profile_id", auth.userId);
    throwIfError(error, "Could not update notification preference.");
    res.status(204).end();
});

/** POST /api/me/password-changed — record the password-change security notice. */
accountRouter.post("/me/password-changed", async (req, res) => {
    const auth = requireAuth(req);
    const { error } = await auth.db.rpc("fn_note_password_changed");
    throwIfError(error, "Could not record password change.");
    res.status(204).end();
});

/** POST /api/me/session-events — record sign-in / sign-out in the audit log. */
accountRouter.post("/me/session-events", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(sessionEventSchema, req.body);
    const { error } = await auth.db.rpc("fn_log_session_event", { p_action: body.action });
    throwIfError(error, "Could not record session event.");
    res.status(204).end();
});

/** GET /api/notifications — own notifications plus read-state IDs. */
accountRouter.get("/notifications", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("notifications")
        .select("notification_id, type, title, body, destination, reference_id, created_at, read_at")
        .order("created_at", { ascending: false });
    throwIfError(error, "Could not load notifications.");
    const rows = (data ?? []) as DbNotificationRow[];
    res.json({
        items: rows.map(mapNotification),
        readIds: rows.filter((row) => row.read_at !== null).map((row) => row.notification_id),
    });
});

/** PATCH /api/notifications/:id/read — mark one notification read or unread. */
accountRouter.patch("/notifications/:id/read", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(notificationReadSchema, req.body);
    const { error } = await auth.db
        .from("notifications")
        .update({ read_at: body.read ? new Date().toISOString() : null })
        .eq("notification_id", req.params.id);
    throwIfError(error, "Could not update notification.");
    res.status(204).end();
});

/** POST /api/notifications/read-all — mark supplied IDs (or all unread own rows) read. */
accountRouter.post("/notifications/read-all", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(readAllSchema, req.body);
    let ids = body.ids;
    if (!ids) {
        const { data, error } = await auth.db
            .from("notifications")
            .select("notification_id")
            .is("read_at", null);
        throwIfError(error, "Could not load notifications.");
        ids = ((data ?? []) as Array<{ notification_id: string }>).map((row) => row.notification_id);
    }
    if (ids.length === 0) {
        res.status(204).end();
        return;
    }
    const { error } = await auth.db
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .in("notification_id", ids);
    throwIfError(error, "Could not update notifications.");
    res.status(204).end();
});
