import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config.js";

/**
 * Public (anon) Supabase client. No database tables are ever queried from the browser;
 * this client is used for public API routes and for verifying user JWTs.
 */
export const anonSupabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
    },
});

/**
 * Per-request client carrying the caller's JWT. PostgREST and Storage execute every
 * query as `authenticated` (or `anon` when no token was supplied), so PostgreSQL RLS,
 * column grants, SECURITY DEFINER RPCs and bucket policies remain authoritative.
 */
export function createUserClient(accessToken: string): SupabaseClient {
    return createClient(config.supabaseUrl, config.supabaseAnonKey, {
        global: {
            headers: { Authorization: `Bearer ${accessToken}` },
        },
        auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
        },
    });
}
