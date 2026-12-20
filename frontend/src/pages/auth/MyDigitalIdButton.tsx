import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import FieldError from "@/components/custom/FieldError";
import { AuthError, useAuth } from "@/lib/auth/auth";
import { isMyDigitalIdConfigured, isMyDigitalIdDemo } from "@/lib/auth/mydigitalid";

/**
 * Starts the MyDigital ID SSO login. The browser goes to MyDigital ID's Keycloak page
 * and returns to /auth/mydigitalid/callback, where the session is completed.
 */
export default function MyDigitalIdButton({ returnTo }: { returnTo?: string }) {
    const { signInWithMyDigitalId } = useAuth();
    const [error, setError] = useState<string>();
    const [busy, setBusy] = useState(false);
    const configured = isMyDigitalIdConfigured();
    const demo = isMyDigitalIdDemo();

    function handleClick() {
        setError(undefined);
        setBusy(true);
        try {
            signInWithMyDigitalId(returnTo);
        } catch (err) {
            setError(err instanceof AuthError ? err.message : "MyDigitalID sign-in could not be started. Please try again.");
            setBusy(false);
        }
    }

    return (
        <div>
            <Button type="button" onClick={handleClick} className="h-10 w-full" disabled={!configured || busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                {busy
                    ? "Redirecting to MyDigitalID…"
                    : demo
                      ? "Continue with MyDigital ID (Demo)"
                      : "Continue with MyDigitalID"}
            </Button>
            {!configured && (
                <p className="mt-2 text-center text-xs text-muted-foreground">
                    MyDigitalID sign-in is not configured in this environment.
                </p>
            )}
            {configured && demo && (
                <p className="mt-2 text-center text-xs text-muted-foreground">
                    Demo mode: simulated MyDigital ID login (no credentials required).
                </p>
            )}
            <FieldError message={error} />
        </div>
    );
}
