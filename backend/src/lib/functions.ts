import { config } from "../config.js";
import { HttpError } from "./http.js";

/**
 * Invoke a Supabase Edge Function from the API wrapper. The browser never sees the
 * Edge Function URL or sends a request to it directly.
 */
export async function invokeEdgeFunction<T>(
    name: string,
    body: unknown,
    bearerToken: string,
    fallback: string,
): Promise<T> {
    let response: Response;
    try {
        response = await fetch(`${config.supabaseUrl}/functions/v1/${name}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                apikey: config.supabaseAnonKey,
                Authorization: `Bearer ${bearerToken}`,
            },
            body: JSON.stringify(body),
        });
    } catch (error) {
        console.error("[edge-function-network]", name, error);
        throw new HttpError(502, fallback, "UPSTREAM_ERROR");
    }

    let payload: unknown = null;
    try {
        payload = await response.json();
    } catch {
        payload = null;
    }

    if (!response.ok) {
        const message =
            payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
                ? payload.error
                : fallback;
        throw new HttpError(response.status >= 400 && response.status < 500 ? response.status : 502, message, "UPSTREAM_ERROR");
    }
    return payload as T;
}
