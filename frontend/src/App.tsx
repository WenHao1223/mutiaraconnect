import { useEffect } from "react";
import { useLocation, useRoutes } from "react-router-dom";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { refreshConstructionData } from "@/hooks/use-construction-data";
import { loadAnnouncements } from "@/lib/admin/announcements";
import { loadAllPremises } from "@/lib/admin/users";
import { useAuth } from "@/lib/auth/auth";
import { loadLrtData } from "@/lib/lrt/stations";
import { clearNotificationsCache, loadNotifications } from "@/lib/notifications";
import { appRoutes, PATHS } from "@/routes";

function App() {
    const { user, signOut } = useAuth();
    const page = useRoutes(appRoutes);
    // The Road & Access map fills the screen like an app, so it has no footer.
    const fullScreen = useLocation().pathname === PATHS.roadAccess;

    // Preload shared public reference data once on startup.
    useEffect(() => {
        void loadLrtData();
        void refreshConstructionData();
        void loadAllPremises();
    }, []);

    // Keep user-scoped read marks and notifications synchronized with session changes.
    useEffect(() => {
        void loadAnnouncements();
        if (user?.id) {
            void loadNotifications();
        } else {
            clearNotificationsCache();
        }
    }, [user?.id]);

    return (
        <div className="flex min-h-svh flex-col">
            <Navbar user={user} onSignOut={signOut} />
            <main className="flex flex-1 flex-col bg-background">{page}</main>
            {!fullScreen && <Footer user={user} />}
        </div>
    );
}

export default App;
