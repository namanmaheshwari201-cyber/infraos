import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

const STORAGE_KEY = "infraos_risk_hub_incidents";
const MAX_STORED_ALERTS = 100;

export interface LiveSafetyIncident {
  kind?: "live-safety";
  id: string;
  timestamp: string;
  severity: "CRITICAL";
  severityScore: number;
  measuredShiftMm: number;
  snapshot: string | null;
  project: "Delhi-Meerut Expressway Pkg-4";
  automatedAction: "Work Halted • Evacuation Siren Triggered";
  source: "webcam" | "simulation";
  status: "open" | "held" | "resolved";
  unread: boolean;
}

export interface SatelliteEncroachmentIncident {
  kind: "satellite-encroachment";
  id: string;
  timestamp: string;
  severity: "CRITICAL";
  severityScore: number;
  corridor: string;
  encroachedAreaSqm: number;
  drainageFlowBlockedPct: number;
  floodRisk: "CRITICAL";
  estimatedFine: string;
  automatedAction: string;
  status: "open" | "held" | "resolved";
  unread: boolean;
}

export interface FogGlareIncident {
  kind: "fog-glare";
  id: string;
  timestamp: string;
  severity: "CRITICAL";
  severityScore: number;
  corridor: string;
  gantry: string;
  visibilityMeters: number;
  vmsWarning: string;
  crewStatus: string;
  source: "webcam" | "simulation" | "manual";
  automatedAction: string;
  status: "open" | "held" | "resolved";
  unread: boolean;
}

export interface AcousticIntegrityIncident {
  kind: "acoustic-integrity";
  id: string;
  timestamp: string;
  severity: "CRITICAL" | "INFO";
  severityScore: number;
  densityPct: number;
  centroidHz: number;
  peakHz: number;
  decayMs: number;
  qScore: number;
  highLowRatio: number;
  lowBandPct: number;
  midBandPct: number;
  highBandPct: number;
  velocityMps: number;
  concreteGrade: string;
  classification: "solid" | "hollow" | "inconclusive";
  project: string;
  milestonePayout: string;
  source: "microphone" | "simulation";
  automatedAction: string;
  status: "open" | "held" | "resolved";
  unread: boolean;
}

export interface ScheduleMitigationIncident {
  kind: "schedule-mitigation";
  id: string;
  timestamp: string;
  severity: "INFO";
  severityScore: number;
  project: string;
  selectedMitigations: string[];
  originalDelayDays: number;
  netDelayDays: number;
  daysSaved: number;
  originalCostOverrunCr: number;
  revisedCostImpactCr: number;
  costSavedCr: number;
  revisedCompletionDate: string;
  automatedAction: string;
  status: "open" | "held" | "resolved";
  unread: boolean;
}

export type RiskIncident =
  | LiveSafetyIncident
  | SatelliteEncroachmentIncident
  | FogGlareIncident
  | AcousticIntegrityIncident
  | ScheduleMitigationIncident;

interface RiskAlertContextValue {
  incidents: RiskIncident[];
  addIncident: (
    incident: Omit<LiveSafetyIncident, "status" | "unread">,
  ) => boolean;
  addSatelliteIncident: (
    incident: Omit<SatelliteEncroachmentIncident, "status" | "unread" | "kind">,
  ) => boolean;
  addFogGlareIncident: (
    incident: Omit<FogGlareIncident, "status" | "unread" | "kind">,
  ) => boolean;
  addAcousticIncident: (
    incident: Omit<AcousticIntegrityIncident, "status" | "unread" | "kind">,
  ) => boolean;
  addScheduleMitigationIncident: (
    incident: Omit<ScheduleMitigationIncident, "status" | "unread" | "kind">,
  ) => boolean;
  clearIncidents: () => boolean;
  markIncidentsRead: () => void;
  updateIncidentStatus: (id: string, status: RiskIncident["status"]) => void;
}

const RiskAlertContext = createContext<RiskAlertContextValue | null>(null);

function isLiveSafetyIncident(value: unknown): value is LiveSafetyIncident {
  if (typeof value !== "object" || value === null) return false;
  const incident = value as Record<string, unknown>;
  return (
    typeof incident.id === "string" &&
    (incident.kind === undefined || incident.kind === "live-safety") &&
    typeof incident.timestamp === "string" &&
    incident.severity === "CRITICAL" &&
    typeof incident.severityScore === "number" &&
    typeof incident.measuredShiftMm === "number" &&
    (typeof incident.snapshot === "string" || incident.snapshot === null) &&
    incident.project === "Delhi-Meerut Expressway Pkg-4" &&
    incident.automatedAction === "Work Halted • Evacuation Siren Triggered" &&
    (incident.source === "webcam" || incident.source === "simulation") &&
    (incident.status === "open" ||
      incident.status === "held" ||
      incident.status === "resolved") &&
    typeof incident.unread === "boolean"
  );
}

