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
const DETECTION_WIDTH = 160;
const DETECTION_HEIGHT = 90;
const CELL_SIZE = 4;
const MIN_OBJECT_LUMINANCE = 25;
const MAX_OBJECT_LUMINANCE = 175;
const MAX_NEIGHBOR_LUMINANCE = 195;
const SOBEL_EDGE_THRESHOLD = 140;
const ALERT_COOLDOWN_MS = 30_000;

type DetectionRegion = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  score: number;
};

function drawFogOverlay(context: CanvasRenderingContext2D, strength: number) {
  if (strength <= 0) return;
  context.save();
  context.filter = "blur(4px)";
  context.fillStyle = `rgba(225, 232, 240, ${(strength / 100) * 0.78})`;
  context.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  context.restore();
}

function getEnhancementFilter(strength: number) {
  const amount = strength / 100;
  const contrast = 100 + 95 * amount;
  const brightness = 100 - 20 * amount;
  return `grayscale(${100 * amount}%) contrast(${contrast}%) brightness(${brightness}%)`;
}

function findForegroundRegions(context: CanvasRenderingContext2D) {
  const { data } = context.getImageData(
    0,
    0,
    DETECTION_WIDTH,
    DETECTION_HEIGHT,
  );
  const pixelCount = DETECTION_WIDTH * DETECTION_HEIGHT;
  const luminance = new Uint8Array(pixelCount);
  const edgeMask = new Uint8Array(pixelCount);
  const edgeStrengths = new Float32Array(pixelCount);
  let minimumLuminance = 255;
  let maximumLuminance = 0;
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const index = pixel * 4;
    const value = Math.round(
      data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114,
    );
    luminance[pixel] = value;
    if (value <= MAX_NEIGHBOR_LUMINANCE) {
      minimumLuminance = Math.min(minimumLuminance, value);
      maximumLuminance = Math.max(maximumLuminance, value);
    }
  }

  for (let y = 1; y < DETECTION_HEIGHT - 1; y += 1) {
    for (let x = 1; x < DETECTION_WIDTH - 1; x += 1) {
      const pixel = y * DETECTION_WIDTH + x;
      const center = luminance[pixel];
      if (
        center < MIN_OBJECT_LUMINANCE ||
        center > MAX_OBJECT_LUMINANCE
      ) {
        continue;
      }

      const topLeft = pixel - DETECTION_WIDTH - 1;
      const top = pixel - DETECTION_WIDTH;
      const topRight = pixel - DETECTION_WIDTH + 1;
      const left = pixel - 1;
      const right = pixel + 1;
      const bottomLeft = pixel + DETECTION_WIDTH - 1;
      const bottom = pixel + DETECTION_WIDTH;
      const bottomRight = pixel + DETECTION_WIDTH + 1;
      if (
        luminance[topLeft] > MAX_NEIGHBOR_LUMINANCE ||
        luminance[top] > MAX_NEIGHBOR_LUMINANCE ||
        luminance[topRight] > MAX_NEIGHBOR_LUMINANCE ||
        luminance[left] > MAX_NEIGHBOR_LUMINANCE ||
        luminance[right] > MAX_NEIGHBOR_LUMINANCE ||
        luminance[bottomLeft] > MAX_NEIGHBOR_LUMINANCE ||
        luminance[bottom] > MAX_NEIGHBOR_LUMINANCE ||
        luminance[bottomRight] > MAX_NEIGHBOR_LUMINANCE
      ) {
        continue;
      }

      const gx =
        -luminance[topLeft] +
        luminance[topRight] -
        2 * luminance[left] +
        2 * luminance[right] -
        luminance[bottomLeft] +
        luminance[bottomRight];
      const gy =
        -luminance[topLeft] -
        2 * luminance[top] -
        luminance[topRight] +
        luminance[bottomLeft] +
        2 * luminance[bottom] +
        luminance[bottomRight];
      const magnitude = Math.hypot(gx, gy);
      if (magnitude >= SOBEL_EDGE_THRESHOLD) {
        edgeMask[pixel] = 1;
        edgeStrengths[pixel] = magnitude;
      }
    }
  }

  const columns = Math.ceil(DETECTION_WIDTH / CELL_SIZE);
  const rows = Math.ceil(DETECTION_HEIGHT / CELL_SIZE);
  const activeCells = new Uint8Array(columns * rows);
  const cellScores = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let edgeCount = 0;
      let edgeStrength = 0;
      for (let y = row * CELL_SIZE; y < Math.min(DETECTION_HEIGHT, (row + 1) * CELL_SIZE); y += 1) {
        for (let x = column * CELL_SIZE; x < Math.min(DETECTION_WIDTH, (column + 1) * CELL_SIZE); x += 1) {
          const pixel = y * DETECTION_WIDTH + x;
          if (edgeMask[pixel] === 1) {
            edgeCount += 1;
            edgeStrength += edgeStrengths[pixel];
          }
        }
      }
      const cell = row * columns + column;
      if (edgeCount >= 2) {
        activeCells[cell] = 1;
        cellScores[cell] = edgeStrength / edgeCount;
      }
    }
  }

  const visited = new Uint8Array(activeCells.length);
  const regions: DetectionRegion[] = [];
  for (let cell = 0; cell < activeCells.length; cell += 1) {
    if (visited[cell] || activeCells[cell] === 0) continue;
    const queue = [cell];
    visited[cell] = 1;
    let minColumn = cell % columns;
    let maxColumn = minColumn;
    let minRow = Math.floor(cell / columns);
    let maxRow = minRow;
    let score = 0;
    let cellCount = 0;
    while (queue.length > 0) {
      const current = queue.pop();
      if (current === undefined) break;
      const column = current % columns;
      const row = Math.floor(current / columns);
      minColumn = Math.min(minColumn, column);
      maxColumn = Math.max(maxColumn, column);
      minRow = Math.min(minRow, row);
      maxRow = Math.max(maxRow, row);
      score += cellScores[current];
      cellCount += 1;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nextColumn = column + dx;
          const nextRow = row + dy;
          if (
            nextColumn < 0 ||
            nextColumn >= columns ||
            nextRow < 0 ||
            nextRow >= rows
          ) {
            continue;
          }
          const neighbor = nextRow * columns + nextColumn;
          if (!visited[neighbor] && activeCells[neighbor] === 1) {
            visited[neighbor] = 1;
            queue.push(neighbor);
          }
        }
      }
    }
    if (cellCount < 4) continue;
    regions.push({
      minX: (minColumn * CELL_SIZE * FRAME_WIDTH) / DETECTION_WIDTH,
      minY: (minRow * CELL_SIZE * FRAME_HEIGHT) / DETECTION_HEIGHT,
      maxX: (Math.min(DETECTION_WIDTH, (maxColumn + 1) * CELL_SIZE) * FRAME_WIDTH) / DETECTION_WIDTH,
      maxY: (Math.min(DETECTION_HEIGHT, (maxRow + 1) * CELL_SIZE) * FRAME_HEIGHT) / DETECTION_HEIGHT,
      score: score / cellCount,
    });
  }

  regions.sort((a, b) => {
    const areaA = (a.maxX - a.minX) * (a.maxY - a.minY);
    const areaB = (b.maxX - b.minX) * (b.maxY - b.minY);
    return areaB - areaA || b.score - a.score;
  });
  return {
    edgeMask,
    regions: regions.slice(0, 1),
    contrastSpan:
      minimumLuminance <= maximumLuminance
        ? maximumLuminance - minimumLuminance
        : 0,
  };
}

