import "leaflet/dist/leaflet.css";
import * as L from "leaflet";
import {
  AlertTriangle,
  ArrowUpRight,
  MapPin,
  Satellite,
  ShieldAlert,
  Waves,
} from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { useRiskAlerts } from "../context/RiskAlertContext";

type Corridor = {
  id: string;
  name: string;
  district: string;
  center: [number, number];
  metrics: {
    encroachedArea: string;
    drainageBlocked: number;
    score: number;
    municipalFine: string;
  };
};

type ViolationShape = {
  title: string;
  detail: string;
  label: string;
  color: string;
  className: string;
  latLngs: L.LatLngExpression[];
};

const CORRIDORS: Corridor[] = [
  {
    id: "nh9-hindon",
    name: "NH-9 & Hindon Canal, Ghaziabad",
    district: "Ghaziabad · Delhi-NCR",
    center: [28.6365, 77.3765],
    metrics: {
      encroachedArea: "14,800",
      drainageBlocked: 68,
      score: 92,
      municipalFine: "₹8.4 Cr",
    },
  },
  {
    id: "yamuna-dnd",
    name: "Yamuna Floodplain, Delhi",
    district: "Delhi · Noida",
    center: [28.5665, 77.272],
    metrics: {
      encroachedArea: "9,600",
      drainageBlocked: 54,
      score: 89,
      municipalFine: "₹6.1 Cr",
    },
  },
  {
    id: "mithi",
    name: "Mithi River, Mumbai",
    district: "Mumbai · Maharashtra",
    center: [19.0688, 72.8686],
    metrics: {
      encroachedArea: "9,600",
      drainageBlocked: 61,
      score: 91,
      municipalFine: "₹5.2 Cr",
    },
  },
];

const VIOLATION_DEFINITIONS = [
  {
    title: "ILLEGAL ENCROACHMENT",
    detail: "Riverbank buffer polygon · verify against approved plans",
    label: "ILLEGAL STRUCTURE • 4,200 sq.m",
    color: "#ef4444",
    className: "satellite-encroachment",
    offsets: [
      [-0.0014, -0.0007],
      [-0.0005, -0.0012],
      [0.0001, -0.0003],
      [-0.0005, 0.0005],
    ],
  },
  {
    title: "DRAIN BLOCKAGE 68%",
    detail: "Stormwater channel polygon · field flow measurement required",
    label: "DRAIN BLOCKAGE",
    color: "#f59e0b",
    className: "satellite-drain-zone",
    offsets: [
      [0.0001, 0.0004],
      [0.0009, 0.0002],
      [0.0011, 0.001],
      [0.0003, 0.0013],
    ],
  },
];

function createViolationShapes(
  [latitude, longitude]: [number, number],
  drainageBlocked: number,
): ViolationShape[] {
  return VIOLATION_DEFINITIONS.map((definition) => ({
    title:
      definition.title === "DRAIN BLOCKAGE 68%"
        ? `DRAIN BLOCKAGE ${drainageBlocked}%`
        : definition.title,
    detail: definition.detail,
    label:
      definition.label === "DRAIN BLOCKAGE"
        ? `DRAIN BLOCKAGE • ${drainageBlocked}%`
        : definition.label,
    color: definition.color,
    className: definition.className,
    latLngs: definition.offsets.map(
      ([latitudeOffset, longitudeOffset]) =>
        [
          latitude + latitudeOffset,
          longitude + longitudeOffset,
        ] as L.LatLngExpression,
    ),
  }));
}

function clampSplit(value: number) {
  return Math.min(100, Math.max(0, value));
}

