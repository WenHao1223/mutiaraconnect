import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, BadgeCheck, ClipboardCheck, ExternalLink, Minus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import ApplicationDetail from "@/components/business/ApplicationDetail";
import ApplicationStatusBadge from "@/components/business/ApplicationStatusBadge";
import PremiseForm from "@/components/business/PremiseForm";
import LocationPicker from "@/components/custom/LocationPicker";
import MapsLink from "@/components/custom/MapsLink";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/lib/auth/auth";
import {
    findApplication,
    loadApplications,
    loadOwnPremises,
    premiseRequestsFor,
    removePremise,
    submitApplication,
} from "@/lib/business/business";
import type { ExtendedBusinessApplication } from "@/lib/mappers";
import { cn } from "@/lib/utils";
import { PATHS } from "@/routes";
import type { ApplicationStatus } from "@/types/business";
import type { BusinessProfile } from "@/types/user";

/** Coloured left edge, like the access notice cards. */
const statusEdges: Record<ApplicationStatus, string> = {
    pending: "border-l-hazard",
    approved: "border-l-success",
    rejected: "border-l-destructive",
};

const statusDescriptions: Record<ApplicationStatus, string> = {
    pending: "We've received your application. Track its progress here.",
    approved: "Your application has been approved.",
    rejected: "Your application wasn't approved. See the reason below and apply again.",
};

interface BusinessDetailsData {
    name: string;
    registrationNumber: string;
    address: string;
    latitude?: number;
    longitude?: number;
}

const ignoreLocationChange = () => undefined;

