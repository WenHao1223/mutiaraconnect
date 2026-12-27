import { toast as sonnerToast } from "sonner";
import { supabase } from "@/lib/supabase";

const configured = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
const API_BASE = (configured || "/api").replace(/\/+$/, "");

let expiredTokenNotified: string | null = null;

export class ApiError extends Error {
    status: number;
    code?: string;
    /** True when the error was already handled (e.g. expired-session toast shown). */
    silent: boolean;

    constructor(message: string, status: number, code?: string, silent = false) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.code = code;
        this.silent = silent;
    }
}

type ApiRequestOptions = {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
};

async function request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    const { data } = await supabase.auth.getSession();
    let token = data.session?.access_token;
    const method = options.method ?? "GET";
    // Public auth endpoints must not inherit a stale saved session token.
    const sendAuth = !path.startsWith("/auth/");
    let sessionExpired = false;

    for (let attempt = 0; ; attempt++) {
        const headers: Record<string, string> = {};
        if (token && sendAuth) headers.Authorization = `Bearer ${token}`;
        if (options.body !== undefined) headers["Content-Type"] = "application/json";

        let response: Response;
        try {
            response = await fetch(`${API_BASE}${path}`, {
                method,
                headers,
                body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
            });
        } catch {
            throw new ApiError("Could not reach the server. Check that the API is running and try again.", 0, "NETWORK_ERROR");
        }

        let payload: unknown = null;
        const text = await response.text();
        if (text) {
            try {
                payload = JSON.parse(text);
            } catch {
                payload = null;
            }
        }

        if (!response.ok) {
            const message =
                payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
                    ? payload.error
                    : "Something went wrong. Please try again.";
            const code =
                payload && typeof payload === "object" && "code" in payload && typeof payload.code === "string"
                    ? payload.code
                    : undefined;

            // A saved token the backend no longer accepts blocks even public GETs.
            // Toast once, drop the dead session locally, and retry GETs as a guest only.
            if (attempt === 0 && sendAuth && response.status === 401 && code === "UNAUTHENTICATED" && token) {
                sessionExpired = true;
                if (expiredTokenNotified !== token) {
                    expiredTokenNotified = token;
                    sonnerToast.error(message, {
                        style: {
                            backgroundColor: "var(--destructive)",
                            borderColor: "var(--destructive)",
                            color: "var(--destructive-foreground)",
                        },
                    });
                }
                await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
                token = undefined;
                if (method === "GET") continue;
                // The session-expired toast already told the user; avoid duplicate toasts.
                throw new ApiError("", response.status, code, true);
            }

            const silent = sessionExpired && response.status === 401;
            throw new ApiError(silent ? "" : message, response.status, code, silent);
        }

        if (response.status === 204) return undefined as T;
        return payload as T;
    }
}

export function apiGet<T>(path: string): Promise<T> {
    return request<T>(path);
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, { method: "POST", body });
}

export function apiPatch<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, { method: "PATCH", body });
}

export function apiDelete<T = void>(path: string): Promise<T> {
    return request<T>(path, { method: "DELETE" });
}

export function apiErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
    if (error instanceof ApiError && error.silent) return "";
    if (error instanceof Error && error.message) return error.message;
    return fallback;
}

/** Encode a browser File as a data URL for the API's validated upload endpoints. */
export function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
        reader.readAsDataURL(file);
    });
}
