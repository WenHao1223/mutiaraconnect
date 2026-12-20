import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import FieldError from "@/components/custom/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatIc } from "@/lib/auth/ic";
import { createDemoAuthorizationCode, isMyDigitalIdDemo, parseDemoAuthorizationCode } from "@/lib/auth/mydigitalid";
import { PATHS } from "@/routes";
import AuthLayout from "@/pages/auth/AuthLayout";

/**
 * Local stand-in for the MyDigital ID login page. Enabled only when
 * VITE_MYDIGITALID_DEMO=true. It produces an OAuth-like authorization code and sends
 * the browser to the normal callback route so the demo exercises the same state check,
 * Edge Function account mapping and Supabase session flow.
 */
export default function MyDigitalIdDemoPage() {
    const location = useLocation();
    const params = new URLSearchParams(location.search);
    const redirectUri = params.get("redirect_uri") ?? "";
    const state = params.get("state") ?? "";
    const demoEnabled = isMyDigitalIdDemo();

    const [ic, setIc] = useState("");
    const [name, setName] = useState("");
    const [error, setError] = useState<string>();
    const [busy, setBusy] = useState(false);

    if (!demoEnabled) {
        return (
            <AuthLayout
                title="Demo mode is off"
                subtitle="This page is only available when VITE_MYDIGITALID_DEMO=true."
                footer={
                    <Link to={PATHS.login} className="font-medium text-primary hover:underline">
                        Back to sign in
                    </Link>
                }
            >
                <p className="text-sm text-muted-foreground">
                    Configure MyDigital ID credentials to use the real SSO login.
                </p>
            </AuthLayout>
        );
    }

    const expectedRedirectUri = `${window.location.origin}${PATHS.mydigitalCallback}`;
    if (!redirectUri || !state || redirectUri !== expectedRedirectUri) {
        return (
            <AuthLayout
                title="Invalid demo sign-in"
                subtitle="Start again from the sign-in page."
                footer={
                    <Link to={PATHS.login} className="font-medium text-primary hover:underline">
                        Back to sign in
                    </Link>
                }
            >
                <FieldError message="Missing OAuth state or redirect URI." />
            </AuthLayout>
        );
    }

    function handleSubmit(e: FormEvent) {
        e.preventDefault();
        setError(undefined);

        const cleanIc = ic.replace(/\D/g, "");
        const cleanName = name.trim().replace(/\s+/g, " ");
        if (!/^\d{12}$/.test(cleanIc)) {
            setError("Enter a 12-digit MyKad IC number.");
            return;
        }
        if (cleanName.length < 2) {
            setError("Enter your full name.");
            return;
        }

        const identity = { ic: cleanIc, name: cleanName };
        if (!parseDemoAuthorizationCode(createDemoAuthorizationCode(identity))) {
            setError("Could not create a demo authorization code.");
            return;
        }

        setBusy(true);
        const callbackUrl = new URL(redirectUri);
        callbackUrl.searchParams.set("code", createDemoAuthorizationCode(identity));
        callbackUrl.searchParams.set("state", state);
        window.location.assign(callbackUrl.toString());
    }

    return (
        <AuthLayout
            title="MyDigital ID (Demo)"
            subtitle="Simulated identity provider — no MyDigital ID credentials required."
            footer={
                <Link to={PATHS.login} className="font-medium text-primary hover:underline">
                    Cancel and return to sign in
                </Link>
            }
        >
            <div className="mb-4 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200">
                Learning/demo mode only. This page is not affiliated with MyDigital ID and never contacts
                MyDigital ID systems. Use a seeded demo IC (for example 900101-07-0001) to sign in as the
                demo resident, or any other valid 12-digit IC to create a demo account.
            </div>

            <form noValidate onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <Label htmlFor="demo-name">Full name</Label>
                    <Input
                        id="demo-name"
                        autoComplete="name"
                        autoFocus
                        placeholder="Ahmad bin Ali"
                        className="mt-1.5"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                </div>

                <div>
                    <Label htmlFor="demo-ic">MyKad IC number</Label>
                    <Input
                        id="demo-ic"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="900101-07-0001"
                        className="mt-1.5"
                        value={ic}
                        onChange={(e) => setIc(formatIc(e.target.value))}
                    />
                    <p className="mt-1.5 text-xs text-muted-foreground">
                        The demo callback reads this IC and name like MyDigital ID&apos;s userinfo response.
                    </p>
                </div>

                <FieldError message={error} />

                <Button type="submit" className="h-10 w-full" disabled={busy}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                    {busy ? "Continuing…" : "Continue with MyDigital ID (Demo)"}
                </Button>
            </form>
        </AuthLayout>
    );
}