function isSatelliteEncroachmentIncident(
  value: unknown,
): value is SatelliteEncroachmentIncident {
  if (typeof value !== "object" || value === null) return false;
  const incident = value as Record<string, unknown>;
  return (
    incident.kind === "satellite-encroachment" &&
    typeof incident.id === "string" &&
    typeof incident.timestamp === "string" &&
    incident.severity === "CRITICAL" &&
    typeof incident.severityScore === "number" &&
    typeof incident.corridor === "string" &&
    typeof incident.encroachedAreaSqm === "number" &&
    typeof incident.drainageFlowBlockedPct === "number" &&
    incident.floodRisk === "CRITICAL" &&
    typeof incident.estimatedFine === "string" &&
    typeof incident.automatedAction === "string" &&
    (incident.status === "open" ||
      incident.status === "held" ||
      incident.status === "resolved") &&
    typeof incident.unread === "boolean"
  );
}

function isRiskIncident(value: unknown): value is RiskIncident {
  if (typeof value !== "object" || value === null) return false;
  const incident = value as Record<string, unknown>;
  if (incident.kind === "satellite-encroachment") {
    return isSatelliteEncroachmentIncident(value);
  }
  if (incident.kind === "fog-glare") {
    return (
      typeof incident.id === "string" &&
      typeof incident.timestamp === "string" &&
      incident.severity === "CRITICAL" &&
      typeof incident.severityScore === "number" &&
      typeof incident.corridor === "string" &&
      typeof incident.gantry === "string" &&
      typeof incident.visibilityMeters === "number" &&
      typeof incident.vmsWarning === "string" &&
      typeof incident.crewStatus === "string" &&
      (incident.source === "webcam" ||
        incident.source === "simulation" ||
        incident.source === "manual") &&
      typeof incident.automatedAction === "string" &&
      (incident.status === "open" ||
        incident.status === "held" ||
        incident.status === "resolved") &&
      typeof incident.unread === "boolean"
    );
  }
  if (incident.kind === "acoustic-integrity") {
    return (
      typeof incident.id === "string" &&
      typeof incident.timestamp === "string" &&
      (incident.severity === "CRITICAL" || incident.severity === "INFO") &&
      typeof incident.severityScore === "number" &&
      typeof incident.densityPct === "number" &&
      typeof incident.centroidHz === "number" &&
      typeof incident.peakHz === "number" &&
      typeof incident.decayMs === "number" &&
      typeof incident.qScore === "number" &&
      typeof incident.highLowRatio === "number" &&
      typeof incident.lowBandPct === "number" &&
      typeof incident.midBandPct === "number" &&
      typeof incident.highBandPct === "number" &&
      typeof incident.velocityMps === "number" &&
      typeof incident.concreteGrade === "string" &&
      (incident.classification === "solid" ||
        incident.classification === "hollow" ||
        incident.classification === "inconclusive") &&
      typeof incident.project === "string" &&
      typeof incident.milestonePayout === "string" &&
      (incident.source === "microphone" || incident.source === "simulation") &&
      typeof incident.automatedAction === "string" &&
      (incident.status === "open" ||
        incident.status === "held" ||
        incident.status === "resolved") &&
      typeof incident.unread === "boolean"
    );
  }
  if (incident.kind === "schedule-mitigation") {
    return (
      typeof incident.id === "string" &&
      typeof incident.timestamp === "string" &&
      incident.severity === "INFO" &&
      typeof incident.severityScore === "number" &&
      typeof incident.project === "string" &&
      Array.isArray(incident.selectedMitigations) &&
      incident.selectedMitigations.every(
        (mitigation) => typeof mitigation === "string",
      ) &&
      typeof incident.originalDelayDays === "number" &&
      typeof incident.netDelayDays === "number" &&
      typeof incident.daysSaved === "number" &&
      typeof incident.originalCostOverrunCr === "number" &&
      typeof incident.revisedCostImpactCr === "number" &&
      typeof incident.costSavedCr === "number" &&
      typeof incident.revisedCompletionDate === "string" &&
      typeof incident.automatedAction === "string" &&
      (incident.status === "open" ||
        incident.status === "held" ||
        incident.status === "resolved") &&
      typeof incident.unread === "boolean"
    );
  }
  return isLiveSafetyIncident(value);
}

function readStoredIncidents(): RiskIncident[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed) || !parsed.every(isRiskIncident)) {
      throw new Error("Stored Risk Hub incidents have an invalid format.");
    }
    return parsed.slice(0, MAX_STORED_ALERTS);
  } catch (error) {
    console.error("Could not load persisted Risk Hub incidents.", error);
    toast.error("Saved Risk Hub alerts could not be loaded.");
    return [];
  }
}

