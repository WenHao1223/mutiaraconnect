import { loadApplications, readApplications } from "@/lib/business/business";
import { assertNoError, supabase } from "@/lib/supabase";
import type { BusinessApplication } from "@/types/business";

/**
 * Admin application review backed by FN_REVIEW_APPLICATION.
 * One DB transaction updates role/premises/status and writes audit + notifications.
 */
export class ReviewError extends Error {}

export async function approveApplication(
    application: BusinessApplication,
    actor?: string,
): Promise<BusinessApplication> {
    void actor;
    const { error } = await supabase.rpc("fn_review_application", {
        p_application_id: application.id,
        p_approve: true,
        p_reason: null,
    });
    if (error) {
        throw new ReviewError(error.message || "Could not approve application.");
    }
    await loadApplications();
    return readApplications().find((item) => item.id === application.id) ?? {
        ...application,
        status: "approved",
        reviewedAt: new Date().toISOString(),
    };
}

export async function rejectApplication(
    application: BusinessApplication,
    reason: string,
    actor?: string,
): Promise<BusinessApplication> {
    void actor;
    const clean = reason.trim();
    if (clean.length < 5) {
        throw new ReviewError("Tell the applicant why, in a sentence or two.");
    }
    const { error } = await supabase.rpc("fn_review_application", {
        p_application_id: application.id,
        p_approve: false,
        p_reason: clean,
    });
    assertNoError(error, "Could not reject application.");
    await loadApplications();
    return readApplications().find((item) => item.id === application.id) ?? {
        ...application,
        status: "rejected",
        rejectionReason: clean,
        reviewedAt: new Date().toISOString(),
    };
}
