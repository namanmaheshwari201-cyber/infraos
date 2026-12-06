import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Camera,
  MapPin,
  Play,
  Satellite,
  ScanLine,
  ShieldAlert,
  Waves,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRiskAlerts } from "../context/RiskAlertContext";

type CorridorId = "nh9-hindon" | "yamuna-dnd" | "mithi";
type ScanState = "ready" | "scanning" | "complete";

interface ViolationShape {
  label: string;
  points: string;
  color: string;
}

interface CorridorProfile {
  id: CorridorId;
  name: string;
  district: string;
  coordinates: string;
  waterPath: string;
  roadPath: string;
  drainagePaths: string[];
  violations: ViolationShape[];
  metrics: {
    encroachedArea: string;
    drainageBlocked: number;
    floodRisk: "CRITICAL";
    municipalFine: string;
    score: number;
  };
}

const CORRIDORS: CorridorProfile[] = [
  {
    id: "nh9-hindon",
    name: "NH-9 & Hindon Canal Drainage Corridor (Ghaziabad — Delhi-NCR)",
    district: "Ghaziabad · Delhi-NCR",
    coordinates: "28°36′N · 77°19′E",
    waterPath:
      "M 130 -20 C 205 70 95 120 175 205 C 244 279 150 355 238 430 C 296 482 242 549 315 620 L 70 620 C 15 530 89 472 22 397 C -40 326 75 250 4 177 C -48 104 67 52 -15 -20 Z",
    roadPath: "M -20 470 C 185 430 355 380 520 310 S 820 210 1020 145",
    drainagePaths: [
      "M 260 40 C 310 130 282 200 390 260 S 485 365 520 570",
      "M 440 15 C 470 105 425 164 535 228 S 635 330 665 555",
      "M 710 70 C 680 160 755 200 735 268 S 790 355 838 530",
    ],
    violations: [
      {
        label: "ILLEGAL STRUCTURE #01 · 4,200 SQ.M",
        points: "548,165 633,141 664,189 634,237 560,228",
        color: "#FF3D00",
      },
      {
        label: "DEBRIS CHOKEPOINT · 68% FLOW BLOCKED",
        points: "664,315 739,292 771,336 747,378 679,367",
        color: "#FFB300",
      },
      {
        label: "BUFFER ENCROACHMENT",
        points: "790,96 874,115 856,164 777,153",
        color: "#FF3D00",
      },
    ],
    metrics: {
      encroachedArea: "14,800",
      drainageBlocked: 68,
      floodRisk: "CRITICAL",
      municipalFine: "₹8.4 Cr",
      score: 92,
    },
  },
  {
    id: "yamuna-dnd",
    name: "Yamuna Floodplain & DND Flyway Buffer Zone (Delhi — Noida)",
    district: "Delhi · Noida",
    coordinates: "28°33′N · 77°18′E",
    waterPath:
      "M 115 -20 C 183 49 103 130 184 197 C 265 265 175 338 256 405 C 332 470 267 540 335 620 L 215 620 C 160 548 229 477 154 415 C 73 349 168 268 88 199 C 13 134 107 52 35 -20 Z",
    roadPath: "M -20 510 C 170 470 310 410 470 352 S 795 274 1020 230",
    drainagePaths: [
      "M 300 25 C 344 108 310 175 411 228 S 488 325 530 562",
      "M 474 40 C 516 114 468 184 566 251 S 625 356 690 563",
      "M 735 32 C 691 135 764 191 744 269 S 811 371 868 546",
    ],
    violations: [
      {
        label: "FLYWAY BUFFER STRUCTURE",
        points: "548,212 625,198 651,243 611,280 542,263",
        color: "#FF3D00",
      },
      {
        label: "DRAIN CHOKEPOINT · 54% BLOCKED",
        points: "652,334 733,321 754,365 718,402 647,382",
        color: "#FFB300",
      },
      {
        label: "COASTAL BUFFER",
        points: "771,164 865,144 883,188 839,226 762,211",
        color: "#FF3D00",
      },
    ],
    metrics: {
      encroachedArea: "9,600",
      drainageBlocked: 54,
      floodRisk: "CRITICAL",
      municipalFine: "₹6.1 Cr",
      score: 89,
    },
  },
  {
    id: "mithi",
    name: "Mithi River & Coastal Road Stormwater Network (Mumbai)",
    district: "Mumbai · Maharashtra",
    coordinates: "19°05′N · 72°52′E",
    waterPath:
      "M -30 410 C 95 350 139 412 242 333 C 324 270 372 315 451 235 C 534 152 610 210 693 121 C 779 29 887 99 1030 8 L 1030 -20 L -20 -20 Z",
    roadPath: "M 65 610 C 174 490 275 449 396 370 S 665 280 1010 205",
    drainagePaths: [
      "M 84 190 C 183 206 223 280 312 278 S 424 254 501 304",
      "M 395 33 C 435 122 506 145 514 232 S 582 360 620 510",
      "M 774 90 C 706 152 734 230 830 268 S 901 353 922 465",
    ],
    violations: [
      {
        label: "COASTAL ROAD BUFFER STRUCTURE",
        points: "572,193 659,177 686,223 645,265 568,247",
        color: "#FF3D00",
      },
      {
        label: "DEBRIS CHOKEPOINT · 61% BLOCKED",
        points: "620,319 705,299 725,340 687,378 612,365",
        color: "#FFB300",
      },
      {
        label: "DEBRIS-CHOKED DRAIN",
        points: "718,91 785,73 813,119 778,155 713,139",
        color: "#FF3D00",
      },
    ],
    metrics: {
      encroachedArea: "9,600",
      drainageBlocked: 61,
      floodRisk: "CRITICAL",
      municipalFine: "₹5.2 Cr",
      score: 91,
    },
  },
];

