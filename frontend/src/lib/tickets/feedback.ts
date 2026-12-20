import { mapFeedback, type DbFeedbackRow } from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import type { Feedback, FeedbackCategory } from "@/types/feedback";

export const feedbackLabels: Record<FeedbackCategory, string> = {
    compliment: "Compliment",
    complaint: "Complaint",
    suggestion: "Suggestion",
};

let feedbackCache: Feedback[] = [];

/** Load all feedback entries (admins only under RLS). */
export async function loadFeedback(): Promise<Feedback[]> {
    const { data, error } = await supabase
        .from("feedback")
        .select("feedback_id, category, message, submitted_by, submitted_at")
        .order("submitted_at", { ascending: false });
    assertNoError(error, "Could not load feedback.");
    feedbackCache = ((data ?? []) as DbFeedbackRow[]).map(mapFeedback);
    return feedbackCache;
}

export function readFeedback(): Feedback[] {
    return feedbackCache;
}

export interface NewFeedbackInput {
    email?: string;
    category: FeedbackCategory;
    message: string;
}

/** Submit general feedback via FN_SUBMIT_FEEDBACK (works for guests and signed-in users). */
export async function submitFeedback(input: NewFeedbackInput): Promise<Feedback> {
    const { data: id, error } = await supabase.rpc("fn_submit_feedback", {
        p_category: input.category,
        p_message: input.message.trim(),
    });
    assertNoError(error, "Could not submit feedback.");
    return {
        id: id as string,
        category: input.category,
        message: input.message.trim(),
        submittedByEmail: input.email,
        submittedAt: new Date().toISOString(),
    };
}
