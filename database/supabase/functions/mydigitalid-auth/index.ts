// mydigitalid-auth: completes the MyDigital ID SSO (Keycloak OIDC) authorization-code flow
// on the server and returns a one-time Supabase token_hash so the browser can open a session.
//
//   POST /functions/v1/mydigitalid-auth   { "code": "<authorization code>" }
//   -> { "token_hash": "...", "type": "magiclink" }
//
// The browser redirects to
//   <MYDIGITALID_BASE_URL>/realms/<MYDIGITALID_REALM>/protocol/openid-connect/auth
// with redirect_uri = <FRONTEND_URL>/auth/mydigitalid/callback. Register that exact URI on
// the MyDigital ID SSO client. The client secret stays here, never in the browser.
//
// Account mapping (service role):
//   1. PROFILES row with MYDIGITAL_ID = Keycloak subject, or the same IC number -> sign in.
//      Deactivated accounts are refused.
//   2. No match -> create a Supabase user (trigger makes the profile as resident 'R') using
//      the email from MyDigital ID when present, otherwise <ic>@mydigitalid.local.
//   The profile's MYDIGITAL_ID is then set to the Keycloak subject.
//
// Demo mode: set MYDIGITALID_DEMO_MODE=true to accept local demo authorization codes
// from the frontend demo identity-provider page (VITE_MYDIGITALID_DEMO=true) without
// MyDigital ID credentials. Never enable this in production; it skips identity proof.
//
// Secrets: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by
// Supabase. Set FRONTEND_URL, MYDIGITALID_BASE_URL, MYDIGITALID_REALM, MYDIGITALID_CLIENT_ID
// and MYDIGITALID_CLIENT_SECRET in supabase/functions/.env (local) or with
// `supabase secrets set` (hosted).

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
    "Access-Control-Allow-Origin": Deno.env.get("FRONTEND_URL") ?? "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SYNTHETIC_EMAIL_DOMAIN = "mydigitalid.local";

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
}

function normalizeIc(value: unknown): string {
    return typeof value === "string" || typeof value === "number" ? String(value).replace(/\D/g, "") : "";
}

