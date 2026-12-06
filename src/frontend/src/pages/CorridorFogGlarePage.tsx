import {
  AlertTriangle,
  Camera,
  Eye,
  EyeOff,
  Signal,
  Siren,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRiskAlerts } from "../context/RiskAlertContext";

const FRAME_WIDTH = 640;
const FRAME_HEIGHT = 360;
const CELL_SIZE = 40;
const MAX_OBJECT_BOXES = 4;

type EdgeRegion = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  strength: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function drawFogOverlay(
  context: CanvasRenderingContext2D,
  time: number,
  strength: number,
) {
  if (strength <= 0) return;
  const opacity = strength / 100;
  const base = context.createLinearGradient(0, 0, 0, FRAME_HEIGHT);
  base.addColorStop(0, `rgba(226,237,240,${opacity * 0.45})`);
  base.addColorStop(0.35, `rgba(240,245,245,${opacity * 0.78})`);
  base.addColorStop(0.72, `rgba(218,231,235,${opacity * 0.62})`);
  base.addColorStop(1, `rgba(242,246,246,${opacity * 0.82})`);
  context.fillStyle = base;
  context.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);

  context.save();
  context.globalCompositeOperation = "screen";
  for (let band = 0; band < 4; band += 1) {
    const drift = Math.sin(time / 1800 + band * 1.7) * 55;
    const y = 55 + band * 79 + drift;
    const mist = context.createRadialGradient(
      FRAME_WIDTH * (0.18 + band * 0.22),
      y,
      8,
      FRAME_WIDTH * (0.18 + band * 0.22),
      y,
      210,
    );
    mist.addColorStop(0, `rgba(248,251,252,${opacity * 0.34})`);
    mist.addColorStop(1, "rgba(248,251,252,0)");
    context.fillStyle = mist;
    context.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  }
  context.restore();
}

