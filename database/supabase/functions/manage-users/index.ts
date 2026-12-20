// manage-users: the one account action the browser cannot do itself, because it needs the
// service-role key (creating a login for someone else).
//
//   POST /functions/v1/manage-users   { "action": "invite", "email": "...", "displayName": "...", "role": "A" }
//
// Only a signed-in, active SUPER ADMIN may call it. Changing roles and (de)activating accounts
// do NOT go through here: the browser calls the database functions FN_SET_USER_ROLE and
// FN_SET_USER_ACTIVE, which check the caller and write the audit log.
//
// Secrets: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// FRONTEND_URL is set in supabase/functions/.env (local) or `supabase secrets set` (hosted).

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
    "Access-Control-Allow-Origin": Deno.env.get("FRONTEND_URL") ?? "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const INVITABLE_ROLES = ["R", "B", "A"] as const; // a super admin is never created by invitation
type InvitableRole = (typeof INVITABLE_ROLES)[number];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
}

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
    if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

    const url = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Sign in first." }, 401);

    // 1. Who is calling? Ask Auth with the caller's own token.
    const asCaller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await asCaller.auth.getUser();
    if (userError || !userData.user) return json({ error: "Invalid or expired session." }, 401);

    // 2. Must be an active super admin (checked in the database, not in the token).
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: caller } = await admin
        .from("profiles")
        .select("role, is_active")
        .eq("profile_id", userData.user.id)
        .maybeSingle();
    if (!caller?.is_active || caller.role !== "S") return json({ error: "Super admin only." }, 403);

    // 3. Validate the request.
    let body: Record<string, unknown>;
    try {
        body = await req.json();
    } catch {
        return json({ error: "Send a JSON body." }, 400);
    }
    if (body.action !== "invite") return json({ error: "Unknown action." }, 400);

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const role = body.role as InvitableRole;
    if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: "Enter a valid email." }, 400);
    if (displayName.length < 1 || displayName.length > 120) return json({ error: "Enter a name (up to 120 characters)." }, 400);
    if (!INVITABLE_ROLES.includes(role)) return json({ error: "Role must be R, B or A." }, 400);

    // 4. Invite. The sign-up trigger creates the profile as a resident; promote it afterwards
    //    (service role has no auth.uid(), so the profile guard allows it).
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { name: displayName },
        redirectTo: Deno.env.get("FRONTEND_URL") ?? undefined,
    });
    if (inviteError || !invited.user) return json({ error: inviteError?.message ?? "Invite failed." }, 400);

    if (role !== "R") {
        const { error: roleError } = await admin.from("profiles").update({ role }).eq("profile_id", invited.user.id);
        if (roleError) return json({ error: "Invited, but the role could not be set." }, 500);
    }

    await admin.from("audit_logs").insert({
        actor_id: userData.user.id,
        actor_label: userData.user.email ?? "super admin",
        action: "role_change",
        detail: `Invited ${email} as role ${role}.`,
    });

    return json({ id: invited.user.id, email, role });
});
