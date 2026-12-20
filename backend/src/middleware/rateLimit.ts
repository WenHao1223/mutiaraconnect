import type { NextFunction, Request, Response } from "express";

interface Bucket {
    count: number;
    resetAt: number;
}

/** Small in-memory per-IP limiter. Suitable for a single API instance / learning deployment. */
export function rateLimit(options: { windowMs: number; max: number }) {
    const buckets = new Map<string, Bucket>();
    let lastCleanup = Date.now();

    return (req: Request, res: Response, next: NextFunction): void => {
        const now = Date.now();
        if (now - lastCleanup > options.windowMs) {
            for (const [key, bucket] of buckets) {
                if (bucket.resetAt <= now) buckets.delete(key);
            }
            lastCleanup = now;
        }

        const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
        const current = buckets.get(key);
        if (!current || current.resetAt <= now) {
            buckets.set(key, { count: 1, resetAt: now + options.windowMs });
            next();
            return;
        }
        if (current.count >= options.max) {
            const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
            res.setHeader("Retry-After", String(retryAfter));
            res.status(429).json({ error: "Too many requests. Please try again shortly.", code: "RATE_LIMITED" });
            return;
        }
        current.count += 1;
        next();
    };
}
