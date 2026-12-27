import type { SupabaseClient } from "@supabase/supabase-js";

export interface AuthContext {
    userId: string | null;
    email: string | null;
    token: string | null;
    db: SupabaseClient;
    /** True when a supplied Bearer token was rejected (e.g. expired or revoked). */
    tokenRejected?: boolean;
}

declare global {
    namespace Express {
        interface Request {
            auth?: AuthContext;
        }
    }
}

export {};
