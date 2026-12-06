import {
  Activity,
  AlertTriangle,
  Camera,
  Eye,
  EyeOff,
  ShieldCheck,
  Signal,
  Siren,
  Truck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRiskAlerts } from "../context/RiskAlertContext";

const FRAME_WIDTH = 640;
const FRAME_HEIGHT = 360;

type CameraMode = "idle" | "webcam" | "simulation";

interface GantryNode {
  id: string;
  name: string;
  corridor: string;
}

const GANTRIES: GantryNode[] = [
  {
    id: "dm-km18",
    name: "Gantry KM-18 — Delhi-Meerut Expressway",
    corridor: "Delhi-Meerut Expressway",
  },
  {
    id: "ye-km42",
    name: "Gantry KM-42 — Yamuna Expressway Fog Zone",
    corridor: "Yamuna Expressway",
  },
  {
    id: "dwarka-pkg3",
    name: "Night Work-Zone Pkg-3 — Dwarka Expressway",
    corridor: "Dwarka Expressway",
  },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function drawSimulation(context: CanvasRenderingContext2D, time: number) {
  const width = FRAME_WIDTH;
  const height = FRAME_HEIGHT;
  const pulse = 0.85 + Math.sin(time / 300) * 0.15;

  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#65727A");
  sky.addColorStop(0.43, "#303A40");
  sky.addColorStop(1, "#11191E");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);

  context.fillStyle = "#182127";
  context.fillRect(0, 112, width, 54);
  for (let x = 20; x < width; x += 70) {
    context.fillStyle = "#303B40";
    context.fillRect(x, 95 + (x % 3) * 4, 42, 18);
  }

  context.fillStyle = "#12171A";
  context.beginPath();
  context.moveTo(238, 135);
  context.lineTo(402, 135);
  context.lineTo(width, height);
  context.lineTo(0, height);
  context.closePath();
  context.fill();

  context.strokeStyle = "#C4B986";
  context.lineWidth = 3;
  context.setLineDash([22, 18]);
  context.beginPath();
  context.moveTo(320, 151);
  context.lineTo(320, height);
  context.stroke();
  context.setLineDash([]);

  context.fillStyle = "#687177";
  context.fillRect(278, 208, 112, 78);
  context.fillStyle = "#343D41";
  context.fillRect(291, 187, 83, 34);
  context.fillStyle = "#A6BCC1";
  context.fillRect(300, 193, 24, 16);
  context.fillRect(335, 193, 29, 16);
  context.fillStyle = "#D3D7C6";
  context.fillRect(282, 274, 19, 9);
  context.fillRect(367, 274, 19, 9);
  context.fillStyle = "#101315";
  context.beginPath();
  context.arc(300, 287, 12, 0, Math.PI * 2);
  context.arc(370, 287, 12, 0, Math.PI * 2);
  context.fill();

  const beam = context.createRadialGradient(320, 218, 2, 320, 218, 180);
  beam.addColorStop(0, `rgba(255,255,225,${0.75 * pulse})`);
  beam.addColorStop(0.16, `rgba(255,255,225,${0.3 * pulse})`);
  beam.addColorStop(1, "rgba(255,255,225,0)");
  context.fillStyle = beam;
  context.fillRect(130, 80, 380, 260);

  const fog = context.createLinearGradient(0, 78, 0, height);
  fog.addColorStop(0, "rgba(235,240,238,0.94)");
  fog.addColorStop(0.38, "rgba(220,229,228,0.84)");
  fog.addColorStop(0.72, "rgba(211,222,221,0.5)");
  fog.addColorStop(1, "rgba(204,215,215,0.27)");
  context.fillStyle = fog;
  context.fillRect(0, 78, width, height - 78);

  context.globalAlpha = 0.68;
  for (let cone = 0; cone < 5; cone += 1) {
    const x = 70 + cone * 37;
    const y = 316 + (cone % 2) * 9;
    context.fillStyle = "#FF9F1C";
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 10, y + 24);
    context.lineTo(x - 10, y + 24);
    context.closePath();
    context.fill();
    context.fillStyle = "#F3F4F6";
    context.fillRect(x - 6, y + 15, 12, 3);
  }
  context.globalAlpha = 1;
}

