import type { NextFunction, Request, Response } from "express";
import { ZodError, z, type ZodTypeAny } from "zod";

export class HttpError extends Error {
    status: number;
    code?: string;

    constructor(status: number, message: string, code?: string) {
        super(message);
        this.name = "HttpError";
        this.status = status;
        this.code = code;
    }
}

export function parseBody<T extends ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
    const result = schema.safeParse(body);
    if (!result.success) {
        const issue = result.error.issues[0];
        const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
        throw new HttpError(400, `${path}${issue?.message ?? "Invalid request body."}`, "VALIDATION_ERROR");
    }
    return result.data;
}

/** Optional link to the official source: blank means none. Only https, so it can never run a script. */
export const sourceUrlField = z.string().trim().max(500)
    .refine((value) => !value || (value.startsWith("https://") && URL.canParse(value)), "Use a full link that starts with https://");

/**
 * Convert Supabase/PostgREST errors into client-safe messages. User-facing RAISE
 * EXCEPTION messages from SECURITY DEFINER RPCs (SQLSTATE P0001) are safe to pass
 * through; raw schema details, constraint names and RLS messages never leave the server.
 */
export function supabaseError(error: unknown, fallback: string): HttpError {
    if (error instanceof HttpError) return error;
    if (error && typeof error === "object") {
        const candidate = error as { code?: unknown; message?: unknown; status?: unknown };
        if (candidate.code === "P0001" && typeof candidate.message === "string" && candidate.message.trim()) {
            return new HttpError(400, candidate.message.trim(), "DATABASE_REJECTED");
        }
    }
    return new HttpError(500, fallback, "UPSTREAM_ERROR");
}

export function throwIfError(error: unknown, fallback: string): void {
    if (error) {
        console.error("[supabase-error]", error);
        throw supabaseError(error, fallback);
    }
}

export function parseUuidParam(value: string, label = "id"): string {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(value)) {
        throw new HttpError(400, `Invalid ${label}.`, "VALIDATION_ERROR");
    }
    return value;
}

export function errorMiddleware(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
    if (error instanceof HttpError) {
        res.status(error.status).json({ error: error.message, code: error.code });
        return;
    }
    if (error instanceof ZodError) {
        res.status(400).json({ error: "Invalid request body.", code: "VALIDATION_ERROR" });
        return;
    }
    // Express JSON parser errors (malformed JSON / body too large).
    if (error && typeof error === "object" && "type" in error) {
        const type = (error as { type?: unknown }).type;
        if (type === "entity.too.large") {
            res.status(413).json({ error: "Request body is too large.", code: "PAYLOAD_TOO_LARGE" });
            return;
        }
        if (type === "entity.parse.failed") {
            res.status(400).json({ error: "Send a valid JSON body.", code: "INVALID_JSON" });
            return;
        }
    }
    console.error("[unhandled-error]", error);
    res.status(500).json({ error: "Something went wrong. Please try again.", code: "INTERNAL_ERROR" });
}
