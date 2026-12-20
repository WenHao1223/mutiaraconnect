import cors from "cors";
import express from "express";
import { config } from "./config.js";
import { errorMiddleware, HttpError } from "./lib/http.js";
import { attachAuth } from "./middleware/auth.js";
import { anonSupabase } from "./lib/supabase.js";
import { rateLimit } from "./middleware/rateLimit.js";
import { accountRouter } from "./routes/account.js";
import { adminRouter } from "./routes/admin.js";
import { announcementsRouter } from "./routes/announcements.js";
import { authRouter } from "./routes/auth.js";
import { businessRouter } from "./routes/business.js";
import { closuresRouter } from "./routes/closures.js";
import { lrtRouter } from "./routes/lrt.js";
import { schedulesRouter } from "./routes/schedules.js";
import { ticketsRouter } from "./routes/tickets.js";

const app = express();
app.disable("x-powered-by");

app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) {
        res.setHeader("Cache-Control", "no-store");
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
});

app.use(
    cors({
        origin(origin, callback) {
            if (
                !origin ||
                config.frontendOrigins.includes(origin) ||
                config.frontendOriginPatterns.some((p) => p.test(origin))
            ) {
                callback(null, true);
                return;
            }
            callback(new HttpError(403, "Origin is not allowed.", "CORS_REJECTED"));
        },
        methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Authorization", "Content-Type"],
    }),
);

// Supports up to five base64-encoded documents in one application request.
app.use(express.json({ limit: "40mb" }));

app.get("/health", async (_req, res) => {
    try {
        const { error } = await anonSupabase.rpc("fn_current_role");
        if (error && error.code !== "PGRST116" && !error.message.includes("schema cache")) {
            res.status(503).json({ ok: false, supabase: "unreachable", detail: error.message });
            return;
        }
        res.json({ ok: true, supabase: "ok" });
    } catch (err) {
        res.status(503).json({ ok: false, supabase: "unreachable", detail: String(err) });
    }
});

app.get(["/", "/api"], (_req, res) => {
    res.json({ name: "MutiaraConnect API", status: "ok" });
});

app.use("/api", rateLimit({ windowMs: 60_000, max: 300 }));
app.use("/api", attachAuth);

app.use("/api/lrt", lrtRouter);
app.use("/api/announcements", announcementsRouter);
app.use("/api", closuresRouter);
app.use("/api/schedules", schedulesRouter);
app.use("/api/tickets", ticketsRouter);
app.use("/api/business", businessRouter);
app.use("/api", accountRouter);
app.use("/api", adminRouter);
app.use("/api/auth", authRouter);

app.use((_req, res) => {
    res.status(404).json({ error: "API route not found.", code: "NOT_FOUND" });
});

app.use(errorMiddleware);

app.listen(config.port, () => {
    console.log(`MutiaraConnect API listening on http://localhost:${config.port}`);
    console.log(`Allowed frontend origins: ${config.frontendOrigins.join(", ")}`);
});