const PARCELS = Array.from({ length: 48 }, (_, index) => {
  const column = index % 8;
  const row = Math.floor(index / 8);
  return {
    id: index,
    x: 28 + column * 119 + (row % 2) * 9,
    y: 25 + row * 91,
    width: 76 + ((index * 17) % 25),
    height: 35 + ((index * 13) % 27),
    shade: ["#26332C", "#303A31", "#394034", "#313B36"][index % 4],
  };
});

function clampSplit(value: number) {
  return Math.min(92, Math.max(8, value));
}

export default function SatelliteEncroachmentPage() {
  const { addSatelliteIncident } = useRiskAlerts();
  const [corridorId, setCorridorId] = useState<CorridorId>("nh9-hindon");
  const [splitPercent, setSplitPercent] = useState(52);
  const [scanState, setScanState] = useState<ScanState>("ready");
  const [holdIssued, setHoldIssued] = useState(false);
  const scanFrameRef = useRef<number | null>(null);

  const corridor =
    CORRIDORS.find((item) => item.id === corridorId) ?? CORRIDORS[0];
  const splitX = splitPercent * 10;

  useEffect(
    () => () => {
      if (scanFrameRef.current !== null) {
        cancelAnimationFrame(scanFrameRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (scanState !== "scanning") return;
    const startedAt = performance.now();
    const duration = 2600;

    function advanceScan(now: number) {
      const progress = Math.min(1, (now - startedAt) / duration);
      setSplitPercent(8 + progress * 84);
      if (progress < 1) {
        scanFrameRef.current = requestAnimationFrame(advanceScan);
      } else {
        scanFrameRef.current = null;
        setSplitPercent(58);
        setScanState("complete");
      }
    }

    scanFrameRef.current = requestAnimationFrame(advanceScan);
    return () => {
      if (scanFrameRef.current !== null) {
        cancelAnimationFrame(scanFrameRef.current);
        scanFrameRef.current = null;
      }
    };
  }, [scanState]);

  function runScan() {
    setSplitPercent(8);
    setScanState("scanning");
    setHoldIssued(false);
  }

  function issueDemolition() {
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
      floodRisk: corridor.metrics.floodRisk,
      estimatedFine: corridor.metrics.municipalFine,
      automatedAction:
        "Encroachment violation detected • flood hazard escalated to Risk Hub",
    });

    if (created) {
      setHoldIssued(true);
      toast.success("Violation escalated to Risk Hub", {
        description: `${corridor.district} · critical flood-drain encroachment recorded.`,
      });
    }
  }

  function updateSplitFromPointer(
    event: React.PointerEvent<HTMLButtonElement>,
  ) {
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!bounds || bounds.width === 0) return;
    setSplitPercent(
      clampSplit(((event.clientX - bounds.left) / bounds.width) * 100),
    );
    setScanState("complete");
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
            Before-and-after drainage change detection for flood-sensitive
            infrastructure corridors.
          </p>
        </div>
        <span className="rounded border border-amber-400/20 bg-amber-400/5 px-3 py-1.5 text-[9px] font-bold tracking-wider text-amber-200">
          ILLUSTRATIVE AI SCAN · DEMO TELEMETRY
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
          onChange={(event) => {
            setCorridorId(event.target.value as CorridorId);
            setScanState("ready");
            setHoldIssued(false);
          }}
          className="min-h-10 min-w-64 max-w-full rounded border border-border/60 bg-[#080B0F] px-3 text-xs text-white outline-none focus:border-primary"
          data-ocid="satellite_xray.corridor.select"
        >
          {CORRIDORS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </section>

      <section
        className="glass-card overflow-hidden"
        data-ocid="satellite_xray.map"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <ScanLine size={15} className="text-primary" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Geospatial Change-Detection &amp; Monsoon Flood-Drain Scanner
              </h2>
              <p className="mt-0.5 text-[9px] text-gray-500">
                {corridor.district} · vectorized satellite-style view · 2024
                baseline / 2026 scan
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={runScan}
            disabled={scanState === "scanning"}
            className="btn-primary inline-flex min-h-10 items-center gap-2 px-4 text-xs disabled:cursor-wait disabled:opacity-60"
            data-ocid="satellite_xray.run_scan"
          >
            {scanState === "scanning" ? (
              <Activity size={14} className="animate-pulse" />
            ) : (
              <Play size={14} />
            )}
            {scanState === "scanning"
              ? "Scanning corridor…"
              : "Run AI Change Scan"}
          </button>
        </div>

        <div className="relative overflow-hidden bg-[#101915]">
          <svg
            viewBox="0 0 1000 600"
            role="img"
            aria-label={`Satellite-style drainage map of ${corridor.name} with approved baseline and detected encroachments`}
            className="block h-auto max-h-[72vh] min-h-[360px] w-full"
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <linearGradient id="terrainGradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#26342A" />
                <stop offset="48%" stopColor="#17251F" />
                <stop offset="100%" stopColor="#30352A" />
              </linearGradient>
              <pattern
                id="parcelGrid"
                width="28"
                height="28"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 28 0 L 0 0 0 28"
                  fill="none"
                  stroke="#B2C7A8"
                  strokeOpacity="0.08"
                  strokeWidth="1"
                />
              </pattern>
              <clipPath id="baselineClip">
                <rect x="0" y="0" width={splitX} height="600" />
              </clipPath>
              <clipPath id="liveClip">
                <rect x={splitX} y="0" width={1000 - splitX} height="600" />
              </clipPath>
              <filter
                id="violationGlow"
                x="-60%"
                y="-60%"
                width="220%"
                height="220%"
              >
                <feGaussianBlur stdDeviation="5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <rect width="1000" height="600" fill="url(#terrainGradient)" />
            <rect width="1000" height="600" fill="url(#parcelGrid)" />
            <g opacity="0.9">
              {PARCELS.map((parcel) => (
                <g key={parcel.id}>
                  <rect
                    x={parcel.x}
                    y={parcel.y}
                    width={parcel.width}
                    height={parcel.height}
                    rx="2"
                    fill={parcel.shade}
                    stroke="#87937B"
                    strokeOpacity="0.25"
                  />
                  <rect
                    x={parcel.x + 7}
                    y={parcel.y + 6}
                    width={parcel.width * 0.58}
                    height={parcel.height * 0.45}
                    fill="#596254"
                    fillOpacity="0.42"
                  />
                </g>
              ))}
            </g>

            <path
              d={corridor.waterPath}
              fill="#174C58"
              stroke="#39A6B7"
              strokeOpacity="0.75"
              strokeWidth="3"
            />
            <path
              d={corridor.waterPath}
              fill="none"
              stroke="#77D6DD"
              strokeOpacity="0.15"
              strokeWidth="17"
            />

            {corridor.drainagePaths.map((path) => (
              <g key={path}>
                <path
                  d={path}
                  fill="none"
                  stroke="#101C20"
                  strokeWidth="15"
                  strokeLinecap="round"
                />
                <path
                  d={path}
                  fill="none"
                  stroke="#44AAB0"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <path
                  d={path}
                  fill="none"
                  stroke="#A3E5D2"
                  strokeOpacity="0.35"
                  strokeWidth="1"
                  strokeDasharray="5 8"
                />
              </g>
            ))}

            <path
              d={corridor.roadPath}
              fill="none"
              stroke="#111517"
              strokeWidth="50"
              strokeLinecap="round"
            />
            <path
              d={corridor.roadPath}
              fill="none"
              stroke="#777A70"
              strokeWidth="38"
              strokeLinecap="round"
            />
            <path
              d={corridor.roadPath}
              fill="none"
              stroke="#D0C9A1"
              strokeWidth="2"
              strokeDasharray="18 15"
              strokeLinecap="round"
            />
            <g fill="#D9D4B4" opacity="0.75">
              {[150, 360, 585, 790].map((x) => (
                <rect
                  key={x}
                  x={x}
                  y={Math.max(40, 470 - (x - 150) * 0.35)}
                  width="7"
                  height="38"
                  rx="2"
                  transform={`rotate(70 ${x} ${Math.max(40, 470 - (x - 150) * 0.35)})`}
                />
              ))}
            </g>
            <g
              fill="#D6D1B0"
              opacity="0.55"
              fontFamily="monospace"
              fontSize="11"
            >
              <text x="35" y="580">
                {corridor.coordinates}
              </text>
              <text x="810" y="35">
                {corridor.district.toUpperCase()}
              </text>
            </g>

            <g clipPath="url(#baselineClip)">
              <path
                d={corridor.waterPath}
                fill="none"
                stroke="#00E5FF"
                strokeOpacity="0.85"
                strokeWidth="4"
                strokeDasharray="11 7"
              />
              {corridor.drainagePaths.map((path) => (
                <path
                  key={path}
                  d={path}
                  fill="none"
                  stroke="#00E5FF"
                  strokeWidth="7"
                  strokeOpacity="0.35"
                />
              ))}
              <path
                d={corridor.waterPath}
                fill="none"
                stroke="#00E5FF"
                strokeOpacity="0.3"
                strokeWidth="50"
                strokeDasharray="4 10"
              />
            </g>

            <g clipPath="url(#liveClip)">
              {corridor.violations.map((violation) => (
                <g
                  key={violation.label}
                  filter="url(#violationGlow)"
                  className={scanState === "complete" ? "" : "animate-pulse"}
                >
                  <polygon
                    points={violation.points}
                    fill={violation.color}
                    fillOpacity="0.24"
                    stroke={violation.color}
                    strokeWidth="3"
                    strokeDasharray="8 4"
                  />
                  <polygon
                    points={violation.points}
                    fill="none"
                    stroke="#FFD98A"
                    strokeOpacity="0.7"
                    strokeWidth="1"
                  />
                  <text
                    x={Number(violation.points.split(" ")[0].split(",")[0]) + 4}
                    y={Number(violation.points.split(" ")[0].split(",")[1]) - 8}
                    fill={violation.color}
                    stroke="#101010"
                    strokeWidth="3"
                    paintOrder="stroke"
                    fontFamily="monospace"
                    fontSize="11"
                    fontWeight="bold"
                  >
                    {violation.label}
                  </text>
                </g>
              ))}
              <rect
                x={splitX}
                y="0"
                width={1000 - splitX}
                height="600"
                fill="url(#parcelGrid)"
                opacity="0.5"
              />
              {scanState === "scanning" && (
                <line
                  x1={splitX}
                  y1="0"
                  x2={splitX}
                  y2="600"
                  stroke="#FFB300"
                  strokeWidth="5"
                  filter="url(#violationGlow)"
                />
              )}
            </g>
          </svg>

          <div className="pointer-events-none absolute left-3 top-3 rounded border border-cyan-300/30 bg-[#071015]/90 px-3 py-2">
            <p className="text-[8px] font-bold tracking-widest text-cyan-200">
              2024 APPROVED MASTERPLAN — CLEAR DRAIN
            </p>
            <p className="mt-0.5 text-[8px] text-gray-400">
              Legal drainage easements · approved buffer zones
            </p>
          </div>
          <div className="pointer-events-none absolute right-3 top-3 rounded border border-red-400/30 bg-[#130B0A]/90 px-3 py-2 text-right">
            <p className="text-[8px] font-bold tracking-widest text-red-200">
              2026 LIVE AI SATELLITE SCAN — ENCROACHMENTS DETECTED
            </p>
            <p className="mt-0.5 text-[8px] text-gray-400">
              {scanState === "scanning"
                ? "Radar sweep in progress…"
                : scanState === "complete"
                  ? "3 violations locked · high confidence"
                  : "Change overlays · awaiting scan"}
            </p>
          </div>

          <button
            type="button"
            role="slider"
            aria-label="Drag to compare approved baseline with live AI scan"
            aria-valuemin={8}
            aria-valuemax={92}
            aria-valuenow={Math.round(splitPercent)}
            tabIndex={0}
            className="group absolute bottom-0 top-0 z-10 w-10 -translate-x-1/2 cursor-ew-resize touch-none bg-transparent outline-none"
            style={{ left: `${splitPercent}%` }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              updateSplitFromPointer(event);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                updateSplitFromPointer(event);
              }
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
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
            data-ocid="satellite_xray.split_slider"
          >
            <span className="absolute bottom-0 left-1/2 top-0 w-0.5 -translate-x-1/2 bg-cyan-200 shadow-[0_0_14px_3px_rgba(0,212,255,0.65)]" />
            <span className="absolute left-1/2 top-1/2 flex h-12 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-cyan-100/70 bg-[#071015]/95 text-cyan-100 shadow-[0_0_20px_rgba(0,212,255,0.6)]">
              <span className="text-[10px]">◀▶</span>
            </span>
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 px-4 py-2.5 text-[9px] text-gray-400">
          <span className="inline-flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-cyan-300" />
            Approved channel &amp; legal buffer
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-red-500" />
            Structure / encroachment detected
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Drain debris / flow obstruction
          </span>
          <span>Drag divider or use ← / → keys</span>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="glass-card p-4">
          <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Illegal Encroached Area
            <MapPin size={13} className="text-red-300" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-red-200">
            {corridor.metrics.encroachedArea}
            <span className="ml-1 text-xs font-medium text-gray-400">sq.m</span>
          </p>
          <p className="mt-1 text-[9px] text-gray-500">
            Detected inside protected corridor limits
          </p>
        </article>
        <article className="glass-card p-4">
          <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Stormwater Drain Blocked
            <Waves size={13} className="text-amber-300" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-amber-200">
            {corridor.metrics.drainageBlocked}%
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-amber-400"
              style={{ width: `${corridor.metrics.drainageBlocked}%` }}
            />
          </div>
        </article>
        <article className="glass-card p-4">
          <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Monsoon Highway Flood Risk
            <ShieldAlert size={13} className="text-red-300" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-red-300">
            {corridor.metrics.floodRisk} ({corridor.metrics.score}/100)
          </p>
          <p className="mt-1 text-[9px] text-gray-500">
            AI severity score {corridor.metrics.score}/100
          </p>
        </article>
        <article className="glass-card p-4">
          <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Estimated Civic Penalty
            <AlertTriangle size={13} className="text-amber-300" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-amber-200">
            {corridor.metrics.municipalFine}
          </p>
          <p className="mt-1 text-[9px] text-gray-500">
            Indicative exposure pending field verification
          </p>
        </article>
      </section>

      <section className="glass-card flex flex-wrap items-center justify-between gap-4 border border-red-400/20 p-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg border border-red-400/25 bg-red-500/10 p-2 text-red-300">
            <AlertTriangle size={17} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">
              Escalate flood-drain violations
            </h2>
            <p className="mt-1 max-w-2xl text-[10px] leading-relaxed text-gray-400">
              Creates a priority CRITICAL Risk Hub incident with the corridor,
              blocked-flow telemetry, and demolition escalation details. The
              Risk Hub team can assign a contractor hold or resolve it.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={issueDemolition}
          disabled={holdIssued}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-red-400/40 bg-red-500/15 px-4 text-xs font-bold text-red-100 transition hover:bg-red-500/25 disabled:cursor-default disabled:opacity-60"
          data-ocid="satellite_xray.escalate_button"
        >
          <ArrowUpRight size={14} />
          {holdIssued
            ? "Escalated to Risk Hub"
            : "Escalate Violation to Risk Hub"}
        </button>
      </section>

      <p className="flex items-center gap-2 text-[9px] text-gray-500">
        <Camera size={11} />
        This interactive vector scan is a demonstration view; verify every alert
        against authoritative satellite imagery and field inspection.
      </p>
    </div>
  );
}
