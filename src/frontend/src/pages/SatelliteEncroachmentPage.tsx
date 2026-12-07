import "leaflet/dist/leaflet.css";
import * as L from "leaflet";
import {
  ArrowUpRight,
  CloudRain,
  FileText,
  MapPin,
  Satellite,
  ShieldAlert,
  Waves,
  X,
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
  waterway: L.LatLngExpression[];
  legalWaterway: L.LatLngExpression[];
  floodZones: L.LatLngExpression[][];
  violations: ViolationDefinition[];
  metrics: {
    encroachedArea: string;
    drainageBlocked: number;
    score: number;
    municipalFine: string;
  };
};

type ViolationShape = {
  id: string;
  title: string;
  detail: string;
  label: string;
  color: string;
  className: string;
  latLngs: L.LatLngExpression[];
  coordinates: [number, number];
  encroachedAreaSqm: number;
  flowReductionPct: number;
  penaltyCr: number;
};

type ViolationDefinition = ViolationShape;

const CORRIDORS: Corridor[] = [
  {
    id: "nh9-hindon",
    name: "NH-9 & Hindon River Corridor (Ghaziabad — Delhi-NCR)",
    district: "Ghaziabad · Delhi-NCR",
    center: [28.6478, 77.3912],
    waterway: [
      [28.6509, 77.3889],
      [28.6496, 77.3897],
      [28.6485, 77.3907],
      [28.6478, 77.3912],
      [28.6468, 77.3921],
      [28.6455, 77.3931],
    ],
    legalWaterway: [
      [28.6513, 77.3883],
      [28.6504, 77.3895],
      [28.6493, 77.3904],
      [28.6481, 77.3918],
      [28.647, 77.3927],
      [28.6451, 77.3938],
      [28.6447, 77.3928],
      [28.6464, 77.3915],
      [28.6475, 77.3904],
      [28.6488, 77.3894],
      [28.6501, 77.3882],
    ],
    floodZones: [
      [
        [28.6484, 77.3908],
        [28.6478, 77.3912],
        [28.6471, 77.3918],
        [28.6469, 77.3925],
        [28.6477, 77.3924],
        [28.6483, 77.3917],
      ],
      [
        [28.6475, 77.3914],
        [28.6469, 77.392],
        [28.6461, 77.3926],
        [28.646, 77.3934],
        [28.6467, 77.3931],
        [28.6474, 77.3925],
      ],
    ],
    violations: [
      {
        id: "hindon-structure-01",
        title: "ILLEGAL STRUCTURE",
        detail: "Riverbank structure inside the protected waterway buffer.",
        label: "ILLEGAL STRUCTURE #01 • 4,200 sq.m",
        color: "#ef4444",
        className: "satellite-encroachment",
        latLngs: [
          [28.6499, 77.3892],
          [28.6496, 77.3898],
          [28.6491, 77.3895],
          [28.6493, 77.3889],
        ],
        coordinates: [28.649475, 77.38935],
        encroachedAreaSqm: 4200,
        flowReductionPct: 31,
        penaltyCr: 2.4,
      },
      {
        id: "hindon-debris-02",
        title: "DEBRIS CHOKEPOINT",
        detail:
          "Debris obstructs the river approach below the NH-9 bridge span.",
        label: "DEBRIS CHOKEPOINT • 68% BLOCKED",
        color: "#f59e0b",
        className: "satellite-drain-zone",
        latLngs: [
          [28.648, 77.3912],
          [28.6477, 77.3919],
          [28.6472, 77.3916],
          [28.6474, 77.391],
        ],
        coordinates: [28.647575, 77.391525],
        encroachedAreaSqm: 3100,
        flowReductionPct: 68,
        penaltyCr: 3.1,
      },
      {
        id: "hindon-buffer-03",
        title: "BUFFER ZONE BREACH",
        detail: "A new bank-side footprint overlaps the approved flood buffer.",
        label: "BUFFER ZONE BREACH • 2,900 sq.m",
        color: "#fb7185",
        className: "satellite-buffer-zone",
        latLngs: [
          [28.6468, 77.3923],
          [28.6465, 77.393],
          [28.646, 77.3927],
          [28.6463, 77.392],
        ],
        coordinates: [28.6464, 77.3925],
        encroachedAreaSqm: 2900,
        flowReductionPct: 24,
        penaltyCr: 2.9,
      },
    ],
    metrics: {
      encroachedArea: "14,800",
      drainageBlocked: 68,
      score: 92,
      municipalFine: "₹8.4 Cr",
    },
  },
  {
    id: "yamuna-dnd",
    name: "Yamuna Floodplain & DND Flyway (Delhi — Noida)",
    district: "Delhi · Noida",
    center: [28.5715, 77.2745],
    waterway: [
      [28.5751, 77.2737],
      [28.5734, 77.274],
      [28.5715, 77.2745],
      [28.5696, 77.2749],
      [28.5678, 77.2753],
    ],
    legalWaterway: [
      [28.5755, 77.2729],
      [28.5737, 77.2733],
      [28.5718, 77.2738],
      [28.5698, 77.2742],
      [28.5674, 77.2747],
      [28.5676, 77.276],
      [28.57, 77.2756],
      [28.5721, 77.2752],
      [28.574, 77.2747],
      [28.5758, 77.2742],
    ],
    floodZones: [
      [
        [28.5728, 77.274],
        [28.572, 77.2742],
        [28.5712, 77.2747],
        [28.571, 77.2755],
        [28.572, 77.2753],
        [28.5729, 77.2748],
      ],
      [
        [28.5719, 77.2744],
        [28.5711, 77.2748],
        [28.5703, 77.2753],
        [28.5704, 77.276],
        [28.5712, 77.2758],
        [28.572, 77.2752],
      ],
    ],
    violations: [
      {
        id: "yamuna-structure-01",
        title: "FLOODPLAIN ENCROACHMENT",
        detail: "Built footprint overlaps the designated Yamuna floodplain.",
        label: "ILLEGAL STRUCTURE #01 • 4,200 sq.m",
        color: "#ef4444",
        className: "satellite-encroachment",
        latLngs: [
          [28.5747, 77.2734],
          [28.5744, 77.274],
          [28.5739, 77.2738],
          [28.5741, 77.2732],
        ],
        coordinates: [28.574275, 77.2736],
        encroachedAreaSqm: 4200,
        flowReductionPct: 28,
        penaltyCr: 2.8,
      },
      {
        id: "yamuna-debris-02",
        title: "DND APPROACH DEBRIS",
        detail:
          "Debris mound constricts flood conveyance near the flyway approach.",
        label: "DEBRIS CHOKEPOINT • 54% BLOCKED",
        color: "#f59e0b",
        className: "satellite-drain-zone",
        latLngs: [
          [28.5715, 77.2742],
          [28.5712, 77.2749],
          [28.5707, 77.2747],
          [28.571, 77.2741],
        ],
        coordinates: [28.5711, 77.274475],
        encroachedAreaSqm: 1900,
        flowReductionPct: 54,
        penaltyCr: 1.9,
      },
      {
        id: "yamuna-buffer-03",
        title: "BUFFER ZONE BREACH",
        detail:
          "Unapproved bank-side material storage blocks floodplain access.",
        label: "BUFFER ZONE BREACH • 3,500 sq.m",
        color: "#fb7185",
        className: "satellite-buffer-zone",
        latLngs: [
          [28.5697, 77.2752],
          [28.5694, 77.2758],
          [28.5689, 77.2756],
          [28.5692, 77.275],
        ],
        coordinates: [28.5693, 77.2755],
        encroachedAreaSqm: 3500,
        flowReductionPct: 19,
        penaltyCr: 2.5,
      },
    ],
    metrics: {
      encroachedArea: "9,600",
      drainageBlocked: 54,
      score: 89,
      municipalFine: "₹6.1 Cr",
    },
  },
  {
    id: "mithi",
    name: "Mithi River & Bandra-Kurla Stormwater Basin (Mumbai)",
    district: "Mumbai · Maharashtra",
    center: [19.0675, 72.8685],
    waterway: [
      [19.0656, 72.8646],
      [19.0663, 72.8661],
      [19.0675, 72.8685],
      [19.0683, 72.87],
      [19.0696, 72.8713],
    ],
    legalWaterway: [
      [19.065, 72.8648],
      [19.0658, 72.8664],
      [19.067, 72.8687],
      [19.0678, 72.8704],
      [19.0692, 72.8719],
      [19.07, 72.8711],
      [19.0688, 72.8695],
      [19.0679, 72.8679],
      [19.0667, 72.8658],
      [19.0659, 72.8642],
    ],
    floodZones: [
      [
        [19.0672, 72.8681],
        [19.0677, 72.8689],
        [19.0683, 72.8697],
        [19.068, 72.8705],
        [19.0673, 72.8699],
        [19.0668, 72.869],
      ],
      [
        [19.068, 72.8692],
        [19.0686, 72.87],
        [19.0692, 72.8707],
        [19.069, 72.8715],
        [19.0682, 72.8709],
        [19.0676, 72.8701],
      ],
    ],
    violations: [
      {
        id: "mithi-structure-01",
        title: "ILLEGAL RIVERBANK STRUCTURE",
        detail:
          "Structure narrows the Mithi River bend within the stormwater basin.",
        label: "ILLEGAL STRUCTURE #01 • 4,200 sq.m",
        color: "#ef4444",
        className: "satellite-encroachment",
        latLngs: [
          [19.0661, 72.8658],
          [19.0665, 72.8664],
          [19.066, 72.8668],
          [19.0656, 72.8661],
        ],
        coordinates: [19.06605, 72.866275],
        encroachedAreaSqm: 4200,
        flowReductionPct: 33,
        penaltyCr: 2.1,
      },
      {
        id: "mithi-choke-02",
        title: "CANAL CHOKEPOINT",
        detail:
          "Debris and informal fill constrict the Mithi stormwater channel.",
        label: "DEBRIS CHOKEPOINT • 61% BLOCKED",
        color: "#f59e0b",
        className: "satellite-drain-zone",
        latLngs: [
          [19.0672, 72.868],
          [19.0677, 72.8687],
          [19.0672, 72.8692],
          [19.0667, 72.8685],
        ],
        coordinates: [19.0672, 72.86865],
        encroachedAreaSqm: 2600,
        flowReductionPct: 61,
        penaltyCr: 1.7,
      },
      {
        id: "mithi-buffer-03",
        title: "BASIN BUFFER BREACH",
        detail:
          "Unauthorized storage occupies the basin's flood-retention buffer.",
        label: "BUFFER ZONE BREACH • 2,900 sq.m",
        color: "#fb7185",
        className: "satellite-buffer-zone",
        latLngs: [
          [19.0686, 72.8702],
          [19.069, 72.8708],
          [19.0685, 72.8713],
          [19.0681, 72.8706],
        ],
        coordinates: [19.06855, 72.870725],
        encroachedAreaSqm: 2900,
        flowReductionPct: 26,
        penaltyCr: 1.4,
      },
    ],
    metrics: {
      encroachedArea: "9,600",
      drainageBlocked: 61,
      score: 91,
      municipalFine: "₹5.2 Cr",
    },
  },
];

