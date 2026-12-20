import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { findApplication, loadApplications, loadOwnPremises, premisesFor } from "@/lib/business/business";
import { PATHS } from "@/routes";
import type { AppUser } from "@/types/user";

const statusLabels = {
    pending: "pending review",
    approved: "approved",
    rejected: "not approved",
} as const;

export default function BusinessAccountCard({ user }: { user: AppUser }) {
    const key = user.id ?? user.email ?? user.name;
    const [application, setApplication] = useState(() => findApplication(key));
    const [businesses, setBusinesses] = useState(() =>
        user.role === "business_premise" ? premisesFor(key, user.businesses) : [],
    );

    useEffect(() => {
        if (user.role === "admin" || user.role === "super_admin" || !user.id) return;
        let active = true;
        void Promise.all([
            loadApplications(),
            user.role === "business_premise" ? loadOwnPremises() : Promise.resolve([]),
        ])
            .then(([, ownPremises]) => {
                if (!active) return;
                setApplication(findApplication(user.id ?? user.email));
                if (user.role === "business_premise") setBusinesses(ownPremises);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [user.id, user.email, user.role]);

    // Admins don't apply for a business account.
    if (user.role === "admin" || user.role === "super_admin") return null;

    const description =
        user.role === "business_premise"
            ? "This account is registered as a business premise."
            : application
                ? `Your application is ${statusLabels[application.status]}.`
                : "Own a business in the area? Apply to upgrade this account to a business premise.";

    return (
        <Card className="border-primary/30 bg-primary/5">
            <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                    <Store className="size-4 text-primary" /> Business account
                </CardTitle>
                <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                {businesses.length > 0 && (
                    <div className="text-sm">
                        <p className="font-medium">{businesses[0].name}</p>
                        <p className="text-muted-foreground">{businesses[0].address}</p>
                        {businesses.length > 1 && (
                            <p className="text-muted-foreground">+{businesses.length - 1} more premises</p>
                        )}
                    </div>
                )}
                <Button asChild>
                    <Link to={user.role === "business_premise" ? PATHS.businessDashboard : PATHS.profileBusiness}>
                        {user.role === "business_premise"
                            ? "Go to business dashboard"
                            : application
                                ? "View your application"
                                : "Apply for a business account"}
                        <ArrowRight className="size-4" />
                    </Link>
                </Button>
            </CardContent>
        </Card>
    );
}