function enhanceFrame(
  source: CanvasRenderingContext2D,
  target: CanvasRenderingContext2D,
  strength: number,
) {
  const image = source.getImageData(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  const pixels = image.data;
  const histogram = new Uint32Array(256);
  let minimum = 255;
  let maximum = 0;

  for (let index = 0; index < pixels.length; index += 4) {
    const luminance = Math.round(
      pixels[index] * 0.299 +
        pixels[index + 1] * 0.587 +
        pixels[index + 2] * 0.114,
    );
    histogram[luminance] += 1;
    minimum = Math.min(minimum, luminance);
    maximum = Math.max(maximum, luminance);
  }

  const count = FRAME_WIDTH * FRAME_HEIGHT;
  const clipLimit = Math.max(8, Math.floor((count / 256) * 2));
  let excess = 0;
  for (let bin = 0; bin < histogram.length; bin += 1) {
    if (histogram[bin] > clipLimit) {
      excess += histogram[bin] - clipLimit;
      histogram[bin] = clipLimit;
    }
  }
  const redistribution = Math.floor(excess / 256);
  for (let bin = 0; bin < histogram.length; bin += 1) {
    histogram[bin] += redistribution;
  }

  const lookup = new Uint8Array(256);
  let cumulative = 0;
  for (let bin = 0; bin < histogram.length; bin += 1) {
    cumulative += histogram[bin];
    lookup[bin] = Math.round((cumulative / count) * 255);
  }

  const amount = strength / 100;
  const rawContrast = maximum - minimum;
  for (let index = 0; index < pixels.length; index += 4) {
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    const luminance = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
    const equalized = lookup[luminance];
    const dehazed = luminance + (equalized - luminance) * amount;
    const glareFactor =
      luminance > 215 ? 1 - amount * Math.min(0.75, (luminance - 215) / 55) : 1;
    const adjusted = clamp(dehazed * glareFactor, 0, 255);
    const ratio = luminance > 0 ? adjusted / luminance : 1;
    pixels[index] = clamp(red * ratio, 0, 255);
    pixels[index + 1] = clamp(green * ratio, 0, 255);
    pixels[index + 2] = clamp(blue * ratio, 0, 255);
  }

  target.putImageData(image, 0, 0);
  return rawContrast;
}

export default function CorridorFogGlarePage() {
  const { addFogGlareIncident } = useRiskAlerts();
  const [gantryId, setGantryId] = useState(GANTRIES[0].id);
  const [mode, setMode] = useState<CameraMode>("idle");
  const [splitPercent, setSplitPercent] = useState(50);
  const [dehazeStrength, setDehazeStrength] = useState(100);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [autoAlerted, setAutoAlerted] = useState(false);
  const [visibilityMeters, setVisibilityMeters] = useState(14);
  const [lastUpdated, setLastUpdated] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rawCanvasRef = useRef<HTMLCanvasElement>(null);
  const enhancedCanvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<number | null>(null);
  const alertRaisedRef = useRef(false);

  const gantry = GANTRIES.find((item) => item.id === gantryId) ?? GANTRIES[0];

  const pushVisibilityAlert = useCallback(
    (source: "webcam" | "simulation", visibility: number, automatic = true) => {
      if (automatic) alertRaisedRef.current = true;
      const created = addFogGlareIncident({
        id: `fog-glare-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: new Date().toISOString(),
        severity: "CRITICAL",
        severityScore: 98,
        corridor: gantry.corridor,
        gantry: gantry.name,
        visibilityMeters: visibility,
        vmsWarning: "TRIGGERED 2KM AHEAD",
        crewStatus: "PROTECTED",
        source,
        automatedAction:
          "VMS fog warning triggered 2 km upstream • Night crew protection alert raised",
      });
      if (created) {
        if (automatic) {
          setAutoAlerted(true);
          toast.warning("Critical visibility alert sent to Risk Hub", {
            description: `${gantry.name} · visibility ${visibility}m · VMS warning active 2 km ahead.`,
          });
        } else {
          toast.success("Corridor blackspot escalated", {
            description: `${gantry.name} · upstream VMS warning is active.`,
          });
        }
      }
      return created;
    },
    [addFogGlareIncident, gantry],
  );

  useEffect(() => {
    const video = videoRef.current;
    if (mode !== "webcam" || !video || !streamRef.current) return;
    video.srcObject = streamRef.current;
    void video.play().catch((error: unknown) => {
      const message =
        error instanceof Error
          ? error.message
          : "The webcam feed could not start.";
      setCameraError(message);
      toast.error("Highway camera preview could not start.", {
        description: message,
      });
    });
  }, [mode]);

  useEffect(() => {
    if (mode === "idle") return;
    const rawCanvas = rawCanvasRef.current;
    const enhancedCanvas = enhancedCanvasRef.current;
    const rawContext = rawCanvas?.getContext("2d", {
      willReadFrequently: true,
    });
    const enhancedContext = enhancedCanvas?.getContext("2d", {
      willReadFrequently: true,
    });
    if (!rawContext || !enhancedContext) {
      setCameraError(
        "The highway image-processing canvas could not initialize.",
      );
      return;
    }
    const sourceContext = rawContext;
    const outputContext = enhancedContext;
    const activeMode = mode;

    let active = true;
    let lastTelemetryUpdate = 0;
    function renderFrame(time: number) {
      if (!active) return;
      if (activeMode === "webcam") {
        const video = videoRef.current;
        if (
          !video ||
          video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
          video.videoWidth === 0
        ) {
          frameRef.current = requestAnimationFrame(renderFrame);
          return;
        }
        sourceContext.drawImage(video, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      } else {
        drawSimulation(sourceContext, time);
      }

      const rawContrast = enhanceFrame(
        sourceContext,
        outputContext,
        dehazeStrength,
      );
      if (time - lastTelemetryUpdate > 500) {
        const visibility =
          activeMode === "simulation"
            ? 14
            : rawContrast < 38
              ? 14
              : clamp(Math.round(14 + (rawContrast / 255) * 136), 14, 150);
        setVisibilityMeters(visibility);
        setLastUpdated(Date.now());
        lastTelemetryUpdate = time;
        if (visibility <= 20 && !alertRaisedRef.current) {
          pushVisibilityAlert(activeMode, visibility);
        }
      }

      frameRef.current = requestAnimationFrame(renderFrame);
    }

    frameRef.current = requestAnimationFrame(renderFrame);
    return () => {
      active = false;
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [dehazeStrength, mode, pushVisibilityAlert]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      for (const track of streamRef.current?.getTracks() ?? []) {
        track.stop();
      }
      if (videoRef.current) videoRef.current.srcObject = null;
    },
    [],
  );

  async function startWebcam() {
    setCameraError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Webcam access requires HTTPS or localhost and a supported browser.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      alertRaisedRef.current = false;
      setAutoAlerted(false);
      setMode("webcam");
      setVisibilityMeters(150);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Camera access was denied.";
      setCameraError(message);
      toast.error("Could not start the gantry camera preview.", {
        description: message,
      });
    }
  }

  function startFogSimulation() {
    for (const track of streamRef.current?.getTracks() ?? []) {
      track.stop();
    }
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    alertRaisedRef.current = false;
    setAutoAlerted(false);
    setMode("simulation");
    setVisibilityMeters(14);
  }

  function stopCamera() {
    for (const track of streamRef.current?.getTracks() ?? []) {
      track.stop();
    }
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setMode("idle");
  }

  function escalateBlackspot() {
    if (mode === "idle") return;
    pushVisibilityAlert(
      mode === "webcam" ? "webcam" : "simulation",
      visibilityMeters,
      false,
    );
  }

  function updateSplit(event: React.PointerEvent<HTMLButtonElement>) {
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!bounds || bounds.width === 0) return;
    setSplitPercent(
      clamp(((event.clientX - bounds.left) / bounds.width) * 100, 8, 92),
    );
  }

  return (
    <div
      className="min-h-full space-y-5 p-5 grid-overlay"
      data-ocid="fog_glare.page"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            <Eye size={13} />
            NHAI Expressway Safety Systems
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Corridor Fog &amp; Glare Vision
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            Gantry-camera visibility assist for dense winter fog, high-beam
            glare, and night-time construction work zones.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded border border-emerald-400/20 bg-emerald-400/5 px-3 py-2">
          <Signal size={13} className="text-emerald-300" />
          <span className="text-[9px] font-bold tracking-wider text-emerald-200">
            VMS BOARD: ACTIVE
          </span>
        </div>
      </header>

      <section className="glass-card flex flex-wrap items-center justify-between gap-3 p-4">
        <label
          htmlFor="gantry-node"
          className="flex items-center gap-2 text-xs font-semibold text-gray-200"
        >
          <Camera size={14} className="text-primary" />
          CORRIDOR &amp; GANTRY NODE
        </label>
        <select
          id="gantry-node"
          value={gantryId}
          onChange={(event) => {
            const node = GANTRIES.find(
              (item) => item.id === event.target.value,
            );
            if (!node) return;
            setGantryId(node.id);
            alertRaisedRef.current = false;
            setAutoAlerted(false);
          }}
          className="min-h-10 min-w-64 max-w-full rounded border border-border/60 bg-[#080B0F] px-3 text-xs text-white outline-none focus:border-primary"
          data-ocid="fog_glare.gantry.select"
        >
          {GANTRIES.map((node) => (
            <option key={node.id} value={node.id}>
              {node.name}
            </option>
          ))}
        </select>
      </section>

      <section
        className="glass-card overflow-hidden"
        data-ocid="fog_glare.camera"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Expressway Gantry Camera · Night Work-Zone Visibility
            </h2>
            <p className="mt-0.5 text-[9px] text-gray-500">
              {gantry.name} · raw sensor / InfraOS edge enhancement
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {mode === "webcam" && (
              <button
                type="button"
                onClick={stopCamera}
                className="btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
              >
                <EyeOff size={13} />
                Stop webcam
              </button>
            )}
            {mode !== "webcam" && (
              <button
                type="button"
                onClick={() => void startWebcam()}
                className="btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
                data-ocid="fog_glare.webcam.start"
              >
                <Camera size={13} />
                Start laptop webcam
              </button>
            )}
            <button
              type="button"
              onClick={startFogSimulation}
              className="btn-primary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
              data-ocid="fog_glare.simulate"
            >
              <Truck size={13} />
              Simulate Dense NCR Winter Fog &amp; Stalled Truck
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_230px]">
          <div className="min-w-0">
            <div className="relative aspect-video overflow-hidden rounded-lg border border-white/10 bg-[#11181D]">
              <canvas
                ref={rawCanvasRef}
                width={FRAME_WIDTH}
                height={FRAME_HEIGHT}
                aria-label="Raw highway gantry camera feed"
                className="absolute inset-0 h-full w-full object-cover"
                style={{
                  clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
                }}
              />
              <canvas
                ref={enhancedCanvasRef}
                width={FRAME_WIDTH}
                height={FRAME_HEIGHT}
                aria-label="InfraOS dehazed highway camera preview"
                className="absolute inset-0 h-full w-full object-cover"
                style={{ clipPath: `inset(0 0 0 ${splitPercent}%)` }}
              />
              <video ref={videoRef} className="hidden" muted playsInline />
              {mode === "idle" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-slate-700/80 to-slate-950/90 text-center">
                  <EyeOff size={24} className="text-gray-400" />
                  <p className="text-xs font-semibold text-gray-200">
                    Gantry preview offline
                  </p>
                  <p className="max-w-sm text-[9px] text-gray-400">
                    Start a webcam preview or run the winter fog and stalled
                    truck simulator.
                  </p>
                </div>
              )}
              {mode !== "idle" && (
                <svg
                  viewBox="0 0 640 360"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  style={{ clipPath: `inset(0 0 0 ${splitPercent}%)` }}
                >
                  <rect
                    x="274"
                    y="176"
                    width="112"
                    height="112"
                    rx="4"
                    fill="rgba(255,179,0,0.06)"
                    stroke="#FFB300"
                    strokeWidth="2"
                    strokeDasharray="7 4"
                    className="animate-pulse"
                  />
                  <path
                    d="M274 194v-18h22 M386 194v-18h-22 M274 270v18h22 M386 270v18h-22"
                    fill="none"
                    stroke="#D8FF76"
                    strokeWidth="3"
                  />
                  <rect
                    x="34"
                    y="288"
                    width="150"
                    height="38"
                    rx="3"
                    fill="rgba(0,12,15,0.85)"
                    stroke="rgba(0,230,118,0.5)"
                  />
                  <text
                    x="45"
                    y="304"
                    fill="#D8FF76"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    WORK-ZONE EDGE
                  </text>
                  <text
                    x="45"
                    y="318"
                    fill="#B5C5C6"
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    EDGE AI CANDIDATE · PREVIEW
                  </text>
                  <rect
                    x="263"
                    y="158"
                    width="135"
                    height="17"
                    rx="2"
                    fill="#FFB300"
                  />
                  <text
                    x="269"
                    y="170"
                    fill="#111"
                    fontSize="9"
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    STALLED VEHICLE · HAZARD
                  </text>
                </svg>
              )}

              <div className="pointer-events-none absolute left-2 top-2 rounded border border-white/10 bg-black/75 px-2 py-1">
                <p className="text-[8px] font-bold tracking-widest text-white">
                  RAW HIGHWAY GANTRY CAMERA
                </p>
              </div>
              <div className="pointer-events-none absolute right-2 top-2 rounded border border-emerald-300/30 bg-black/75 px-2 py-1 text-right">
                <p className="text-[8px] font-bold tracking-widest text-emerald-200">
                  INFRAOS EDGE AI · DEHAZED
                </p>
              </div>
              {mode === "webcam" && (
                <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded bg-black/70 px-2 py-1 text-[8px] font-bold text-red-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
                  LIVE CAMERA
                </span>
              )}

              <button
                type="button"
                role="slider"
                aria-label="Split-screen raw and dehazed camera divider"
                aria-valuemin={8}
                aria-valuemax={92}
                aria-valuenow={Math.round(splitPercent)}
                className="absolute bottom-0 top-0 z-10 w-10 -translate-x-1/2 cursor-ew-resize touch-none bg-transparent outline-none"
                style={{ left: `${splitPercent}%` }}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  updateSplit(event);
                }}
                onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    updateSplit(event);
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
                    setSplitPercent((value) => clamp(value - 2, 8, 92));
                  }
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    setSplitPercent((value) => clamp(value + 2, 8, 92));
                  }
                }}
                data-ocid="fog_glare.split_slider"
              >
                <span className="absolute bottom-0 left-1/2 top-0 w-0.5 -translate-x-1/2 bg-cyan-100 shadow-[0_0_14px_3px_rgba(0,212,255,0.7)]" />
                <span className="absolute left-1/2 top-1/2 flex h-10 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-cyan-100/70 bg-[#071015]/95 text-[9px] text-cyan-100 shadow-[0_0_18px_rgba(0,212,255,0.6)]">
                  ◀▶
                </span>
              </button>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="rounded border border-white/5 bg-black/20 px-3 py-2.5">
                <span className="mb-2 flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
                  Split-screen divider
                  <span className="font-mono text-primary">
                    {Math.round(splitPercent)}%
                  </span>
                </span>
                <input
                  type="range"
                  min="8"
                  max="92"
                  value={splitPercent}
                  onChange={(event) =>
                    setSplitPercent(Number(event.target.value))
                  }
                  className="w-full accent-cyan-400"
                  aria-label="Split-screen divider position"
                />
              </label>
              <label className="rounded border border-white/5 bg-black/20 px-3 py-2.5">
                <span className="mb-2 flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
                  AI dehaze &amp; glare suppression
                  <span className="font-mono text-emerald-300">
                    {dehazeStrength}%
                  </span>
                </span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={dehazeStrength}
                  onChange={(event) =>
                    setDehazeStrength(Number(event.target.value))
                  }
                  className="w-full accent-emerald-400"
                  aria-label="AI dehaze and glare suppression strength"
                />
              </label>
            </div>
            {cameraError && (
              <p role="alert" className="mt-2 text-xs text-red-300">
                {cameraError}
              </p>
            )}
          </div>

          <aside className="space-y-3">
            <div className="rounded-lg border border-cyan-300/15 bg-cyan-400/5 p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
                Illustrative Visibility Preview
              </p>
              <p className="mt-2 font-display text-xl font-bold text-white">
                {mode === "idle"
                  ? "—"
                  : mode === "simulation"
                    ? "14m → 150m"
                    : `~${visibilityMeters}m → enhanced`}
              </p>
              <p className="mt-1 text-[9px] text-emerald-300">
                {mode === "idle"
                  ? "Awaiting camera input"
                  : mode === "simulation"
                    ? "Simulator scenario · +10.7x preview"
                    : "Contrast-based estimate · not a range sensor"}
              </p>
            </div>
            <div className="rounded-lg border border-amber-300/15 bg-amber-400/5 p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
                Preview Glare Suppression
              </p>
              <p className="mt-2 font-display text-xl font-bold text-amber-200">
                {mode === "idle"
                  ? "—"
                  : `${Math.round(dehazeStrength * 0.94)}%`}
              </p>
              <p className="mt-1 text-[9px] text-gray-500">
                Illustrative estimate · controlled by dehaze slider
              </p>
            </div>
            <div className="rounded-lg border border-red-300/15 bg-red-400/5 p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
                Upstream VMS Warning Sign
              </p>
              <p className="mt-2 text-sm font-bold text-red-200">
                {mode === "idle" ? "STANDBY" : "TRIGGERED 2KM AHEAD"}
              </p>
              <p className="mt-1 text-[9px] text-gray-500">
                Variable Message Sign · active
              </p>
            </div>
            <div className="rounded-lg border border-emerald-300/15 bg-emerald-400/5 p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
                Night Crew Hazard Status
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm font-bold text-emerald-200">
                <ShieldCheck size={15} />
                {mode === "idle" ? "MONITORING" : "PROTECTED"}
              </p>
              <p className="mt-1 text-[9px] text-gray-500">
                {lastUpdated
                  ? `Frame updated ${new Date(lastUpdated).toLocaleTimeString("en-IN")}`
                  : "Awaiting gantry frames"}
              </p>
            </div>
          </aside>
        </div>
      </section>

      <section className="glass-card flex flex-wrap items-center justify-between gap-4 border border-amber-300/15 p-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg border border-amber-300/20 bg-amber-400/10 p-2 text-amber-200">
            <Siren size={17} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">
              NHAI blackspot &amp; night-work-zone escalation
            </h2>
            <p className="mt-1 max-w-2xl text-[10px] leading-relaxed text-gray-400">
              Critical visibility drops automatically alert Risk Hub and
              activate an upstream VMS warning. Escalate a corridor hazard
              manually for contractor hold and crew-protection review.
            </p>
            {autoAlerted && (
              <p className="mt-1 text-[9px] font-semibold text-amber-200">
                Automatic critical-visibility alert sent to Risk Hub
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={escalateBlackspot}
          disabled={mode === "idle"}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-amber-300/35 bg-amber-400/10 px-4 text-xs font-bold text-amber-100 transition hover:bg-amber-400/20 disabled:cursor-not-allowed disabled:opacity-50"
          data-ocid="fog_glare.escalate_button"
        >
          <AlertTriangle size={14} />
          Escalate Corridor Blackspot to Risk Hub
        </button>
      </section>

      <p className="text-[9px] leading-relaxed text-gray-500">
        Edge processing and candidate contours are an interactive preview, not
        certified driver assistance or a production object-detection model.
        Visibility and glare figures are illustrative browser-side estimates,
        not calibrated sensor measurements. Confirm hazards with the field
        operator and approved roadway systems.
      </p>
    </div>
  );
}
