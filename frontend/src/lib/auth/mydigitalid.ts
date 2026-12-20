/**
 * MyDigital ID SSO (Keycloak OIDC) browser helpers.
 *
 * The browser starts the standard authorization-code flow with the public config
 * (VITE_MYDIGITALID_*), and the `mydigitalid-auth` Edge Function exchanges the code
 * using the client secret and maps the verified IC to a Supabase account.
 *
 * The redirect URI is `${window.location.origin}${PATHS.mydigitalCallback}` and must be
 * registered on the MyDigital ID SSO client (e.g. http://localhost:5173/auth/mydigitalid/callback).
 *
 * For learning/demo environments without MyDigital ID credentials, set
 * VITE_MYDIGITALID_DEMO=true. The browser then uses a local demo identity-provider page
 * (PATHS.mydigitalDemo) that produces an OAuth-like code for the same callback and Edge
 * Function account-mapping flow. Pair it with MYDIGITALID_DEMO_MODE=true on the function.
 */

import { PATHS } from "@/routes";

const PENDING_KEY = "mutiaraconnect.mydigitalid.pending";
const DEFAULT_BASE_URL = "https://sso.digital-id.my";
const DEFAULT_REALM = "mydid";
const DEMO_CODE_PREFIX = "demo.";

export interface MyDigitalIdConfig {
    baseUrl: string;
    realm: string;
    clientId: string;
    demo: boolean;
}

export interface MyDigitalIdPending {
    state: string;
    nonce: string;
    returnTo: string;
    redirectUri: string;
    demo: boolean;
}

export interface MyDigitalIdDemoIdentity {
    ic: string;
    name: string;
}

export function getMyDigitalIdConfig(): MyDigitalIdConfig {
    const baseUrl = ((import.meta.env.VITE_MYDIGITALID_BASE_URL as string | undefined) ?? "").trim().replace(/\/+$/, "");
    const realm = ((import.meta.env.VITE_MYDIGITALID_REALM as string | undefined) ?? "").trim();
    const clientId = ((import.meta.env.VITE_MYDIGITALID_CLIENT_ID as string | undefined) ?? "").trim();
    const demoValue = ((import.meta.env.VITE_MYDIGITALID_DEMO as string | undefined) ?? "").trim().toLowerCase();
    return {
        baseUrl: baseUrl || DEFAULT_BASE_URL,
        realm: realm || DEFAULT_REALM,
        clientId,
        demo: demoValue === "true" || demoValue === "1",
    };
}

export function isMyDigitalIdDemo(): boolean {
    return getMyDigitalIdConfig().demo;
}

export function isMyDigitalIdConfigured(): boolean {
    const config = getMyDigitalIdConfig();
    return config.demo || config.clientId.length > 0;
}

function randomToken(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Only allow same-origin app paths as the post-login return target. */
function safeReturnTo(returnTo?: string): string {
    if (!returnTo || !returnTo.startsWith("/") || returnTo.startsWith("//")) return PATHS.home;
    if (returnTo.startsWith(PATHS.mydigitalCallback)) return PATHS.home;
    return returnTo;
}

export function getMyDigitalIdRedirectUri(): string {
    return `${window.location.origin}${PATHS.mydigitalCallback}`;
}

/** Build an OAuth-like authorization code for the local demo identity provider. */
export function createDemoAuthorizationCode(identity: MyDigitalIdDemoIdentity): string {
    const json = JSON.stringify({ ic: identity.ic.replace(/\D/g, ""), name: identity.name.trim().slice(0, 120) });
    const bytes = new TextEncoder().encode(json);
    let binary = "";
    bytes.forEach((b) => {
        binary += String.fromCharCode(b);
    });
    const base64 = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return `${DEMO_CODE_PREFIX}${base64}`;
}

/** Decode a demo code in the browser (the Edge Function independently validates it). */
export function parseDemoAuthorizationCode(code: string): MyDigitalIdDemoIdentity | null {
    if (!code.startsWith(DEMO_CODE_PREFIX)) return null;
    try {
        const base64 = code.slice(DEMO_CODE_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
        const binary = atob(padded);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<MyDigitalIdDemoIdentity>;
        const ic = typeof parsed.ic === "string" ? parsed.ic.replace(/\D/g, "") : "";
        const name = typeof parsed.name === "string" ? parsed.name.trim().slice(0, 120) : "";
        if (!/^\d{12}$/.test(ic) || name.length < 2) return null;
        return { ic, name };
    } catch {
        return null;
    }
}

/** Store OAuth state and send the browser to the MyDigital ID SSO (or local demo) login page. */
export function redirectToMyDigitalId(returnTo?: string): void {
    const { baseUrl, realm, clientId, demo } = getMyDigitalIdConfig();
    if (!demo && !clientId) {
        throw new Error("MyDigitalID sign-in is not configured. Set VITE_MYDIGITALID_CLIENT_ID or VITE_MYDIGITALID_DEMO in frontend/.env.");
    }

    const redirectUri = getMyDigitalIdRedirectUri();
    const pending: MyDigitalIdPending = {
        state: randomToken(),
        nonce: randomToken(),
        returnTo: safeReturnTo(returnTo),
        redirectUri,
        demo,
    };
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));

    let url: URL;
    if (demo) {
        url = new URL(PATHS.mydigitalDemo, window.location.origin);
        url.searchParams.set("client_id", "demo");
    } else {
        url = new URL(`${baseUrl}/realms/${encodeURIComponent(realm)}/protocol/openid-connect/auth`);
        url.searchParams.set("client_id", clientId);
    }
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid profile");
    url.searchParams.set("state", pending.state);
    url.searchParams.set("nonce", pending.nonce);
    url.searchParams.set("prompt", "login");

    window.location.assign(url.toString());
}

/** Validate and clear the pending OAuth state from the callback. Returns null on mismatch. */
export function takeMyDigitalIdPending(state: string): MyDigitalIdPending | null {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    if (!raw || !state) return null;
    try {
        const pending = JSON.parse(raw) as Partial<MyDigitalIdPending>;
        if (
            typeof pending.state !== "string" ||
            typeof pending.nonce !== "string" ||
            typeof pending.returnTo !== "string" ||
            typeof pending.redirectUri !== "string"
        ) {
            return null;
        }
        if (pending.state !== state) return null;
        return {
            state: pending.state,
            nonce: pending.nonce,
            returnTo: pending.returnTo,
            redirectUri: pending.redirectUri,
            demo: pending.demo === true,
        };
    } catch {
        return null;
    }
}
