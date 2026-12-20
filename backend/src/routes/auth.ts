import { Router } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { invokeEdgeFunction } from "../lib/functions.js";
import { parseBody } from "../lib/http.js";

export const authRouter = Router();

const exchangeSchema = z.object({
    code: z.string().min(1).max(4096),
    demo: z.boolean().optional(),
});

/** Server-side proxy for the MyDigital ID authorization-code exchange Edge Function. */
authRouter.post("/mydigitalid/exchange", async (req, res) => {
    const body = parseBody(exchangeSchema, req.body);
    const data = await invokeEdgeFunction<{ token_hash?: string; error?: string }>(
        "mydigitalid-auth",
        { code: body.code, demo: Boolean(body.demo) },
        config.supabaseAnonKey,
        "MyDigitalID sign-in failed. Please try again.",
    );
    res.json(data);
});