export function RiskAlertProvider({ children }: { children: ReactNode }) {
  const [incidents, setIncidents] = useState(readStoredIncidents);
  const incidentsRef = useRef(incidents);
  incidentsRef.current = incidents;

  const commitIncidents = useCallback((next: RiskIncident[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      console.error("Could not persist Risk Hub incident.", error);
      toast.error("Risk Hub alert could not be saved to shared storage.");
      return false;
    }
    incidentsRef.current = next;
    setIncidents(next);
    return true;
  }, []);

  const addIncident = useCallback(
    (incident: Omit<LiveSafetyIncident, "status" | "unread">) => {
      const created: LiveSafetyIncident = {
        ...incident,
        status: "open",
        unread: true,
      };
      const next = [created, ...incidentsRef.current].slice(
        0,
        MAX_STORED_ALERTS,
      );
      return commitIncidents(next);
    },
    [commitIncidents],
  );

  const addSatelliteIncident = useCallback(
    (
      incident: Omit<
        SatelliteEncroachmentIncident,
        "status" | "unread" | "kind"
      >,
    ) => {
      const created: SatelliteEncroachmentIncident = {
        ...incident,
        kind: "satellite-encroachment",
        status: "open",
        unread: true,
      };
      return commitIncidents(
        [created, ...incidentsRef.current].slice(0, MAX_STORED_ALERTS),
      );
    },
    [commitIncidents],
  );

  const addFogGlareIncident = useCallback(
    (incident: Omit<FogGlareIncident, "status" | "unread" | "kind">) => {
      const created: FogGlareIncident = {
        ...incident,
        kind: "fog-glare",
        status: "open",
        unread: true,
      };
      return commitIncidents(
        [created, ...incidentsRef.current].slice(0, MAX_STORED_ALERTS),
      );
    },
    [commitIncidents],
  );

  const addAcousticIncident = useCallback(
    (
      incident: Omit<AcousticIntegrityIncident, "status" | "unread" | "kind">,
    ) => {
      const created: AcousticIntegrityIncident = {
        ...incident,
        kind: "acoustic-integrity",
        status: "open",
        unread: true,
      };
      return commitIncidents(
        [created, ...incidentsRef.current].slice(0, MAX_STORED_ALERTS),
      );
    },
    [commitIncidents],
  );

  const addScheduleMitigationIncident = useCallback(
    (
      incident: Omit<ScheduleMitigationIncident, "status" | "unread" | "kind">,
    ) => {
      const created: ScheduleMitigationIncident = {
        ...incident,
        kind: "schedule-mitigation",
        status: "open",
        unread: true,
      };
      return commitIncidents(
        [created, ...incidentsRef.current].slice(0, MAX_STORED_ALERTS),
      );
    },
    [commitIncidents],
  );

  const clearIncidents = useCallback(
    () => commitIncidents([]),
    [commitIncidents],
  );

  const markIncidentsRead = useCallback(() => {
    const unread = incidentsRef.current.filter((incident) => incident.unread);
    if (unread.length === 0) return;
    const next: RiskIncident[] = incidentsRef.current.map((incident) => ({
      ...incident,
      unread: false,
    }));
    commitIncidents(next);
  }, [commitIncidents]);

  const updateIncidentStatus = useCallback(
    (id: string, status: RiskIncident["status"]) => {
      commitIncidents(
        incidentsRef.current.map((incident) =>
          incident.id === id ? { ...incident, status } : incident,
        ),
      );
    },
    [commitIncidents],
  );

  useEffect(() => {
    function syncFromStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      if (event.newValue === null) {
        incidentsRef.current = [];
        setIncidents([]);
        return;
      }

      try {
        const parsed: unknown = JSON.parse(event.newValue);
        if (!Array.isArray(parsed) || !parsed.every(isRiskIncident)) {
          throw new Error("Stored Risk Hub incidents have an invalid format.");
        }
        const next = parsed.slice(0, MAX_STORED_ALERTS);
        incidentsRef.current = next;
        setIncidents(next);
      } catch (error) {
        console.error("Could not sync persisted Risk Hub incidents.", error);
        toast.error("A shared Risk Hub alert could not be synchronized.");
      }
    }

    window.addEventListener("storage", syncFromStorage);
    return () => window.removeEventListener("storage", syncFromStorage);
  }, []);

  return (
    <RiskAlertContext.Provider
      value={{
        incidents,
        addIncident,
        addSatelliteIncident,
        addFogGlareIncident,
        addAcousticIncident,
        addScheduleMitigationIncident,
        clearIncidents,
        markIncidentsRead,
        updateIncidentStatus,
      }}
    >
      {children}
    </RiskAlertContext.Provider>
  );
}

export function useRiskAlerts(): RiskAlertContextValue {
  const context = useContext(RiskAlertContext);
  if (!context) {
    throw new Error("useRiskAlerts must be used within RiskAlertProvider");
  }
  return context;
}
