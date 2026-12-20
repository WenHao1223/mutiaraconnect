import { apiGet, apiPost } from "@/lib/api";
import type { Feedback, FeedbackCategory } from "@/types/feedback";

export const feedbackLabels: Record<FeedbackCategory, string> = {
    compliment: "Compliment",
    complaint: "Complaint",
    suggestion: "Suggestion",
};

let feedbackCache: Feedback[] = [];

/** Load all feedback entries (admins only under RLS). */
export async function loadFeedback(): Promise<Feedback[]> {
    feedbackCache = await apiGet<Feedback[]>("/feedback");
    return feedbackCache;
}

export function readFeedback(): Feedback[] {
    return feedbackCache;
}

export interface NewFeedbackInput {
    category: FeedbackCategory;
    message: string;
}

/** Submit general feedback through the public API (works for guests and signed-in users). */
export async function submitFeedback(input: NewFeedbackInput): Promise<Feedback> {
    return apiPost<Feedback>("/feedback", {
        category: input.category,
        message: input.message.trim(),
    });
}
