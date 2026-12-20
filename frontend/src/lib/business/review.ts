import { loadApplications, readApplications } from "@/lib/business/business";
import { apiErrorMessage, apiPost } from "@/lib/api";
import type { BusinessApplication } from "@/types/business";

/**
 * Admin application review through POST /business/applications/:id/review.
 * One DB transaction updates role/premises/status and writes audit + notifications.
 */
export class ReviewError extends Error {}

export async function approveApplication(
    application: BusinessApplication,
    actor?: string,
): Promise<BusinessApplication> {
    void actor;
    try {
        await apiPost<void>(`/business/applications/${encodeURIComponent(application.id)}/review`, {
            approve: true,
            reason: null,
        });
    } catch (error) {
        throw new ReviewError(apiErrorMessage(error, "Could not approve application."));
    }
    await loadApplications();
    return (
        readApplications().find((item) => item.id === application.id) ?? {
            ...application,
            status: "approved",
            reviewedAt: new Date().toISOString(),
        }
    );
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
    try {
        await apiPost<void>(`/business/applications/${encodeURIComponent(application.id)}/review`, {
            approve: false,
            reason: clean,
        });
    } catch (error) {
        throw new ReviewError(apiErrorMessage(error, "Could not reject application."));
    }
    await loadApplications();
    return (
        readApplications().find((item) => item.id === application.id) ?? {
            ...application,
            status: "rejected",
            rejectionReason: clean,
            reviewedAt: new Date().toISOString(),
        }
    );
}