export default function SatelliteEncroachmentPage() {
  const { addSatelliteIncident } = useRiskAlerts();
  const [corridorId, setCorridorId] = useState(CORRIDORS[0].id);
  const [splitPercent, setSplitPercent] = useState(0);
  const [holdIssued, setHoldIssued] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const violationLayerRef = useRef<L.LayerGroup | null>(null);
  const calloutLayerRef = useRef<L.LayerGroup | null>(null);
  const polygonsRef = useRef<L.Polygon[]>([]);
  const drainHighlightRef = useRef<L.Polyline | null>(null);
  const approvedBoundaryRef = useRef<L.Polyline | null>(null);
  const escalationRef = useRef<(reason: string) => void>(() => {});
  const splitDragRef = useRef(false);
  const splitPercentRef = useRef(splitPercent);
  splitPercentRef.current = splitPercent;
  const corridor =
    CORRIDORS.find((item) => item.id === corridorId) ?? CORRIDORS[0];

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, { center: CORRIDORS[0].center, zoom: 16 });
    mapRef.current = map;
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        attribution:
          'Tiles &copy; <a href="https://www.esri.com/">Esri</a> — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
        maxZoom: 19,
      },
    ).addTo(map);
    const approvedBoundaryPane = map.createPane("approvedBoundaryPane");
    approvedBoundaryPane.style.zIndex = "420";
    const violationPane = map.createPane("violationPane");
    violationPane.style.zIndex = "450";
    const drainHighlightPane = map.createPane("drainHighlightPane");
    drainHighlightPane.style.zIndex = "460";
    const calloutPane = map.createPane("calloutPane");
    calloutPane.style.zIndex = "660";
    for (const paneName of [
      "violationPane",
      "drainHighlightPane",
      "calloutPane",
    ]) {
      const pane = map.getPane(paneName);
      if (pane) pane.style.transition = "opacity 180ms ease-out";
    }
    approvedBoundaryRef.current = L.polyline([], {
      pane: "approvedBoundaryPane",
      color: "#22d3ee",
      opacity: 1,
      weight: 3,
      className: "satellite-approved-boundary",
    }).addTo(map);
    violationLayerRef.current = L.layerGroup().addTo(map);
    calloutLayerRef.current = L.layerGroup().addTo(map);
    drainHighlightRef.current = L.polyline([], {
      pane: "drainHighlightPane",
      color: "#dc2626",
      opacity: 1,
      weight: 8,
      className: "satellite-drain-flash",
      interactive: false,
    }).addTo(map);

    const request = requestAnimationFrame(() => map.invalidateSize());
    return () => {
      cancelAnimationFrame(request);
      violationLayerRef.current = null;
      calloutLayerRef.current = null;
      polygonsRef.current = [];
      drainHighlightRef.current = null;
      approvedBoundaryRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = violationLayerRef.current;
    const callouts = calloutLayerRef.current;
    const boundary = approvedBoundaryRef.current;
    const drainHighlight = drainHighlightRef.current;
    if (!map || !layer || !callouts || !boundary || !drainHighlight) return;

    map.setView(corridor.center, 16, { animate: true });
    layer.clearLayers();
    polygonsRef.current = [];
    callouts.clearLayers();
    const [latitude, longitude] = corridor.center;
    const canalLine: L.LatLngExpression[] = [
      [latitude - 0.002, longitude - 0.00055],
      [latitude - 0.001, longitude - 0.00025],
      [latitude, longitude - 0.00045],
      [latitude + 0.001, longitude - 0.00015],
      [latitude + 0.002, longitude + 0.00015],
    ];
    boundary.setLatLngs(canalLine);
    drainHighlight.setLatLngs(canalLine.slice(1, 4));
    const progress = splitPercentRef.current / 100;
    const shapes = createViolationShapes(
      corridor.center,
      corridor.metrics.drainageBlocked,
    );
    for (const shape of shapes) {
      const polygon = L.polygon(shape.latLngs, {
        pane: "violationPane",
        color: shape.color,
        fillColor: shape.color,
        fillOpacity: 0.65 * progress,
        opacity: progress,
        weight: 3,
        className: shape.className,
      }).addTo(layer);
      polygon.bindTooltip(shape.label, {
        permanent: true,
        direction: "center",
        opacity: progress,
        className: "satellite-violation-tooltip",
      });
      polygon.on("click", () => {
        const content = document.createElement("div");
        content.className = "satellite-popup";
        const title = document.createElement("strong");
        title.textContent = shape.title;
        const detail = document.createElement("p");
        detail.textContent = shape.detail;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Escalate to Risk Hub";
        button.addEventListener("click", () => {
          escalationRef.current(shape.title);
          map.closePopup();
        });
        content.append(title, detail, button);
        polygon.bindPopup(content).openPopup();
      });
      polygonsRef.current.push(polygon);
    }

    const calloutLocations: Array<[number, number]> = [
      [latitude - 0.0006, longitude + 0.00045],
      [latitude + 0.00075, longitude + 0.00055],
    ];
    const calloutLabels = [
      "ILLEGAL STRUCTURE • 4,200 sq.m",
      `DRAIN BLOCKAGE • ${corridor.metrics.drainageBlocked}%`,
    ];
    calloutLocations.forEach((location, index) => {
      const icon = L.divIcon({
        className: `satellite-map-callout ${index === 0 ? "satellite-map-callout-encroachment" : "satellite-map-callout-drain"}`,
        html: `<span>${calloutLabels[index]}</span>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker(location, {
        icon,
        pane: "calloutPane",
        opacity: progress,
        interactive: false,
      }).addTo(callouts);
    });
    for (const paneName of ["calloutPane", "drainHighlightPane"]) {
      const pane = map.getPane(paneName);
      if (pane) pane.style.opacity = String(progress);
    }
    setHoldIssued(false);
  }, [corridor]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const progress = splitPercent / 100;
    for (const polygon of polygonsRef.current) {
      polygon.setStyle({
        opacity: progress,
        fillOpacity: 0.65 * progress,
      });
      polygon.getTooltip()?.setOpacity(progress);
    }
    for (const paneName of ["calloutPane", "drainHighlightPane"]) {
      const pane = map.getPane(paneName);
      if (pane) pane.style.opacity = String(progress);
    }
  }, [splitPercent]);

  function issueEscalation(reason = "Illustrative satellite change polygon") {
    const created = addSatelliteIncident({
      id: `satellite-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      severity: "CRITICAL",
      severityScore: corridor.metrics.score,
      corridor: corridor.name,
      encroachedAreaSqm: Number(
        corridor.metrics.encroachedArea.replaceAll(",", ""),
      ),
      drainageFlowBlockedPct: corridor.metrics.drainageBlocked,
      floodRisk: "CRITICAL",
      estimatedFine: corridor.metrics.municipalFine,
      automatedAction: `${reason} escalated for field verification`,
    });

    if (created) {
      setHoldIssued(true);
      toast.success("Violation escalated to Risk Hub", {
        description: `${corridor.district} · review against authoritative imagery and field inspection.`,
      });
    }
  }
  escalationRef.current = issueEscalation;

  function updateSplitFromPointer(event: ReactPointerEvent<HTMLButtonElement>) {
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!bounds || bounds.width === 0) return;
    setSplitPercent(
      clampSplit(((event.clientX - bounds.left) / bounds.width) * 100),
    );
  }

  return (
    <div
      className="min-h-full space-y-5 p-5 grid-overlay"
      data-ocid="satellite_xray.page"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            <Satellite size={13} />
            Geospatial Intelligence
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Satellite Encroachment X-Ray
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            Pan and zoom real satellite imagery; sample polygons are
            illustrative and require field verification.
          </p>
        </div>
        <span className="rounded border border-amber-400/20 bg-amber-400/5 px-3 py-1.5 text-[9px] font-bold tracking-wider text-amber-200">
          ESRI WORLD IMAGERY · SAMPLE OVERLAYS
        </span>
      </header>

      <section className="glass-card flex flex-wrap items-center justify-between gap-3 p-4">
        <label
          htmlFor="satellite-corridor"
          className="flex items-center gap-2 text-xs font-semibold text-gray-200"
        >
          <MapPin size={14} className="text-primary" />
          MONITORED CORRIDOR
        </label>
        <select
          id="satellite-corridor"
          value={corridorId}
          onChange={(event) => setCorridorId(event.target.value)}
          className="min-h-10 min-w-64 max-w-full rounded border border-border/60 bg-[#080B0F] px-3 text-xs text-white outline-none focus:border-primary"
        >
          {CORRIDORS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-2">
          {CORRIDORS.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => setCorridorId(item.id)}
              className="rounded border border-cyan-300/20 px-2.5 py-2 text-[10px] text-cyan-100 hover:bg-cyan-300/10"
            >
              {item.name}
            </button>
          ))}
        </div>
      </section>

      <section className="glass-card overflow-hidden" data-ocid="satellite_xray.map">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Before / After Satellite X-Ray
            </h2>
            <p className="mt-0.5 text-[9px] text-gray-500">
              {corridor.district} · Esri World Imagery · zoom and pan the map
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSplitPercent(100)}
            className="rounded border border-red-400/30 bg-red-500/10 px-3 py-2 text-[9px] font-bold text-red-100 hover:bg-red-500/20"
          >
            Run AI Change Scan
          </button>
        </div>
        <div className="relative" data-satellite-map-split>
          <div
            ref={mapContainerRef}
            className="satellite-leaflet-map h-[min(68vh,620px)] min-h-[360px] w-full bg-[#101915]"
            aria-label={`Satellite map centered on ${corridor.name}`}
          />
          <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded border border-cyan-300/30 bg-[#071015]/90 px-3 py-2">
            <p className="text-[8px] font-bold tracking-widest text-cyan-200">
              2024 APPROVED MASTERPLAN
            </p>
            <p className="mt-0.5 text-[8px] text-gray-400">Clean satellite imagery</p>
          </div>
          <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded border border-red-400/30 bg-[#130B0A]/90 px-3 py-2 text-right">
            <p className="text-[8px] font-bold tracking-widest text-red-200">
              2026 AI VIOLATION SCAN
            </p>
            <p className="mt-0.5 text-[8px] text-gray-400">
              Illustrative overlay · click a polygon for details
            </p>
          </div>
          <button
            type="button"
            role="slider"
            aria-label="Drag satellite X-Ray divider"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(splitPercent)}
            className="satellite-xray-divider absolute bottom-0 top-0 z-[700] w-10 -translate-x-1/2 cursor-ew-resize touch-none bg-transparent"
            style={{ left: `${splitPercent}%` }}
            onPointerDown={(event) => {
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              splitDragRef.current = true;
              updateSplitFromPointer(event);
            }}
            onPointerMove={(event) => {
              if (!splitDragRef.current) return;
              updateSplitFromPointer(event);
            }}
            onPointerUp={(event) => {
              splitDragRef.current = false;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onPointerCancel={() => {
              splitDragRef.current = false;
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                setSplitPercent((value) => clampSplit(value - 2));
              }
              if (event.key === "ArrowRight") {
                event.preventDefault();
                setSplitPercent((value) => clampSplit(value + 2));
              }
            }}
          >
            <span className="absolute bottom-0 left-1/2 top-0 w-1 -translate-x-1/2 bg-cyan-200 shadow-[0_0_16px_4px_rgba(56,232,255,0.8)]" />
            <span className="absolute left-1/2 top-1/2 flex h-12 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-cyan-100 bg-[#071015]/95 text-sm text-cyan-100 shadow-[0_0_20px_rgba(56,232,255,0.8)]">
              ◀▶
            </span>
          </button>
        </div>
        <div className="space-y-2 border-t border-border/40 px-4 py-3">
          <div className="flex justify-between text-[9px] text-gray-400">
            <span>0% · 2024 Approved Masterplan</span>
            <span>2026 Live AI Violation Scan · 100% →</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={splitPercent}
            onChange={(event) =>
              setSplitPercent(clampSplit(Number(event.target.value)))
            }
            aria-label="Drag to compare clean imagery with violation overlays"
            className="w-full accent-cyan-400"
          />
          <p className="text-[9px] text-gray-500">
            Drag the divider to fade in native Leaflet violation polygons and
            markers; click a highlighted area for details and escalation.
          </p>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Encroached Area
          </p>
          <p className="mt-2 text-2xl font-bold text-red-200">
            {corridor.metrics.encroachedArea} <span className="text-xs">sq.m</span>
          </p>
        </article>
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Drain Flow Blocked
          </p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-bold text-amber-200">
            <Waves size={18} />
            {corridor.metrics.drainageBlocked}%
          </p>
        </article>
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Monsoon Flood Risk
          </p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-bold text-red-300">
            <ShieldAlert size={18} />
            CRITICAL
          </p>
        </article>
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Civic Penalty
          </p>
          <p className="mt-2 text-2xl font-bold text-amber-200">
            {corridor.metrics.municipalFine}
          </p>
        </article>
      </section>

      <section className="glass-card flex flex-wrap items-center justify-between gap-4 border border-red-400/20 p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle size={17} className="mt-1 text-red-300" />
          <div>
            <h2 className="text-sm font-bold text-white">
              Escalate to Risk Hub
            </h2>
            <p className="mt-1 max-w-2xl text-[10px] text-gray-400">
              Records an illustrative sample alert for field verification.
              Confirm every observation against authoritative imagery and an
              on-site inspection.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => issueEscalation()}
          disabled={holdIssued}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-red-400/40 bg-red-500/15 px-4 text-xs font-bold text-red-100 transition hover:bg-red-500/25 disabled:opacity-60"
        >
          <ArrowUpRight size={14} />
          {holdIssued ? "Escalated to Risk Hub" : "Escalate to Risk Hub"}
        </button>
      </section>
    </div>
  );
}
