import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
        "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Configure them in frontend/.env.",
    );
}

/**
 * Browser Supabase client used ONLY for Auth session lifecycle (password sign-in,
 * registration, OTP verification, token refresh, sign-out and `getSession`).
 * Table queries, RPC calls, Storage operations and Edge Function calls go through
 * the Node API wrapper in `backend/`, which forwards this session's JWT.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
    },
});

/** Turn a Supabase Auth error into a readable user-facing message. */
export function getSupabaseErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
    if (!error) return fallback;
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === "object" && "message" in error && typeof (error as { message: unknown }).message === "string") {
        const msg = (error as { message: string }).message;
        if (msg) return msg;
    }
    return fallback;
}
