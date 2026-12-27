import type { NextFunction, Request, Response } from "express";
import { HttpError } from "../lib/http.js";
import { anonSupabase, createUserClient } from "../lib/supabase.js";

function bearerToken(req: Request): string | null {
    const header = req.headers.authorization;
    if (!header) return null;
    const match = /^Bearer\s+(.+)$/i.exec(header);
    return match?.[1]?.trim() || null;
}

/**
 * Resolve optional caller identity once per request. With a Bearer token, the JWT is
 * verified by Supabase Auth and a JWT-scoped Supabase client is attached; without one
 * (or when a saved token is expired/revoked), the anon client is used so public routes
 * and public RLS policies still work. Routes that need a user call requireAuth().
 */
export async function attachAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
    const token = bearerToken(req);
    if (!token) {
        req.auth = { userId: null, email: null, token: null, db: anonSupabase };
        next();
        return;
    }

    const { data, error } = await anonSupabase.auth.getUser(token);
    if (error || !data.user) {
        req.auth = { userId: null, email: null, token: null, db: anonSupabase, tokenRejected: true };
        next();
        return;
    }

    req.auth = {
        userId: data.user.id,
        email: data.user.email ?? null,
        token,
        db: createUserClient(token),
    };
    next();
}

export function requireAuth(req: Request): NonNullable<Request["auth"]> & { userId: string } {
    const auth = req.auth;
    if (!auth || !auth.userId) {
        if (auth?.tokenRejected) {
            throw new HttpError(
                401,
                "Your session is invalid or has expired. Please sign in again.",
                "UNAUTHENTICATED",
            );
        }
        throw new HttpError(401, "You need to be signed in.", "UNAUTHENTICATED");
    }
    return { ...auth, userId: auth.userId };
}

export function requireUser(req: Request): { auth: NonNullable<Request["auth"]> & { userId: string } } {
    return { auth: requireAuth(req) };
}

export function authDb(req: Request) {
    if (!req.auth) {
        throw new HttpError(500, "Request authentication context is missing.", "INTERNAL_ERROR");
    }
    return req.auth.db;
}