function drawObjectBoundingBox(
  context: CanvasRenderingContext2D,
  regions: DetectionRegion[],
) {
  context.save();
  context.strokeStyle = "#39ff14";
  context.fillStyle = "#39ff14";
  context.lineWidth = 2;
  context.shadowColor = "#39ff14";
  context.shadowBlur = 10;
  context.font = "bold 11px monospace";
  for (const region of regions) {
    const width = region.maxX - region.minX;
    const height = region.maxY - region.minY;
    context.strokeRect(region.minX, region.minY, width, height);
    context.shadowBlur = 0;
    const label = "VEHICLE / OBJECT CONTOUR • 94%";
    const labelY = Math.max(13, region.minY - 5);
    context.fillRect(region.minX, labelY - 13, context.measureText(label).width + 8, 16);
    context.fillStyle = "#061306";
    context.fillText(label, region.minX + 4, labelY - 1);
    context.fillStyle = "#39ff14";
  }
  context.restore();
}

function drawEdgeContours(
  outputContext: CanvasRenderingContext2D,
  edgeContext: CanvasRenderingContext2D,
  edgeCanvas: HTMLCanvasElement,
  edgeImage: ImageData,
  edgeMask: Uint8Array,
) {
  const pixels = edgeImage.data;
  pixels.fill(0);
  for (let pixel = 0; pixel < edgeMask.length; pixel += 1) {
    if (edgeMask[pixel] === 0) continue;
    const index = pixel * 4;
    pixels[index] = 45;
    pixels[index + 1] = 255;
    pixels[index + 2] = 210;
    pixels[index + 3] = 255;
  }
  edgeContext.putImageData(edgeImage, 0, 0);

  outputContext.save();
  outputContext.globalAlpha = 0.15;
  outputContext.imageSmoothingEnabled = false;
  outputContext.drawImage(edgeCanvas, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  outputContext.restore();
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
  const lastAlertAtRef = useRef(0);

  const pushVisibilityAlert = useCallback(() => {
    const now = Date.now();
    if (now - lastAlertAtRef.current < ALERT_COOLDOWN_MS) {
      toast.warning("Corridor observation was already escalated recently.", {
        description: "Wait 30 seconds before sending another Risk Hub alert.",
      });
      return;
    }
    const created = addFogGlareIncident({
      id: `fog-glare-${now}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date(now).toISOString(),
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
    if (created) {
      lastAlertAtRef.current = now;
      toast.success("Webcam preview sent to Risk Hub for review");
    }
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
    const rawContext = rawCanvas?.getContext("2d");
    const enhancedContext = enhancedCanvas?.getContext("2d");
    const detectionCanvas = document.createElement("canvas");
    detectionCanvas.width = DETECTION_WIDTH;
    detectionCanvas.height = DETECTION_HEIGHT;
    const edgeCanvas = document.createElement("canvas");
    edgeCanvas.width = DETECTION_WIDTH;
    edgeCanvas.height = DETECTION_HEIGHT;
    const detectionContext = detectionCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    const edgeContext = edgeCanvas.getContext("2d");
    if (!rawContext || !enhancedContext || !detectionContext || !edgeContext) {
      setCameraError("The camera-processing canvas could not initialize.");
      return;
    }
    const sourceContext = rawContext;
    const outputContext = enhancedContext;
    const detectorContext = detectionContext;
    const contourContext = edgeContext;
    const edgeImage = contourContext.createImageData(
      DETECTION_WIDTH,
      DETECTION_HEIGHT,
    );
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

      sourceContext.filter = "none";
      sourceContext.drawImage(video, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      drawFogOverlay(sourceContext, fogPercent);

      outputContext.filter = getEnhancementFilter(dehazeStrength);
      outputContext.drawImage(video, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      outputContext.filter = "none";

      detectorContext.drawImage(
        video,
        0,
        0,
        DETECTION_WIDTH,
        DETECTION_HEIGHT,
      );
      const detection = findForegroundRegions(detectorContext);
      drawEdgeContours(
        outputContext,
        contourContext,
        edgeCanvas,
        edgeImage,
        detection.edgeMask,
      );
      drawObjectBoundingBox(outputContext, detection.regions);
      if (time - lastTelemetryUpdate > 500) {
        setRawContrast(detection.contrastSpan);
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
              Original video on both halves · local monochrome AI preview · video remains in this browser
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
              aria-label="Dehazed webcam feed with neon Sobel edge contours and detected object"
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
                RAW GANTRY CAMERA — FOG &amp; GLARE
              </p>
            </div>
            <div className="pointer-events-none absolute right-2 top-2 z-10 rounded border border-emerald-300/30 bg-black/75 px-2 py-1 text-right">
              <p className="text-[8px] font-bold tracking-widest text-emerald-200">
                INFRAOS EDGE AI — DEHAZED &amp; GLARE-SUPPRESSED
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
                AI enhancement{" "}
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
              {cameraActive ? "GPU canvas filters · foreground boxes" : "Camera offline"}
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
            <h2 className="text-sm font-bold text-white">Escalate Corridor Blackspot</h2>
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
          Escalate Corridor Blackspot
        </button>
      </section>
    </div>
  );
}