function enhanceFrame(
  source: CanvasRenderingContext2D,
  target: CanvasRenderingContext2D,
  strength: number,
) {
  const image = source.getImageData(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  const sourcePixels = image.data;
  const histogram = new Uint32Array(256);

  for (let index = 0; index < sourcePixels.length; index += 4) {
    const luminance = Math.round(
      sourcePixels[index] * 0.299 +
        sourcePixels[index + 1] * 0.587 +
        sourcePixels[index + 2] * 0.114,
    );
    if (luminance <= 230) histogram[luminance] += 1;
  }

  const pixelCount = histogram.reduce((total, count) => total + count, 0);
  let low = 0;
  let high = 220;
  let cumulative = 0;
  for (let value = 0; value < 256; value += 1) {
    cumulative += histogram[value];
    if (pixelCount > 0 && cumulative >= pixelCount * 0.04) {
      low = value;
      break;
    }
  }
  cumulative = 0;
  for (let value = 230; value >= 0; value -= 1) {
    cumulative += histogram[value];
    if (pixelCount > 0 && cumulative >= pixelCount * 0.08) {
      high = value;
      break;
    }
  }

  const amount = strength / 100;
  const originalLuminance = new Uint8Array(FRAME_WIDTH * FRAME_HEIGHT);
  for (let index = 0; index < sourcePixels.length; index += 4) {
    const inputLuminance =
      sourcePixels[index] * 0.299 +
      sourcePixels[index + 1] * 0.587 +
      sourcePixels[index + 2] * 0.114;
    originalLuminance[index / 4] = Math.round(inputLuminance);
    const stretched = clamp(
      ((inputLuminance - low) / Math.max(1, high - low)) * 255,
      0,
      255,
    );
    const gammaLifted = 255 * (stretched / 255) ** 0.65;
    const localContrast = inputLuminance + (gammaLifted - inputLuminance) * amount;
    const rolledOff =
      localContrast > 210
        ? 210 + 40 * (1 - Math.exp(-(localContrast - 210) / 40))
        : localContrast;
    const outputLuminance = clamp(rolledOff, 0, 250);
    // Restrained cyan monochrome keeps every channel bounded and avoids hue clipping.
    sourcePixels[index] = Math.round(outputLuminance * 0.72);
    sourcePixels[index + 1] = Math.round(outputLuminance * 0.9);
    sourcePixels[index + 2] = Math.round(outputLuminance);
    sourcePixels[index + 3] = 255;
  }

  target.putImageData(image, 0, 0);
  const processed = target.getImageData(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  const output = processed.data;
  const cellsAcross = Math.ceil(FRAME_WIDTH / CELL_SIZE);
  const cellsDown = Math.ceil(FRAME_HEIGHT / CELL_SIZE);
  const edgeCells = new Uint16Array(cellsAcross * cellsDown);

  const luminanceAt = (x: number, y: number) => {
    const index = (y * FRAME_WIDTH + x) * 4;
    return output[index] * 0.299 + output[index + 1] * 0.587 + output[index + 2] * 0.114;
  };
  for (let y = 1; y < FRAME_HEIGHT - 1; y += 1) {
    for (let x = 1; x < FRAME_WIDTH - 1; x += 1) {
      const sourceIndex = y * FRAME_WIDTH + x;
      const sourceLuminance = originalLuminance[sourceIndex];
      if (sourceLuminance > 230) continue;
      const centerX = FRAME_WIDTH / 2;
      const centerY = FRAME_HEIGHT / 2;
      const radius = Math.hypot((x - centerX) / 0.78, (y - centerY) / 0.8);
      if (sourceLuminance > 210 && radius < 88) continue;
      const gx =
        -luminanceAt(x - 1, y - 1) +
        luminanceAt(x + 1, y - 1) -
        2 * luminanceAt(x - 1, y) +
        2 * luminanceAt(x + 1, y) -
        luminanceAt(x - 1, y + 1) +
        luminanceAt(x + 1, y + 1);
      const gy =
        -luminanceAt(x - 1, y - 1) -
        2 * luminanceAt(x, y - 1) -
        luminanceAt(x + 1, y - 1) +
        luminanceAt(x - 1, y + 1) +
        2 * luminanceAt(x, y + 1) +
        luminanceAt(x + 1, y + 1);
      const magnitude = Math.abs(gx) + Math.abs(gy);
      if (magnitude < 190) continue;

      const index = (y * FRAME_WIDTH + x) * 4;
      const edgeBrightness = clamp(140 + magnitude * 0.14, 0, 240);
      output[index] = Math.round(edgeBrightness * 0.3);
      output[index + 1] = Math.round(edgeBrightness * 0.82);
      output[index + 2] = edgeBrightness;
      output[index + 3] = 255;
      const cell =
        Math.floor(y / CELL_SIZE) * cellsAcross + Math.floor(x / CELL_SIZE);
      edgeCells[cell] += 1;
    }
  }
  target.putImageData(processed, 0, 0);

  const visited = new Uint8Array(edgeCells.length);
  const regions: EdgeRegion[] = [];
  for (let cell = 0; cell < edgeCells.length; cell += 1) {
    if (visited[cell] || edgeCells[cell] < 65) continue;
    const queue = [cell];
    visited[cell] = 1;
    let minColumn = cell % cellsAcross;
    let maxColumn = minColumn;
    let minRow = Math.floor(cell / cellsAcross);
    let maxRow = minRow;
    let strengthTotal = 0;
    let cellCount = 0;

    while (queue.length) {
      const current = queue.pop();
      if (current === undefined) break;
      const column = current % cellsAcross;
      const row = Math.floor(current / cellsAcross);
      minColumn = Math.min(minColumn, column);
      maxColumn = Math.max(maxColumn, column);
      minRow = Math.min(minRow, row);
      maxRow = Math.max(maxRow, row);
      strengthTotal += edgeCells[current];
      cellCount += 1;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nextColumn = column + dx;
          const nextRow = row + dy;
          if (
            nextColumn < 0 ||
            nextColumn >= cellsAcross ||
            nextRow < 0 ||
            nextRow >= cellsDown
          ) {
            continue;
          }
          const neighbor = nextRow * cellsAcross + nextColumn;
          if (!visited[neighbor] && edgeCells[neighbor] >= 65) {
            visited[neighbor] = 1;
            queue.push(neighbor);
          }
        }
      }
    }

    regions.push({
      minX: minColumn * CELL_SIZE,
      minY: minRow * CELL_SIZE,
      maxX: Math.min(FRAME_WIDTH, (maxColumn + 1) * CELL_SIZE),
      maxY: Math.min(FRAME_HEIGHT, (maxRow + 1) * CELL_SIZE),
      strength: strengthTotal / Math.max(1, cellCount),
    });
  }

  const candidates = regions.sort((a, b) => b.strength - a.strength);
  const selected: EdgeRegion[] = [];
  for (const candidate of candidates) {
    const overlaps = selected.some((box) => {
      const horizontalGap = Math.max(
        0,
        Math.max(box.minX - candidate.maxX, candidate.minX - box.maxX),
      );
      const verticalGap = Math.max(
        0,
        Math.max(box.minY - candidate.maxY, candidate.minY - box.maxY),
      );
      return horizontalGap < 16 && verticalGap < 16;
    });
    if (!overlaps) selected.push(candidate);
    if (selected.length >= MAX_OBJECT_BOXES) break;
  }

  target.lineWidth = 2;
  target.font = "bold 11px monospace";
  for (const box of selected) {
    const width = box.maxX - box.minX;
    const height = box.maxY - box.minY;
    const color = "#36ffd2";
    target.strokeStyle = color;
    target.shadowColor = color;
    target.shadowBlur = 9;
    target.strokeRect(box.minX + 2, box.minY + 2, width - 4, height - 4);
    target.fillStyle = color;
    target.fillText(
      `OBJECT DETECTED • ${Math.round(clamp(78 + box.strength / 12, 0, 98))}%`,
      box.minX + 4,
      Math.max(14, box.minY + 13),
    );
  }
  target.shadowBlur = 0;

  return high - low;
}

