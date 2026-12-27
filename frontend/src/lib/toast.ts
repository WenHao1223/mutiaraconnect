import { toast as sonnerToast, type ExternalToast } from "sonner";

type ToastTitle = Parameters<typeof sonnerToast.error>[0];

const SESSION_EXPIRED_MESSAGE = /session is invalid or has expired/i;

function toastText(message: ToastTitle): string {
    if (typeof message === "string") return message;
    if (message instanceof Error) return message.message;
    return "";
}

/**
 * Wrapper around Sonner that skips already-handled silent errors.
 * Session-expiry toasts are emitted once by the API layer.
 */
export const toast = {
    error(message: ToastTitle, data?: ExternalToast) {
        const text = toastText(message).trim();
        if (!text || SESSION_EXPIRED_MESSAGE.test(text)) return "";
        return sonnerToast.error(message, data);
    },
    success: sonnerToast.success,
    warning: sonnerToast.warning,
    info: sonnerToast.info,
};
