import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { invokeEdgeFunction } from "../lib/functions.js";
import { HttpError, parseBody, throwIfError } from "../lib/http.js";
import { authDb, requireAuth } from "../middleware/auth.js";
import {
    mapAuditLog,
    mapPremise,
    mapUserAdmin,
    roleToDb,
    type DbAuditLogRow,
    type DbPremiseRow,
    type DbUserAdminRow,
} from "../mappers.js";
import type { AppRole, BusinessAccount, BusinessProfile } from "../domain.js";

export const adminRouter = Router();

const roleSchema = z.enum(["resident", "business_premise", "admin", "super_admin"]);
const activeSchema = z.object({ active: z.boolean() });
const roleUpdateSchema = z.object({ role: roleSchema });
const inviteSchema = z.object({
    email: z.string().trim().email("Enter a valid email.").max(254),
    displayName: z.string().trim().min(1, "Enter a name.").max(120),
    role: z.enum(["resident", "business_premise", "admin"]),
});
const feedbackSchema = z.object({
    category: z.enum(["compliment", "complaint", "suggestion"]),
    message: z.string().trim().min(1, "A message is required.").max(2000),
});

const USER_SELECT =
    "profile_id, email, disp_name, role, role_name, is_active, ic, created_at, premise_count";

async function loadAdminUsers(db: SupabaseClient) {
    const { data, error } = await db
        .from("v_users_admin")
        .select(USER_SELECT)
        .order("created_at", { ascending: false });
    throwIfError(error, "Could not load user accounts.");
    return ((data ?? []) as DbUserAdminRow[]).map(mapUserAdmin);
}

async function resolveProfileId(db: SupabaseClient, identifier: string): Promise<string> {
    if (!identifier.includes("@")) return identifier;
    const { data, error } = await db
        .from("v_users_admin")
        .select("profile_id")
        .eq("email", identifier.trim().toLowerCase())
        .maybeSingle();
    throwIfError(error, "Could not find user account.");
    if (!data) throw new HttpError(404, "User account not found.", "NOT_FOUND");
    return (data as { profile_id: string }).profile_id;
}

/** GET /api/premises — public shop list without owner UUIDs. */
adminRouter.get("/premises", async (req, res) => {
    const db = authDb(req);
    const { data, error } = await db
        .from("v_premises_map")
        .select("premise_id, name, reg_no, business_type, address, latitude, longitude")
        .order("name", { ascending: true });
    throwIfError(error, "Could not load business premises.");
    res.json(((data ?? []) as DbPremiseRow[]).map(mapPremise));
});

/** GET /api/audit — newest admin-visible audit entries. */
adminRouter.get("/audit", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("audit_logs")
        .select("audit_id, at, actor_id, actor_label, action, detail")
        .order("at", { ascending: false })
        .limit(500);
    throwIfError(error, "Could not load audit log.");
    res.json(((data ?? []) as DbAuditLogRow[]).map(mapAuditLog));
});

/** GET /api/feedback — admin feedback list under RLS. */
adminRouter.get("/feedback", async (req, res) => {
    const auth = requireAuth(req);
    const { data, error } = await auth.db
        .from("feedback")
        .select("feedback_id, category, message, submitted_at")
        .order("submitted_at", { ascending: false });
    throwIfError(error, "Could not load feedback.");
    res.json(
        ((data ?? []) as Array<{ feedback_id: string; category: string; message: string; submitted_at: string }>).map(
            (row) => ({
                id: row.feedback_id,
                category: row.category,
                message: row.message,
                submittedAt: row.submitted_at,
            }),
        ),
    );
});

/** POST /api/feedback — public general feedback submission via RPC. */
adminRouter.post("/feedback", async (req, res) => {
    const input = parseBody(feedbackSchema, req.body);
    const { data: id, error } = await authDb(req).rpc("fn_submit_feedback", {
        p_category: input.category,
        p_message: input.message,
    });
    throwIfError(error, "Could not submit feedback.");
    res.status(201).json({
        id: id as string,
        category: input.category,
        message: input.message,
        submittedAt: new Date().toISOString(),
    });
});

/** GET /api/admin/users — account directory for admin pages. */
adminRouter.get("/admin/users", async (req, res) => {
    const auth = requireAuth(req);
    res.json(await loadAdminUsers(auth.db));
});

/** GET /api/admin/business-accounts — business accounts grouped with active premises. */
adminRouter.get("/admin/business-accounts", async (req, res) => {
    const auth = requireAuth(req);
    const [users, premisesRes] = await Promise.all([
        loadAdminUsers(auth.db),
        auth.db
            .from("business_premises")
            .select("premise_id, owner_id, name, reg_no, business_type, address, latitude, longitude, is_active, created_at")
            .eq("is_active", true)
            .order("name", { ascending: true }),
    ]);
    throwIfError(premisesRes.error, "Could not load business premises.");
    const premisesByOwner = new Map<string, BusinessProfile[]>();
    for (const row of (premisesRes.data ?? []) as DbPremiseRow[]) {
        if (!row.owner_id) continue;
        const list = premisesByOwner.get(row.owner_id) ?? [];
        list.push(mapPremise(row));
        premisesByOwner.set(row.owner_id, list);
    }
    const accounts: BusinessAccount[] = users
        .filter((user) => user.role === "business_premise")
        .map((user) => ({
            id: user.id,
            email: user.email,
            name: user.name,
            premises: premisesByOwner.get(user.id) ?? [],
        }));
    res.json(accounts);
});

/** PATCH /api/admin/users/:identifier/role — super-admin role change via RPC. */
adminRouter.patch("/admin/users/:identifier/role", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(roleUpdateSchema, req.body);
    const profileId = await resolveProfileId(auth.db, req.params.identifier);
    const { error } = await auth.db.rpc("fn_set_user_role", {
        p_profile_id: profileId,
        p_role: roleToDb(input.role as AppRole),
    });
    throwIfError(error, "Could not update user role.");
    res.status(204).end();
});

/** PATCH /api/admin/users/:identifier/active — activate/deactivate via RPC. */
adminRouter.patch("/admin/users/:identifier/active", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(activeSchema, req.body);
    const profileId = await resolveProfileId(auth.db, req.params.identifier);
    const { error } = await auth.db.rpc("fn_set_user_active", {
        p_profile_id: profileId,
        p_active: input.active,
    });
    throwIfError(error, "Could not update account status.");
    res.status(204).end();
});

/** POST /api/admin/users/invite — proxy the manage-users Edge Function. */
adminRouter.post("/admin/users/invite", async (req, res) => {
    const auth = requireAuth(req);
    const input = parseBody(inviteSchema, req.body);
    if (!auth.token) throw new HttpError(401, "You need to be signed in.", "UNAUTHENTICATED");
    const result = await invokeEdgeFunction<{ id: string; email: string; role: string }>(
        "manage-users",
        {
            action: "invite",
            email: input.email.toLowerCase(),
            displayName: input.displayName,
            role: roleToDb(input.role as AppRole),
        },
        auth.token,
        "Could not send invitation.",
    );
    res.status(201).json(result);
});