/** Read-only summary of a registered business, including the pinned shop location. */
function BusinessDetails({ business, onRemove }: { business: BusinessDetailsData; onRemove?: () => void }) {
    const hasLocation = typeof business.latitude === "number" && typeof business.longitude === "number";

    return (
        <div className="relative space-y-3 text-sm">
            {onRemove && (
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="absolute right-0 top-0 size-7 bg-destructive text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground"
                            aria-label={`Remove ${business.name}`}
                        >
                            <Minus className="size-4" />
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Remove this premise?</AlertDialogTitle>
                            <AlertDialogDescription>
                                "{business.name}" will be removed from your account. This can't be undone.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={onRemove}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                                Remove
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
            <dl className="space-y-1">
                <div>
                    <dt className="text-muted-foreground">Business name</dt>
                    <dd>{business.name}</dd>
                </div>
                <div>
                    <dt className="text-muted-foreground">Registration number</dt>
                    <dd>{business.registrationNumber}</dd>
                </div>
                <div>
                    <dt className="text-muted-foreground">Shop address</dt>
                    <dd>{business.address || "Pinned on the map"}</dd>
                </div>
                {hasLocation && (
                    <div>
                        <dt className="text-muted-foreground">Coordinates</dt>
                        <dd className="font-mono text-xs">
                            {business.latitude?.toFixed(5)}, {business.longitude?.toFixed(5)}
                        </dd>
                    </div>
                )}
            </dl>
            {hasLocation && (
                <div className="space-y-1">
                    <LocationPicker
                        readOnly
                        hideCaption
                        value={{
                            latitude: business.latitude as number,
                            longitude: business.longitude as number,
                            address: business.address,
                        }}
                        onChange={ignoreLocationChange}
                    />
                    <dd className="text-sm text-muted-foreground italic *:**:mt-1 font-light">
                        <MapsLink
                            location={{
                                latitude: business.latitude as number,
                                longitude: business.longitude as number,
                            }}
                        >
                            Open in Google Maps <ExternalLink className="size-3" aria-hidden />
                        </MapsLink>
                    </dd>
                </div>
            )}
        </div>
    );
}

export default function BusinessApplicationPage() {
    const { user, loading: authLoading, refreshUser } = useAuth();
    const applicantKey = user ? user.id ?? user.email ?? user.name : "";
    const [application, setApplication] = useState<ExtendedBusinessApplication | undefined>(() =>
        findApplication(applicantKey),
    );
    const [premises, setPremises] = useState<BusinessProfile[]>(() => user?.businesses ?? []);
    const [premiseRequests, setPremiseRequests] = useState<ExtendedBusinessApplication[]>(() =>
        premiseRequestsFor(applicantKey),
    );
    // A rejected applicant can open the form again to submit a fresh application.
    const [reapplying, setReapplying] = useState(false);

    useEffect(() => {
        if (!user?.id) return;
        let active = true;
        void Promise.all([loadApplications(), loadOwnPremises()])
            .then(([, ownPremises]) => {
                if (!active) return;
                setApplication(findApplication(user.id ?? user.email));
                setPremiseRequests(premiseRequestsFor(user.id ?? user.email));
                setPremises(ownPremises);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [user?.id, user?.email]);

    if (authLoading) {
        return (
            <div className="flex flex-1 items-center justify-center py-16 text-sm text-muted-foreground">
                Loading account…
            </div>
        );
    }

    // Applying needs an account, so guests are sent to sign in and then brought back.
    if (!user) return <Navigate to={PATHS.login} state={{ from: PATHS.profileBusiness }} replace />;

    const isBusiness = user.role === "business_premise";

    const backLink = (
        <Link
            to={isBusiness ? PATHS.businessDashboard : PATHS.profileSettings}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
            <ArrowLeft className="size-4" /> {isBusiness ? "Back to business dashboard" : "Back to profile"}
        </Link>
    );

    const header = (
        <header className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-primary">Business Account</h1>
            <p className="text-sm text-muted-foreground">
                {isBusiness
                    ? "Your registered premises. Nearby notices are on your business dashboard."
                    : "Own a business in the area? Apply to upgrade this account to a business premise."}
            </p>
        </header>
    );

    let content;

    if (isBusiness) {
        content = (
            <div className="space-y-6">
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <BadgeCheck className="size-4" /> Your business premises
                        </CardTitle>
                        <CardDescription>
                            {premises.length === 1
                                ? "1 premise registered to this account."
                                : `${premises.length} premises registered to this account.`}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        {premises.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                No shop details have been saved for this account yet.
                            </p>
                        ) : (
                            premises.map((premise, index) => (
                                <div key={premise.id}>
                                    {index > 0 && <Separator className="mb-6" />}
                                    <BusinessDetails
                                        business={premise}
                                        onRemove={() => {
                                            void (async () => {
                                                try {
                                                    await removePremise(applicantKey, premise.id);
                                                    setPremises((current) => current.filter((p) => p.id !== premise.id));
                                                    await refreshUser();
                                                    toast.success(`${premise.name} was removed from your account.`);
                                                } catch (err) {
                                                    toast.error(err instanceof Error ? err.message : "Could not remove premise.");
                                                }
                                            })();
                                        }}
                                    />
                                </div>
                            ))
                        )}
                    </CardContent>
                </Card>

                {premiseRequests.some((request) => request.status !== "approved") && (
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-lg">
                                <ClipboardCheck className="size-4" /> Premise requests
                            </CardTitle>
                            <CardDescription>
                                New premises appear above once an admin approves them. Click a request to see it.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <Accordion type="single" collapsible>
                                {premiseRequests
                                    .filter((request) => request.status !== "approved")
                                    .map((request) => (
                                        <AccordionItem key={request.id} value={request.id}>
                                            <AccordionTrigger className="gap-3">
                                                <span className="flex-1">{request.businessName}</span>
                                                <ApplicationStatusBadge status={request.status} />
                                            </AccordionTrigger>
                                            <AccordionContent>
                                                <ApplicationDetail application={request} hideTitle />
                                            </AccordionContent>
                                        </AccordionItem>
                                    ))}
                            </Accordion>
                        </CardContent>
                    </Card>
                )}

                <PremiseForm
                    title="Add a premise"
                    description="Register another shop. An admin checks it before it's added to your account."
                    submitLabel="Send for approval"
                    withApplicationDetails
                    onSubmit={async ({ businessName, registrationNumber, location, businessType, contactPhone, files }) => {
                        try {
                            const request = await submitApplication({
                                kind: "premise",
                                businessName,
                                registrationNumber,
                                businessType: businessType ?? "other",
                                contactPhone: contactPhone ?? "",
                                files: files ?? [],
                                premiseAddress: location.address,
                                latitude: location.latitude,
                                longitude: location.longitude,
                            });
                            setPremiseRequests((current) => [request, ...current]);
                            toast.success(`${request.businessName} was sent to an admin for approval.`);
                        } catch (err) {
                            toast.error(err instanceof Error ? err.message : "Could not submit premise request.");
                        }
                    }}
                />
            </div>
        );
    } else if (application && !reapplying) {
        content = (
            <Card className={cn("border-l-4", statusEdges[application.status])}>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <ClipboardCheck className="size-4" /> Application status
                    </CardTitle>
                    <CardDescription>{statusDescriptions[application.status]}</CardDescription>
                </CardHeader>
                <CardContent>
                    <ApplicationDetail application={application} />
                </CardContent>
                {application.status === "rejected" && (
                    <CardFooter>
                        <Button variant="outline" onClick={() => setReapplying(true)}>
                            <RotateCcw className="size-4" /> Apply again
                        </Button>
                    </CardFooter>
                )}
            </Card>
        );
    } else {
        content = (
            <PremiseForm
                title="Apply for a business account"
                description="Tell us about the business you'd like to register."
                submitLabel="Submit application"
                withApplicationDetails
                onSubmit={async ({ businessName, registrationNumber, location, businessType, contactPhone, files }) => {
                    try {
                        const applied = await submitApplication({
                            kind: "account",
                            businessName,
                            registrationNumber,
                            businessType: businessType ?? "other",
                            contactPhone: contactPhone ?? "",
                            files: files ?? [],
                            premiseAddress: location.address,
                            latitude: location.latitude,
                            longitude: location.longitude,
                        });
                        setApplication(applied);
                        setReapplying(false);
                        toast.success("Your business account application has been submitted.");
                    } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not submit application.");
                    }
                }}
            />
        );
    }

    return (
        <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
            {backLink}
            {header}
            {content}
        </div>
    );
}
