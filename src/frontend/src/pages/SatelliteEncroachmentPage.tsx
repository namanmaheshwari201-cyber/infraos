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
import { useEffect, useRef, useState } from "react";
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

type Violation = {
  title: string;
  detail: string;
  color: "#ff3d00" | "#ffb300";
};

const CORRIDORS: Corridor[] = [
  {
    id: "nh9-hindon",
    name: "NH-9 & Hindon Canal, Ghaziabad",
    district: "Ghaziabad · Delhi-NCR",
    center: [28.6415, 77.3714],
    metrics: {
      encroachedArea: "14,800",
      drainageBlocked: 68,
      score: 92,
      municipalFine: "₹8.4 Cr",
    },
  },
  {
    id: "yamuna-dnd",
    name: "Yamuna Floodplain & DND, Delhi",
    district: "Delhi · Noida",
    center: [28.57, 77.265],
    metrics: {
      encroachedArea: "9,600",
      drainageBlocked: 54,
      score: 89,
      municipalFine: "₹6.1 Cr",
    },
  },
  {
    id: "mithi",
    name: "Mithi River Corridor, Mumbai",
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

const VIOLATIONS: Violation[] = [
  {
    title: "Illustrative riverbank encroachment",
    detail: "Sample change polygon · field verification required",
    color: "#ff3d00",
  },
  {
    title: "Illustrative stormwater drain obstruction",
    detail: "Sample drainage polygon · flow status not measured",
    color: "#ffb300",
  },
  {
    title: "Illustrative protected-buffer change",
    detail: "Sample buffer polygon · confirm against approved plans",
    color: "#ff3d00",
  },
];

function makeFeatureCollection(
  [latitude, longitude]: [number, number],
): GeoJSON.FeatureCollection<GeoJSON.Polygon, Violation> {
  const offsets = [
    [
      [-0.0014, -0.0007],
      [-0.0005, -0.0012],
      [0.0001, -0.0003],
      [-0.0005, 0.0005],
    ],
    [
      [0.0001, 0.0004],
      [0.0009, 0.0002],
      [0.0011, 0.001],
      [0.0003, 0.0013],
    ],
    [
      [-0.0005, 0.001],
      [0.0001, 0.0009],
      [0.0005, 0.0016],
      [-0.0002, 0.0018],
    ],
  ];

  return {
    type: "FeatureCollection",
    features: VIOLATIONS.map((properties, index) => {
      const points = offsets[index];
      const ring = points.map(([latOffset, lonOffset]) => [
        longitude + lonOffset,
        latitude + latOffset,
      ]);
      ring.push(ring[0]);
      return {
        type: "Feature",
        properties,
        geometry: { type: "Polygon", coordinates: [ring] },
      };
    }),
  };
}

function clampSplit(value: number) {
  return Math.min(92, Math.max(8, value));
}

export default function SatelliteEncroachmentPage() {
  const { addSatelliteIncident } = useRiskAlerts();
  const [corridorId, setCorridorId] = useState(CORRIDORS[0].id);
  const [splitPercent, setSplitPercent] = useState(52);
  const [holdIssued, setHoldIssued] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const violationLayerRef = useRef<L.GeoJSON | null>(null);
  const escalationRef = useRef<(reason: string) => void>(() => {});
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
    const violationPane = map.createPane("violationPane");
    violationPane.style.zIndex = "450";
    violationLayerRef.current = L.geoJSON(undefined, {
      pane: "violationPane",
      style: (feature) => ({
        color: feature?.properties.color ?? "#ff3d00",
        fillColor: feature?.properties.color ?? "#ff3d00",
        fillOpacity: 0.34,
        weight: 3,
        dashArray: "7 5",
      }),
      onEachFeature: (feature, layer) => {
        layer.on("click", () => {
          const content = document.createElement("div");
          content.className = "satellite-popup";
          const title = document.createElement("strong");
          title.textContent = feature.properties.title;
          const detail = document.createElement("p");
          detail.textContent = feature.properties.detail;
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = "Escalate to Risk Hub";
          button.addEventListener("click", () => {
            escalationRef.current(feature.properties.title);
            map.closePopup();
          });
          content.append(title, detail, button);
          layer.bindPopup(content).openPopup();
        });
      },
    }).addTo(map);

    const request = requestAnimationFrame(() => map.invalidateSize());
    return () => {
      cancelAnimationFrame(request);
      violationLayerRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = violationLayerRef.current;
    if (!map || !layer) return;

    map.setView(corridor.center, 16, { animate: true });
    layer.clearLayers();
    layer.addData(makeFeatureCollection(corridor.center));
    const pane = map.getPane("violationPane");
    if (pane) pane.style.clipPath = `inset(0 0 0 ${splitPercent}%)`;
    setHoldIssued(false);
  }, [corridor]);

  useEffect(() => {
    const pane = mapRef.current?.getPane("violationPane");
    if (pane) pane.style.clipPath = `inset(0 0 0 ${splitPercent}%)`;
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
    escalationRef.current = issueEscalation;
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
          <span className="text-[9px] text-amber-200">
            Sample polygons — not a live AI scan
          </span>
        </div>
        <div className="relative">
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
        </div>
        <div className="space-y-2 border-t border-border/40 px-4 py-3">
          <div className="flex justify-between text-[9px] text-gray-400">
            <span>2024 Approved Masterplan ←</span>
            <span>→ 2026 AI Violation Scan</span>
          </div>
          <input
            type="range"
            min="8"
            max="92"
            value={splitPercent}
            onChange={(event) =>
              setSplitPercent(clampSplit(Number(event.target.value)))
            }
            aria-label="Drag to compare clean imagery with violation overlays"
            className="w-full accent-cyan-400"
          />
          <p className="text-[9px] text-gray-500">
            Drag the slider to reveal polygons; click a highlighted area for
            details and escalation.
          </p>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Sample encroached area
          </p>
          <p className="mt-2 text-2xl font-bold text-red-200">
            {corridor.metrics.encroachedArea} <span className="text-xs">sq.m</span>
          </p>
        </article>
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Sample drainage obstruction
          </p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-bold text-amber-200">
            <Waves size={18} />
            {corridor.metrics.drainageBlocked}%
          </p>
        </article>
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Indicative flood risk
          </p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-bold text-red-300">
            <ShieldAlert size={18} />
            {corridor.metrics.score}/100
          </p>
        </article>
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Indicative civic penalty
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