function clampSplit(value: number) {
  return Math.min(100, Math.max(0, value));
}

export default function SatelliteEncroachmentPage() {
  const { addSatelliteIncident } = useRiskAlerts();
  const [corridorId, setCorridorId] = useState(CORRIDORS[0].id);
  const [splitPercent, setSplitPercent] = useState(0);
  const [holdIssued, setHoldIssued] = useState(false);
  const [selectedViolationId, setSelectedViolationId] = useState(
    CORRIDORS[0].violations[0].id,
  );
  const [showFloodLayer, setShowFloodLayer] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [scanRunning, setScanRunning] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const violationLayerRef = useRef<L.LayerGroup | null>(null);
  const calloutLayerRef = useRef<L.LayerGroup | null>(null);
  const approvedLayerRef = useRef<L.LayerGroup | null>(null);
  const floodLayerRef = useRef<L.LayerGroup | null>(null);
  const polygonsRef = useRef<L.Polygon[]>([]);
  const drainHighlightRef = useRef<L.Polyline | null>(null);
  const approvedPolygonsRef = useRef<L.Polygon[]>([]);
  const splitDragRef = useRef(false);
  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const splitPercentRef = useRef(splitPercent);
  splitPercentRef.current = splitPercent;
  const corridor =
    CORRIDORS.find((item) => item.id === corridorId) ?? CORRIDORS[0];
  const selectedViolation =
    corridor.violations.find((item) => item.id === selectedViolationId) ??
    corridor.violations[0];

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
    const floodPane = map.createPane("floodPane");
    floodPane.style.zIndex = "440";
    const violationPane = map.createPane("violationPane");
    violationPane.style.zIndex = "450";
    const drainHighlightPane = map.createPane("drainHighlightPane");
    drainHighlightPane.style.zIndex = "460";
    const calloutPane = map.createPane("calloutPane");
    calloutPane.style.zIndex = "660";
    for (const paneName of [
      "approvedBoundaryPane",
      "floodPane",
      "violationPane",
      "drainHighlightPane",
      "calloutPane",
    ]) {
      const pane = map.getPane(paneName);
      if (pane) pane.style.transition = "opacity 180ms ease-out";
    }
    approvedLayerRef.current = L.layerGroup().addTo(map);
    floodLayerRef.current = L.layerGroup().addTo(map);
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
      approvedLayerRef.current = null;
      floodLayerRef.current = null;
      polygonsRef.current = [];
      approvedPolygonsRef.current = [];
      drainHighlightRef.current = null;
      if (scanIntervalRef.current !== null) {
        clearInterval(scanIntervalRef.current);
        scanIntervalRef.current = null;
      }
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = violationLayerRef.current;
    const callouts = calloutLayerRef.current;
    const approvedLayer = approvedLayerRef.current;
    const drainHighlight = drainHighlightRef.current;
    if (!map || !layer || !callouts || !approvedLayer || !drainHighlight)
      return;

    map.flyTo(corridor.center, 16, { animate: true, duration: 1.2 });
    layer.clearLayers();
    approvedLayer.clearLayers();
    polygonsRef.current = [];
    approvedPolygonsRef.current = [];
    callouts.clearLayers();
    const progress = splitPercentRef.current / 100;
    const approvedPolygon = L.polygon(corridor.legalWaterway, {
      pane: "approvedBoundaryPane",
      color: "#34d399",
      fillColor: "#22d3ee",
      fillOpacity: 0.25 * (1 - progress),
      opacity: 1 - progress,
      weight: 2,
      className: "satellite-approved-boundary",
      interactive: false,
    }).addTo(approvedLayer);
    approvedPolygonsRef.current.push(approvedPolygon);
    drainHighlight.setLatLngs(corridor.waterway);
    const shapes = corridor.violations;
    for (const shape of shapes) {
      const polygon = L.polygon(shape.latLngs, {
        pane: "violationPane",
        color: shape.color,
        fillColor: shape.color,
        fillOpacity: 0.6 * progress,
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
        setSelectedViolationId(shape.id);
        setHoldIssued(false);
      });
      polygonsRef.current.push(polygon);
      const location = polygon.getBounds().getCenter();
      const icon = L.divIcon({
        className: `satellite-map-callout ${shape.className === "satellite-drain-zone" ? "satellite-map-callout-drain" : "satellite-map-callout-encroachment"}`,
        html: `<span>${shape.label}</span>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker(location, {
        icon,
        pane: "calloutPane",
        opacity: progress,
        interactive: false,
      }).addTo(callouts);
    }
    for (const paneName of ["calloutPane", "drainHighlightPane"]) {
      const pane = map.getPane(paneName);
      if (pane) pane.style.opacity = String(progress);
    }
    setHoldIssued(false);
    setSelectedViolationId(corridor.violations[0].id);
    setNoticeOpen(false);
  }, [corridor]);

  useEffect(() => {
    const map = mapRef.current;
    const floodLayer = floodLayerRef.current;
    if (!map || !floodLayer) return;
    floodLayer.clearLayers();
    if (showFloodLayer) {
      const floodPane = map.getPane("floodPane");
      if (floodPane) floodPane.style.opacity = "1";
      corridor.floodZones.forEach((zone, index) => {
        const floodPolygon = L.polygon(zone, {
          pane: "floodPane",
          color: index === 0 ? "#fb7185" : "#38bdf8",
          fillColor: index === 0 ? "#dc2626" : "#2563eb",
          fillOpacity: 0.42,
          opacity: 0.9,
          weight: 3,
          className:
            index === 0
              ? "satellite-flood-backup-crimson"
              : "satellite-flood-backup-blue",
          interactive: false,
        }).addTo(floodLayer);
        floodPolygon.bindTooltip(
          "HIGHWAY SUBMERSION: 1.4m · TRAFFIC HALTED: 4.2 km",
          {
            permanent: true,
            direction: "center",
            className: "satellite-flood-tooltip",
          },
        );
      });
    }
  }, [corridor, showFloodLayer]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const progress = splitPercent / 100;
    for (const polygon of polygonsRef.current) {
      polygon.setStyle({
        opacity: progress,
        fillOpacity: 0.6 * progress,
      });
      polygon.getTooltip()?.setOpacity(progress);
    }
    for (const polygon of approvedPolygonsRef.current) {
      polygon.setStyle({
        opacity: 1 - progress,
        fillOpacity: 0.25 * (1 - progress),
      });
    }
    for (const paneName of ["calloutPane", "drainHighlightPane"]) {
      const pane = map.getPane(paneName);
      if (pane) pane.style.opacity = String(progress);
    }
  }, [splitPercent]);

  function issueEscalation(violation = selectedViolation) {
    const created = addSatelliteIncident({
      id: `satellite-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      severity: "CRITICAL",
      severityScore: corridor.metrics.score,
      corridor: corridor.name,
      encroachedAreaSqm: violation.encroachedAreaSqm,
      drainageFlowBlockedPct: violation.flowReductionPct,
      floodRisk: "CRITICAL",
      estimatedFine: `₹${violation.penaltyCr.toFixed(1)} Cr`,
      automatedAction: `${violation.title} escalated for field verification`,
    });

    if (created) {
      setHoldIssued(true);
      toast.success("Violation escalated to Risk Hub", {
        description: `${corridor.district} · review against authoritative imagery and field inspection.`,
      });
    }
  }

  function selectCorridor(id: string) {
    const nextCorridor = CORRIDORS.find((item) => item.id === id);
    if (!nextCorridor) return;
    if (scanIntervalRef.current !== null) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    setScanRunning(false);
    setCorridorId(id);
    setSelectedViolationId(nextCorridor.violations[0].id);
    setHoldIssued(false);
  }

  function runChangeScan() {
    if (scanIntervalRef.current !== null) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    splitPercentRef.current = 0;
    setSplitPercent(0);
    setScanRunning(true);
    scanIntervalRef.current = setInterval(() => {
      const next = Math.min(100, splitPercentRef.current + 2.5);
      setSplitPercent(next);
      if (next >= 100) {
        if (scanIntervalRef.current !== null) {
          clearInterval(scanIntervalRef.current);
          scanIntervalRef.current = null;
        }
        setScanRunning(false);
      }
    }, 25);
  }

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
          onChange={(event) => selectCorridor(event.target.value)}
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
              onClick={() => selectCorridor(item.id)}
              aria-pressed={corridorId === item.id}
              className={`rounded border px-2.5 py-2 text-[10px] transition ${
                corridorId === item.id
                  ? "border-cyan-300/50 bg-cyan-300/10 text-cyan-100"
                  : "border-cyan-300/20 text-cyan-100 hover:bg-cyan-300/10"
              }`}
            >
              {item.name}
            </button>
          ))}
        </div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.8fr)]">
        <div
          className="glass-card overflow-hidden"
          data-ocid="satellite_xray.map"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Before / After Satellite X-Ray
              </h2>
              <p className="mt-0.5 text-[9px] text-gray-500">
                {corridor.district} · Esri World Imagery · zoom and pan the map
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowFloodLayer((visible) => !visible)}
                aria-pressed={showFloodLayer}
                className={`inline-flex items-center gap-1.5 rounded border px-3 py-2 text-[9px] font-bold transition ${
                  showFloodLayer
                    ? "border-blue-300/50 bg-blue-500/20 text-blue-100"
                    : "border-blue-300/30 bg-blue-500/10 text-blue-100 hover:bg-blue-500/20"
                }`}
              >
                <CloudRain size={12} />
                {showFloodLayer
                  ? "Stop Cloudburst Simulation"
                  : "Simulate Monsoon Cloudburst"}
              </button>
              <button
                type="button"
                onClick={runChangeScan}
                className="rounded border border-red-400/30 bg-red-500/10 px-3 py-2 text-[9px] font-bold text-red-100 hover:bg-red-500/20"
                disabled={scanRunning}
              >
                {scanRunning ? "Scanning corridor…" : "Run AI Change Scan"}
              </button>
            </div>
          </div>
          <div className="relative" data-satellite-map-split>
            <div
              ref={mapContainerRef}
              className="satellite-leaflet-map h-[min(68vh,620px)] min-h-[360px] w-full bg-[#101915]"
              aria-label={`Satellite map centered on ${corridor.name}`}
            />
            <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded border border-cyan-300/30 bg-[#071015]/90 px-3 py-2">
              <p className="text-[8px] font-bold tracking-widest text-cyan-200">
                2024 APPROVED MASTERPLAN — UNOBSTRUCTED WATERWAY
              </p>
              <p className="mt-0.5 text-[8px] text-gray-400">
                Clean satellite imagery
              </p>
            </div>
            <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded border border-red-400/30 bg-[#130B0A]/90 px-3 py-2 text-right">
              <p className="text-[8px] font-bold tracking-widest text-red-200">
                2026 AI VIOLATION SCAN
              </p>
              <p className="mt-0.5 text-[8px] text-gray-400">
                Illustrative overlay · click a polygon for details
              </p>
            </div>
            {showFloodLayer && (
              <div className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded border border-red-300/40 bg-[#100a16]/90 px-3 py-2 shadow-[0_0_18px_rgba(59,130,246,0.3)]">
                <p className="text-[9px] font-bold tracking-wide text-red-200">
                  HIGHWAY SUBMERSION: 1.4m
                </p>
                <p className="mt-0.5 text-[9px] text-blue-200">
                  TRAFFIC HALTED: 4.2 km
                </p>
              </div>
            )}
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
              <span>0% · Approved unobstructed waterway</span>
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
        </div>

        <aside className="glass-card h-fit overflow-hidden">
          <div className="border-b border-border/40 px-4 py-3">
            <h2 className="text-sm font-semibold text-white">
              Violation Intelligence
            </h2>
            <p className="mt-1 text-[10px] text-gray-500">
              Select a polygon on the map or choose an observation below.
            </p>
          </div>
          <div className="space-y-4 p-4">
            <div className="space-y-2">
              {corridor.violations.map((violation, index) => (
                <button
                  type="button"
                  key={violation.id}
                  onClick={() => {
                    setSelectedViolationId(violation.id);
                    setHoldIssued(false);
                  }}
                  aria-pressed={selectedViolation.id === violation.id}
                  className={`w-full rounded border p-2.5 text-left transition ${
                    selectedViolation.id === violation.id
                      ? "border-red-300/50 bg-red-500/10"
                      : "border-border/50 bg-black/20 hover:border-red-300/30"
                  }`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-[10px] font-bold text-gray-100">
                      {String(index + 1).padStart(2, "0")} · {violation.title}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-red-200">
                      {violation.encroachedAreaSqm.toLocaleString("en-IN")} sq.m
                    </span>
                  </span>
                </button>
              ))}
            </div>

            <div className="rounded border border-red-300/20 bg-red-400/5 p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-red-200">
                {selectedViolation.title}
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-gray-400">
                {selectedViolation.detail}
              </p>
              <dl className="mt-3 space-y-2 text-[10px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-500">GPS coordinates</dt>
                  <dd className="font-mono text-gray-200">
                    {selectedViolation.coordinates[0].toFixed(6)},{" "}
                    {selectedViolation.coordinates[1].toFixed(6)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-500">Encroached area</dt>
                  <dd className="font-mono text-gray-200">
                    {selectedViolation.encroachedAreaSqm.toLocaleString(
                      "en-IN",
                    )}{" "}
                    sq.m
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-500">Flow reduction</dt>
                  <dd className="font-mono text-amber-200">
                    {selectedViolation.flowReductionPct}%
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-500">Estimated civic penalty</dt>
                  <dd className="font-mono text-amber-200">
                    ₹{selectedViolation.penaltyCr.toFixed(1)} Cr
                  </dd>
                </div>
              </dl>
            </div>

            <button
              type="button"
              onClick={() => setNoticeOpen(true)}
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded border border-amber-300/30 bg-amber-400/10 px-3 text-[10px] font-bold text-amber-100 hover:bg-amber-400/15"
            >
              <FileText size={13} />
              Generate Demolition &amp; Fine Notice
            </button>
            <button
              type="button"
              onClick={() => issueEscalation(selectedViolation)}
              disabled={holdIssued}
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded border border-red-400/40 bg-red-500/15 px-3 text-[10px] font-bold text-red-100 hover:bg-red-500/25 disabled:opacity-60"
            >
              <ArrowUpRight size={13} />
              {holdIssued ? "Escalated to Risk Hub" : "Escalate to Risk Hub"}
            </button>
            <p className="text-[9px] leading-relaxed text-gray-500">
              Indicative satellite interpretation only. Validate against
              approved survey data and field inspection before enforcement.
            </p>
          </div>
        </aside>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="glass-card p-4">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Encroached Area
          </p>
          <p className="mt-2 text-2xl font-bold text-red-200">
            {corridor.metrics.encroachedArea}{" "}
            <span className="text-xs">sq.m</span>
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

      {noticeOpen && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setNoticeOpen(false);
          }}
        >
          <dialog
            open
            aria-labelledby="demolition-notice-title"
            className="relative m-0 w-full max-w-xl rounded-lg border border-amber-300/30 bg-[#0b1118] p-0 text-inherit shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-border/50 px-5 py-4">
              <div>
                <p className="text-[9px] font-bold tracking-widest text-amber-200">
                  DRAFT · FOR AUTHORIZED REVIEW
                </p>
                <h2
                  id="demolition-notice-title"
                  className="mt-1 text-base font-bold text-white"
                >
                  Demolition &amp; Fine Notice Preview
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setNoticeOpen(false)}
                aria-label="Close notice preview"
                className="rounded p-2 text-gray-400 hover:bg-white/5 hover:text-white"
              >
                <X size={16} />
              </button>
            </header>
            <div className="space-y-4 p-5 text-xs">
              <p className="leading-relaxed text-gray-300">
                Review of satellite imagery indicates a potential{" "}
                <strong className="text-red-200">
                  {selectedViolation.title.toLowerCase()}
                </strong>{" "}
                at {corridor.name}. This draft is not an enforcement order and
                requires validation through an authorized survey and field
                inspection.
              </p>
              <dl className="grid gap-3 rounded border border-border/50 bg-black/20 p-3 sm:grid-cols-2">
                <div>
                  <dt className="text-[9px] uppercase text-gray-500">
                    Location
                  </dt>
                  <dd className="mt-1 text-gray-200">{corridor.district}</dd>
                </div>
                <div>
                  <dt className="text-[9px] uppercase text-gray-500">
                    Coordinates
                  </dt>
                  <dd className="mt-1 font-mono text-gray-200">
                    {selectedViolation.coordinates[0].toFixed(6)},{" "}
                    {selectedViolation.coordinates[1].toFixed(6)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[9px] uppercase text-gray-500">
                    Encroached area
                  </dt>
                  <dd className="mt-1 font-mono text-gray-200">
                    {selectedViolation.encroachedAreaSqm.toLocaleString(
                      "en-IN",
                    )}{" "}
                    sq.m
                  </dd>
                </div>
                <div>
                  <dt className="text-[9px] uppercase text-gray-500">
                    Indicative civic penalty
                  </dt>
                  <dd className="mt-1 font-mono text-amber-200">
                    ₹{selectedViolation.penaltyCr.toFixed(1)} Cr
                  </dd>
                </div>
              </dl>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNoticeOpen(false)}
                  className="btn-secondary min-h-9 px-3 text-[10px]"
                >
                  Close Preview
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNoticeOpen(false);
                    toast.success("Draft notice preview generated.");
                  }}
                  className="btn-primary min-h-9 px-3 text-[10px]"
                >
                  Confirm Draft Preview
                </button>
              </div>
            </div>
          </dialog>
        </div>
      )}
    </div>
  );
}
