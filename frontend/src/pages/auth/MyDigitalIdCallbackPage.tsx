import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import FieldError from "@/components/custom/FieldError";
import { AuthError, useAuth } from "@/lib/auth/auth";
import { PATHS } from "@/routes";
import AuthLayout from "@/pages/auth/AuthLayout";

/**
 * Landing page for the MyDigital ID SSO redirect. Validates the OAuth state, asks the
 * `mydigitalid-auth` Edge Function to verify the code, then opens the Supabase session.
 */
export default function MyDigitalIdCallbackPage() {
    const { completeMyDigitalIdSignIn } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [error, setError] = useState<string>();
    const startedRef = useRef(false);

    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;

        void (async () => {
            const params = new URLSearchParams(location.search);
            const oauthError = params.get("error");
            const errorDescription = params.get("error_description");
            try {
                if (oauthError) {
                    throw new AuthError(errorDescription || `MyDigitalID sign-in failed (${oauthError}).`);
                }
                const code = params.get("code");
                const state = params.get("state");
                if (!code || !state) {
                    throw new AuthError("MyDigitalID did not return a sign-in code. Please try again.");
                }
                const returnTo = await completeMyDigitalIdSignIn(code, state);
                navigate(returnTo || PATHS.home, { replace: true });
            } catch (err) {
                setError(err instanceof AuthError ? err.message : "MyDigitalID sign-in failed. Please try again.");
            }
        })();
    }, [completeMyDigitalIdSignIn, location.search, navigate]);

    return (
        <AuthLayout
            title="Signing in"
            subtitle="Verifying your identity with MyDigitalID."
            footer={
                <Link to={PATHS.login} replace className="font-medium text-primary hover:underline">
                    Back to sign in
                </Link>
            }
        >
            {error ? (
                <div className="space-y-4">
                    <FieldError message={error} />
                    <Link to={PATHS.login} replace className="text-sm font-medium text-primary hover:underline">
                        Try again
                    </Link>
                </div>
            ) : (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Completing MyDigitalID sign-in…
                </div>
            )}
        </AuthLayout>
    );
}
