import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
    ArrowRight,
    CircleCheck,
    LifeBuoy,
    MessageSquarePlus,
    Ticket as TicketIcon,
    X,
    type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import FeedbackForm, { type FeedbackFormValues } from "@/components/tickets/FeedbackForm";
import PublicResolvedTickets from "@/components/tickets/PublicResolvedTickets";
import RecentTickets from "@/components/tickets/RecentTickets";
import TicketForm, { type TicketFormValues } from "@/components/tickets/TicketForm";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/auth";
import { loadOwnPremises, readPremises } from "@/lib/business/business";
import { submitFeedback } from "@/lib/tickets/feedback";
import {
    applyTicketChange,
    getResolvedTickets,
    getTicketsForUser,
    loadResolvedTickets,
    loadTickets,
    submitTicket,
} from "@/lib/tickets/tickets";
import { cn } from "@/lib/utils";
import { PATHS } from "@/routes";
import type { Ticket } from "@/types/ticket";

/** Which panel sits below the action cards: a form, or (by default) the recent tickets. */
type Panel = "tickets" | "ticket-form" | "feedback-form";

/** The two things people come here to do, as solid brand-colour cards: blue for tickets, gold for feedback. */
const actions: {
    panel: Exclude<Panel, "tickets">;
    title: string;
    hint: string;
    icon: LucideIcon;
    card: string;
    active: string;
    tile: string;
    hintTone: string;
    arrow: string;
}[] = [
    {
        panel: "ticket-form",
        title: "Send a ticket",
        hint: "Report a construction issue — noise, dust, access and more.",
        icon: LifeBuoy,
        card: "border-brand-blue bg-brand-blue text-brand-blue-foreground",
        active: "ring-2 ring-brand-blue ring-offset-2 ring-offset-background",
        tile: "bg-brand-blue-foreground/15 text-brand-blue-foreground",
        hintTone: "text-brand-blue-foreground/80",
        arrow: "text-brand-blue-foreground",
    },
    {
        panel: "feedback-form",
        title: "Send feedback",
        hint: "Tell us what is working and what is not.",
        icon: MessageSquarePlus,
        card: "border-brand-gold bg-brand-gold text-brand-gold-foreground",
        active: "ring-2 ring-brand-gold ring-offset-2 ring-offset-background",
        tile: "bg-brand-gold-foreground/10 text-brand-gold-foreground",
        hintTone: "text-brand-gold-foreground/80",
        arrow: "text-brand-gold-foreground",
    },
];

/** How many tickets the recent card shows; the full list lives on My Tickets. */
const RECENT_LIMIT = 3;

/**
 * Public "Tickets & feedback" hub: send a ticket or feedback, and see what has been resolved.
 * Tracking lives on My Tickets; this page only shows the latest few and links there.
 */
