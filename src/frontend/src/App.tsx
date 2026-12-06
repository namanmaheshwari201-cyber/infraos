import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { Toaster } from "sonner";
import AppLayout from "./components/Layout";
import { OrgProvider } from "./context/OrgContext";
import { RiskAlertProvider } from "./context/RiskAlertContext";
import AcousticIntegrityPage from "./pages/AcousticIntegrityPage";
import CorridorFogGlarePage from "./pages/CorridorFogGlarePage";
import DashboardPage from "./pages/DashboardPage";
import DelayPredictionPage from "./pages/DelayPredictionPage";
import ExecutionPage from "./pages/ExecutionPage";
import LandingPage from "./pages/LandingPage";
import LiveSafetyVisionPage from "./pages/LiveSafetyVisionPage";
import MapPage from "./pages/MapPage";
import ProcurementPage from "./pages/ProcurementPage";
import ReportsPage from "./pages/ReportsPage";
import RiskHubPage from "./pages/RiskHubPage";
import SatelliteEncroachmentPage from "./pages/SatelliteEncroachmentPage";
import SettingsPage from "./pages/SettingsPage";

const ROUTE_TITLES: Record<string, string> = {
  "/": "InfraOS — AI Operating System for Infrastructure",
  "/app/dashboard": "Dashboard | InfraOS",
  "/app/procurement": "Procurement Intelligence | InfraOS",
  "/app/execution": "Execution Intelligence | InfraOS",
  "/app/delay-prediction": "Delay Prediction | InfraOS",
  "/app/corridor-fog-glare-vision": "Corridor Fog & Glare Vision | InfraOS",
  "/app/acoustic-integrity-scan": "Acoustic Integrity Scan | InfraOS",
  "/app/map": "National Map | InfraOS",
  "/app/reports": "Reports | InfraOS",
  "/app/settings": "Settings | InfraOS",
  "/app/risk-hub": "Risk Hub | InfraOS",
  "/app/satellite-encroachment-x-ray": "Satellite Encroachment X-Ray | InfraOS",
  "/app/live-safety-vision": "Live Safety Vision | InfraOS",
};

function TitleUpdater() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    document.title =
      ROUTE_TITLES[pathname] ??
      "InfraOS — AI Operating System for Infrastructure";
  }, [pathname]);
  return null;
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1 } },
});

function RootComponent() {
  return (
    <>
      <TitleUpdater />
      <Outlet />
    </>
  );
}

const rootRoute = createRootRoute({
  component: RootComponent,
});

const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: LandingPage,
});

const appRootRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/app",
  component: AppLayout,
});

const appIndexRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/app/dashboard" });
  },
});

const dashboardRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/dashboard",
  component: DashboardPage,
});
const procurementRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/procurement",
  component: ProcurementPage,
});
const executionRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/execution",
  component: ExecutionPage,
});
const delayPredictionRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/delay-prediction",
  component: DelayPredictionPage,
});
const mapRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/map",
  component: MapPage,
});
const reportsRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/reports",
  component: ReportsPage,
});
const settingsRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/settings",
  component: SettingsPage,
});
const riskHubRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/risk-hub",
  component: RiskHubPage,
});
const satelliteEncroachmentRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/satellite-encroachment-x-ray",
  component: SatelliteEncroachmentPage,
});
const liveSafetyVisionRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/live-safety-vision",
  component: LiveSafetyVisionPage,
});
const corridorFogGlareRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/corridor-fog-glare-vision",
  component: CorridorFogGlarePage,
});
const acousticIntegrityRoute = createRoute({
  getParentRoute: () => appRootRoute,
  path: "/acoustic-integrity-scan",
  component: AcousticIntegrityPage,
});

const routeTree = rootRoute.addChildren([
  landingRoute,
  appRootRoute.addChildren([
    appIndexRoute,
    dashboardRoute,
    procurementRoute,
    executionRoute,
    delayPredictionRoute,
    mapRoute,
    reportsRoute,
    settingsRoute,
    riskHubRoute,
    satelliteEncroachmentRoute,
    liveSafetyVisionRoute,
    corridorFogGlareRoute,
    acousticIntegrityRoute,
  ]),
]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <OrgProvider>
        <RiskAlertProvider>
          <RouterProvider router={router} />
        </RiskAlertProvider>
        <Toaster
          position="bottom-right"
          theme="dark"
          toastOptions={{
            style: {
              background: "rgba(13,17,23,0.97)",
              border: "1px solid rgba(0,212,255,0.2)",
              color: "#ffffff",
              fontSize: "0.8rem",
            },
          }}
        />
      </OrgProvider>
    </QueryClientProvider>
  );
}
