import type { SupabaseClient } from "@supabase/supabase-js";

export interface AuthContext {
    userId: string | null;
    email: string | null;
    token: string | null;
    db: SupabaseClient;
}

declare global {
    namespace Express {
        interface Request {
            auth?: AuthContext;
        }
    }
}

export {};