function normalizeEmail(value: unknown): string {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizeName(value: unknown): string {
    const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
    return name.slice(0, 120);
}

/** Decode the base64url JSON code produced by the frontend's demo identity provider. */
function parseDemoAuthorizationCode(value: string): { ic: string; name: string } | null {
    if (!value.startsWith("demo.")) return null;
    try {
        const base64 = value.slice("demo.".length).replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
        const binary = atob(padded);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { ic?: unknown; name?: unknown };
        const ic = normalizeIc(parsed.ic);
        const name = normalizeName(parsed.name);
        if (!/^\d{12}$/.test(ic) || name.length < 2) return null;
        return { ic, name };
    } catch {
        return null;
    }
}

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
    if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

    const frontendUrl = (Deno.env.get("FRONTEND_URL") ?? "").trim().replace(/\/+$/, "");
    const baseUrl = (Deno.env.get("MYDIGITALID_BASE_URL") ?? "https://sso.digital-id.my").trim().replace(/\/+$/, "");
    const realm = (Deno.env.get("MYDIGITALID_REALM") ?? "mydid").trim();
    const clientId = (Deno.env.get("MYDIGITALID_CLIENT_ID") ?? "").trim();
    const clientSecret = (Deno.env.get("MYDIGITALID_CLIENT_SECRET") ?? "").trim();
    const demoMode = (Deno.env.get("MYDIGITALID_DEMO_MODE") ?? "").trim().toLowerCase() === "true";

    let body: Record<string, unknown>;
    try {
        body = await req.json();
    } catch {
        return json({ error: "Send a JSON body." }, 400);
    }
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!code) return json({ error: "Missing authorization code." }, 400);

    let nric: string;
    let name: string;
    let subject: string;
    let emailFromId: string;

    if (body.demo === true) {
        // Learning/demo mode: the frontend demo page supplies the claimed identity instead
        // of a verified MyDigital ID userinfo response. Requires explicit server opt-in.
        if (!demoMode) {
            return json({ error: "MyDigitalID demo mode is not enabled on the server." }, 403);
        }
        const demoIdentity = parseDemoAuthorizationCode(code);
        if (!demoIdentity) {
            return json({ error: "Invalid demo authorization code." }, 422);
        }
        nric = demoIdentity.ic;
        name = demoIdentity.name;
        subject = `demo:${nric}`;
        emailFromId = "";
    } else {
        if (!frontendUrl || !baseUrl || !realm || !clientId || !clientSecret) {
            console.error("mydigitalid-auth: missing MyDigitalID / FRONTEND_URL configuration.");
            return json({ error: "MyDigitalID sign-in is not configured on the server." }, 500);
        }

        const redirectUri = `${frontendUrl}/auth/mydigitalid/callback`;
        const realmBase = `${baseUrl}/realms/${encodeURIComponent(realm)}/protocol/openid-connect`;

        // 1. Exchange the authorization code for tokens (confidential client).
        let accessToken = "";
        try {
            const tokenRes = await fetch(`${realmBase}/token`, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
                body: new URLSearchParams({
                    grant_type: "authorization_code",
                    client_id: clientId,
                    client_secret: clientSecret,
                    code,
                    redirect_uri: redirectUri,
                }).toString(),
            });
            if (!tokenRes.ok) {
                console.error("mydigitalid-auth: token exchange failed", tokenRes.status, (await tokenRes.text()).slice(0, 300));
                return json({ error: "MyDigitalID could not verify your sign-in. Please try again." }, 401);
            }
            const tokens = await tokenRes.json();
            accessToken = typeof tokens.access_token === "string" ? tokens.access_token : "";
        } catch (e) {
            console.error("mydigitalid-auth: token request error", (e as Error).message);
            return json({ error: "Could not reach MyDigitalID. Please try again." }, 502);
        }
        if (!accessToken) return json({ error: "MyDigitalID did not return an access token." }, 502);

        // 2. Read the verified identity: MyDigital ID puts the MyKad IC in `nric` and the full name in `nama`.
        let info: Record<string, unknown>;
        try {
            const infoRes = await fetch(`${realmBase}/userinfo`, {
                headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
            });
            if (!infoRes.ok) {
                console.error("mydigitalid-auth: userinfo failed", infoRes.status);
                return json({ error: "Could not read your MyDigitalID profile. Please try again." }, 502);
            }
            info = await infoRes.json();
        } catch (e) {
            console.error("mydigitalid-auth: userinfo request error", (e as Error).message);
            return json({ error: "Could not reach MyDigitalID. Please try again." }, 502);
        }

        const verifiedIc = normalizeIc(info.nric ?? info.ic_number ?? info.ic);
        if (!/^\d{12}$/.test(verifiedIc)) {
            return json({ error: "MyDigitalID did not return a valid MyKad IC number." }, 422);
        }
        nric = verifiedIc;
        name = normalizeName(info.nama ?? info.name ?? info.preferred_username) || "MyDigitalID user";
        subject = typeof info.sub === "string" && info.sub.trim() ? info.sub.trim().slice(0, 255) : nric;
        const verifiedEmail = normalizeEmail(info.email);
        emailFromId = EMAIL_RE.test(verifiedEmail) && verifiedEmail.length <= 254 ? verifiedEmail : "";
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth: { persistSession: false, autoRefreshToken: false },
    });

    // 3. Find the matching profile: by MyDigitalID subject first, then by IC number.
    const profileColumns = "profile_id, email, is_active, mydigital_id";
    let profile: { profile_id: string; email: string; is_active: boolean; mydigital_id: string | null } | null = null;

    const bySubject = await admin.from("profiles").select(profileColumns).eq("mydigital_id", subject).maybeSingle();
    if (bySubject.error) {
        console.error("mydigitalid-auth: profile lookup failed", bySubject.error.message);
        return json({ error: "Could not check your account. Please try again." }, 500);
    }
    profile = bySubject.data;

    if (!profile) {
        const byIc = await admin.from("profiles").select(profileColumns).eq("ic", nric).maybeSingle();
        if (byIc.error) {
            console.error("mydigitalid-auth: profile lookup by IC failed", byIc.error.message);
            return json({ error: "Could not check your account. Please try again." }, 500);
        }
        profile = byIc.data;
    }

    let email: string;

    if (profile) {
        if (profile.is_active === false) {
            return json({ error: "This account has been deactivated." }, 403);
        }
        if (profile.mydigital_id !== subject) {
            const { error: linkError } = await admin
                .from("profiles")
                .update({ mydigital_id: subject })
                .eq("profile_id", profile.profile_id);
            if (linkError) {
                console.error("mydigitalid-auth: could not link MYDIGITAL_ID", linkError.message);
                return json({ error: "Could not link your MyDigitalID. Please try again." }, 500);
            }
        }
        email = profile.email;
    } else {
        // 4. New account. Use the MyDigital ID email if it is not already taken, else a
        //    synthetic non-routable address keyed by IC (the user signs in via MyDigital ID).
        const candidates = emailFromId ? [emailFromId, `${nric}@${SYNTHETIC_EMAIL_DOMAIN}`] : [`${nric}@${SYNTHETIC_EMAIL_DOMAIN}`];
        let chosen = "";
        for (const candidate of candidates) {
            const { data: taken, error: takenError } = await admin
                .from("profiles")
                .select("profile_id")
                .ilike("email", candidate)
                .maybeSingle();
            if (takenError) {
                console.error("mydigitalid-auth: email lookup failed", takenError.message);
                return json({ error: "Could not create your account. Please try again." }, 500);
            }
            if (!taken) {
                chosen = candidate;
                break;
            }
        }
        if (!chosen) {
            return json(
                { error: "An account with your MyDigitalID email already exists. Sign in with email and password, or contact support." },
                409,
            );
        }
        email = chosen;

        const { data: created, error: createError } = await admin.auth.admin.createUser({
            email,
            email_confirm: true,
            user_metadata: { name, ic: nric },
        });
        if (createError || !created.user) {
            console.error("mydigitalid-auth: createUser failed", createError?.message);
            return json({ error: "Could not create your account. Please try again." }, 500);
        }

        const { error: linkError } = await admin
            .from("profiles")
            .update({ mydigital_id: subject })
            .eq("profile_id", created.user.id);
        if (linkError) {
            console.error("mydigitalid-auth: could not set MYDIGITAL_ID", linkError.message);
            return json({ error: "Could not finish creating your account. Please try again." }, 500);
        }
    }

    // 5. Return a one-time token hash; the browser exchanges it for a Supabase session via verifyOtp.
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) {
        console.error("mydigitalid-auth: generateLink failed", linkError?.message);
        return json({ error: "Could not start your session. Please try again." }, 500);
    }

    return json({ token_hash: tokenHash, type: "magiclink" });
});