export default function PublicTicketsPage() {
    const { user } = useAuth();

    const [myTickets, setMyTickets] = useState<Ticket[]>(() => getTicketsForUser(user?.email));
    const [resolved, setResolved] = useState<Ticket[]>(() => getResolvedTickets());
    const [premises, setPremises] = useState(() =>
        user && user.role === "business_premise" ? (user.businesses ?? readPremises(user.id)) : [],
    );
    const [panel, setPanel] = useState<Panel>("tickets");
    // The ticket just sent, so its ID and next step stay on screen after the form closes.
    const [submitted, setSubmitted] = useState<Ticket>();

    useEffect(() => {
        let active = true;
        void loadResolvedTickets()
            .then((rows) => {
                if (active) setResolved(rows);
            })
            .catch(() => {});
        if (user?.id) {
            void loadTickets()
                .then(() => {
                    if (active) setMyTickets(getTicketsForUser(user.email));
                })
                .catch(() => {});
            if (user.role === "business_premise") {
                void loadOwnPremises()
                    .then((rows) => {
                        if (active) setPremises(rows);
                    })
                    .catch(() => {});
            }
        }
        return () => {
            active = false;
        };
    }, [user?.id, user?.email, user?.role]);

    const recent = (user?.id ? myTickets : []).slice(0, RECENT_LIMIT);
    const activePremises = user?.role === "business_premise" ? premises : [];

    async function openTicket(values: TicketFormValues) {
        try {
            const ticket = await submitTicket({
                email: values.anonymous ? undefined : user?.email,
                category: values.category,
                description: values.description,
                location: values.location.address,
                latitude: values.location.latitude,
                longitude: values.location.longitude,
                premise: values.premise,
                hasPhoto: values.hasPhoto,
                photos: values.photos,
            });
            // Anonymous tickets carry no email, so they never show up in the account's list.
            if (ticket.submittedByEmail) setMyTickets((current) => [ticket, ...current]);
            setSubmitted(ticket);
            setPanel("tickets");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not submit ticket.");
        }
    }

    async function openFeedback(values: FeedbackFormValues) {
        try {
            const feedback = await submitFeedback({
                email: values.anonymous ? undefined : user?.email,
                category: values.category,
                message: values.message,
            });
            setPanel("tickets");
            toast.success(`Thanks — feedback ${feedback.id} received.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not submit feedback.");
        }
    }

    return (
        <div className="flex-1 bg-background">
            <section className="border-b bg-muted/50">
                <div className="mx-auto max-w-6xl px-4 pt-8 pb-6">
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <span className="size-2 rounded-full bg-hazard" aria-hidden />
                        Community
                    </p>
                    <h1 className="mt-2 text-3xl font-bold tracking-tight text-primary">
                        Tickets &amp; Feedback
                    </h1>
                    <p className="mt-1 max-w-l text-muted-foreground">
                        Questions, issue reports or feedback: we're here to listen and help keep
                        Penang's LRT works running smoothly.
                    </p>
                </div>
            </section>

            <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
                <div className="grid gap-4 sm:grid-cols-2">
                    {actions.map((action) => (
                        <button
                            key={action.panel}
                            type="button"
                            aria-pressed={panel === action.panel}
                            onClick={() =>
                                setPanel(panel === action.panel ? "tickets" : action.panel)
                            }
                            className={cn(
                                "group flex items-start gap-3 rounded-xl border p-5 text-left shadow-sm transition duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.02] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none motion-reduce:transition-none",
                                action.card,
                                panel === action.panel && action.active,
                            )}
                        >
                            <span className={cn("rounded-lg p-2", action.tile)}>
                                <action.icon className="size-5" aria-hidden />
                            </span>
                            <span className="flex-1">
                                <span className="block font-semibold">{action.title}</span>
                                <span className={cn("mt-0.5 block text-sm", action.hintTone)}>
                                    {action.hint}
                                </span>
                            </span>
                            <ArrowRight
                                className={cn(
                                    "size-5 shrink-0 self-center opacity-0 -translate-x-1 transition duration-200 group-hover:translate-x-0 group-hover:opacity-100 motion-reduce:transition-none",
                                    action.arrow,
                                )}
                                aria-hidden
                            />
                        </button>
                    ))}
                </div>

                {/* Recent tickets span the full width under the action cards; forms and the guest note stay narrow. */}
                <div className="space-y-4">
                    {panel === "tickets" && submitted && (
                        <div
                            role="status"
                            className={cn(
                                "flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4",
                                !user && "mx-auto max-w-3xl",
                            )}
                        >
                            <CircleCheck
                                className="mt-0.5 size-5 shrink-0 text-primary"
                                aria-hidden
                            />
                            <div className="min-w-0 flex-1">
                                <p className="font-semibold">Ticket {submitted.id} sent</p>
                                <p className="mt-0.5 text-sm text-muted-foreground">
                                    {submitted.submittedByEmail
                                        ? "The team will review it and reply. You can follow its progress in My Tickets."
                                        : user
                                          ? "You sent it anonymously, so it isn't linked to your account. Keep this ID if you contact the team about it."
                                          : "You sent it without an account. Keep this ID if you contact the team about it."}
                                </p>
                                {submitted.submittedByEmail && (
                                    <Button className="mt-3" size="sm" asChild>
                                        <Link to={PATHS.profileTickets}>
                                            Track it in My Tickets
                                        </Link>
                                    </Button>
                                )}
                            </div>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="size-8 shrink-0"
                                aria-label="Dismiss"
                                onClick={() => setSubmitted(undefined)}
                            >
                                <X className="size-4" />
                            </Button>
                        </div>
                    )}

                    {panel === "tickets" && user ? (
                        <RecentTickets
                            tickets={recent}
                            onChange={(id, ticket) =>
                                setMyTickets((current) => applyTicketChange(current, id, ticket))
                            }
                        />
                    ) : (
                        <div className="mx-auto max-w-3xl rounded-xl border bg-card p-5 shadow-sm">
                            {panel === "ticket-form" ? (
                                <>
                                    <h2 className="text-lg font-semibold">Send a ticket</h2>
                                    <div className="mt-4">
                                        <TicketForm
                                            premises={activePremises}
                                            showAnonymous={!!user}
                                            onSubmit={openTicket}
                                            onCancel={() => setPanel("tickets")}
                                        />
                                    </div>
                                </>
                            ) : panel === "feedback-form" ? (
                                <>
                                    <h2 className="text-lg font-semibold">Send feedback</h2>
                                    <div className="mt-4">
                                        <FeedbackForm
                                            showAnonymous={!!user}
                                            onSubmit={openFeedback}
                                            onCancel={() => setPanel("tickets")}
                                        />
                                    </div>
                                </>
                            ) : (
                                <div className="py-6 text-center">
                                    <TicketIcon
                                        className="mx-auto size-8 text-muted-foreground"
                                        aria-hidden
                                    />
                                    <p className="mt-2 text-sm font-medium">Track your tickets</p>
                                    <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                                        Sign in to follow the progress of every ticket you have
                                        submitted. You can still send a ticket without an account.
                                    </p>
                                    <Button className="mt-4" size="sm" asChild>
                                        <Link to={PATHS.login} state={{ from: PATHS.ticket }}>
                                            Sign in
                                        </Link>
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Fixed issues sit under the actions, so people act first and see the results below. */}
                <div className="pt-6">
                    <PublicResolvedTickets tickets={resolved} />
                </div>
            </div>
        </div>
    );
}