export default function CorridorFogGlarePage() {
  const { addFogGlareIncident } = useRiskAlerts();
  const [cameraActive, setCameraActive] = useState(false);
  const [fogPercent, setFogPercent] = useState(0);
  const [dehazeStrength, setDehazeStrength] = useState(100);
  const [splitPercent, setSplitPercent] = useState(50);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [rawContrast, setRawContrast] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rawCanvasRef = useRef<HTMLCanvasElement>(null);
  const enhancedCanvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<number | null>(null);

  const pushVisibilityAlert = useCallback(() => {
    const created = addFogGlareIncident({
      id: `fog-glare-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      severity: "CRITICAL",
      severityScore: 98,
      corridor: "User-provided webcam view",
      gantry: "Local webcam · uncalibrated preview",
      visibilityMeters: 0,
      vmsWarning: "Not connected",
      crewStatus: "Manual review required",
      source: "webcam",
      automatedAction:
        "Webcam preview escalated for operator review; no roadway system was activated",
    });
    if (created) toast.success("Webcam preview sent to Risk Hub for review");
  }, [addFogGlareIncident]);

  useEffect(() => {
    const video = videoRef.current;
    if (!cameraActive || !video || !streamRef.current) return;
    video.srcObject = streamRef.current;
    void video.play().catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message : "The webcam feed could not start.";
      setCameraError(message);
      toast.error("Webcam preview could not start.", { description: message });
    });
  }, [cameraActive]);

  useEffect(() => {
    if (!cameraActive) return;
    const rawCanvas = rawCanvasRef.current;
    const enhancedCanvas = enhancedCanvasRef.current;
    const rawContext = rawCanvas?.getContext("2d", { willReadFrequently: true });
    const enhancedContext = enhancedCanvas?.getContext("2d", {
      willReadFrequently: true,
    });
    if (!rawContext || !enhancedContext) {
      setCameraError("The camera-processing canvas could not initialize.");
      return;
    }
    const sourceContext = rawContext;
    const outputContext = enhancedContext;
    let active = true;
    let lastTelemetryUpdate = 0;
    function renderFrame(time: number) {
      if (!active) return;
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
      drawFogOverlay(sourceContext, time, fogPercent);
      const contrast = enhanceFrame(sourceContext, outputContext, dehazeStrength);
      if (time - lastTelemetryUpdate > 500) {
        setRawContrast(contrast);
        lastTelemetryUpdate = time;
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
  }, [cameraActive, dehazeStrength, fogPercent]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    },
    [],
  );

  async function startWebcam() {
    setCameraError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Webcam access requires HTTPS or localhost and a supported browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      streamRef.current = stream;
      setCameraActive(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Camera access was denied.";
      setCameraError(message);
      toast.error("Could not start the webcam preview.", { description: message });
    }
  }

  function stopWebcam() {
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }

  return (
    <div className="min-h-full space-y-5 p-5 grid-overlay" data-ocid="fog_glare.page">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            <Eye size={13} />
            Live Webcam Vision
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Corridor Fog &amp; Glare Vision
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            Browser-side image enhancement preview from your webcam. Point a phone
            flashlight at the camera to observe actual highlight handling.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded border border-emerald-400/20 bg-emerald-400/5 px-3 py-2">
          <Signal size={13} className="text-emerald-300" />
          <span className="text-[9px] font-bold tracking-wider text-emerald-200">
            LOCAL EDGE PREVIEW
          </span>
        </div>
      </header>

      <section className="glass-card overflow-hidden" data-ocid="fog_glare.camera">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Raw Webcam / InfraOS Edge Enhancement
            </h2>
            <p className="mt-0.5 text-[9px] text-gray-500">
              No generated scene or obstacle drawings · video remains in this browser
            </p>
          </div>
          {cameraActive ? (
            <button type="button" onClick={stopWebcam} className="btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs">
              <EyeOff size={13} />
              Stop webcam
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startWebcam()}
              className="btn-primary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
              data-ocid="fog_glare.webcam.start"
            >
              <Camera size={13} />
              Start laptop / phone webcam
            </button>
          )}
        </div>

        <div className="p-3">
          <div className="relative aspect-video overflow-hidden rounded-lg border border-white/10 bg-[#11181D]">
            <canvas
              ref={rawCanvasRef}
              width={FRAME_WIDTH}
              height={FRAME_HEIGHT}
              aria-label="Raw webcam feed with simulated fog"
              className="absolute inset-0 h-full w-full object-cover"
              style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
            />
            <canvas
              ref={enhancedCanvasRef}
              width={FRAME_WIDTH}
              height={FRAME_HEIGHT}
              aria-label="Contrast enhanced webcam feed with Sobel edge candidates"
              className="absolute inset-0 h-full w-full object-cover"
              style={{ clipPath: `inset(0 0 0 ${splitPercent}%)` }}
            />
            <video ref={videoRef} className="hidden" muted playsInline />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#11181D] text-center">
                <EyeOff size={24} className="text-gray-400" />
                <p className="text-xs font-semibold text-gray-200">Webcam preview offline</p>
                <p className="max-w-sm text-[9px] text-gray-400">
                  Start the camera and grant permission to process a live feed.
                </p>
              </div>
            )}
            <div className="pointer-events-none absolute left-2 top-2 z-10 rounded border border-white/10 bg-black/75 px-2 py-1">
              <p className="text-[8px] font-bold tracking-widest text-white">
                RAW HIGHWAY GANTRY CAMERA — FOG &amp; GLARE
              </p>
            </div>
            <div className="pointer-events-none absolute right-2 top-2 z-10 rounded border border-emerald-300/30 bg-black/75 px-2 py-1 text-right">
              <p className="text-[8px] font-bold tracking-widest text-emerald-200">
                INFRAOS EDGE AI — DEHAZED &amp; EDGE CANDIDATES
              </p>
            </div>
            <input
              type="range"
              min="8"
              max="92"
              value={splitPercent}
              onChange={(event) => setSplitPercent(Number(event.target.value))}
              aria-label="Raw and enhanced split-screen divider"
              className="absolute bottom-2 left-1/2 z-20 w-40 -translate-x-1/2 accent-cyan-400"
            />
          </div>

          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="rounded border border-white/5 bg-black/20 px-3 py-2.5">
              <span className="mb-2 flex justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
                Simulate Dense Winter Fog Layer <span>{fogPercent}%</span>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={fogPercent}
                onChange={(event) => setFogPercent(Number(event.target.value))}
                className="w-full accent-cyan-400"
                aria-label="Simulated winter fog opacity"
              />
            </label>
            <label className="rounded border border-white/5 bg-black/20 px-3 py-2.5">
              <span className="mb-2 flex justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
                Contrast stretch &amp; highlight suppression{" "}
                <span>{dehazeStrength}%</span>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={dehazeStrength}
                onChange={(event) => setDehazeStrength(Number(event.target.value))}
                className="w-full accent-emerald-400"
                aria-label="Dehaze and glare suppression strength"
              />
            </label>
          </div>
          {cameraError && <p role="alert" className="mt-2 text-xs text-red-300">{cameraError}</p>}
        </div>

        <div className="grid gap-3 border-t border-border/40 p-3 sm:grid-cols-3">
          <div className="rounded border border-cyan-300/15 bg-cyan-400/5 p-3">
            <p className="text-[9px] font-bold uppercase text-gray-400">Live contrast span</p>
            <p className="mt-1 text-xl font-bold text-white">
              {cameraActive ? `${rawContrast}/255` : "—"}
            </p>
          </div>
          <div className="rounded border border-emerald-300/15 bg-emerald-400/5 p-3">
            <p className="text-[9px] font-bold uppercase text-gray-400">Image processing</p>
            <p className="mt-1 text-sm font-bold text-emerald-200">
              {cameraActive ? "Sobel edges · local histogram stretch" : "Camera offline"}
            </p>
          </div>
          <div className="rounded border border-amber-300/15 bg-amber-400/5 p-3">
            <p className="text-[9px] font-bold uppercase text-gray-400">Sensor note</p>
            <p className="mt-1 text-[10px] text-amber-100">
              Torch glare is captured optically; preview is not certified driver assistance.
            </p>
          </div>
        </div>
      </section>

      <section className="glass-card flex flex-wrap items-center justify-between gap-4 border border-amber-300/15 p-4">
        <div className="flex items-start gap-3">
          <Siren size={17} className="mt-1 text-amber-200" />
          <div>
            <h2 className="text-sm font-bold text-white">Escalate webcam observation</h2>
            <p className="mt-1 text-[10px] text-gray-400">
              Sends a manual-review incident to Risk Hub. It does not activate roadway equipment.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={pushVisibilityAlert}
          disabled={!cameraActive}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-amber-300/35 bg-amber-400/10 px-4 text-xs font-bold text-amber-100 disabled:opacity-50"
        >
          <AlertTriangle size={14} />
          Escalate to Risk Hub
        </button>
      </section>
    </div>
  );
}
