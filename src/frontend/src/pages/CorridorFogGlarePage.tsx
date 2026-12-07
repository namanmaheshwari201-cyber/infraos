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
const MAX_OBJECT_LUMINANCE = 190;
const MAX_NEIGHBOR_LUMINANCE = 190;
const MIN_BACKGROUND_DIFFERENCE = 45;
const SOBEL_EDGE_THRESHOLD = 140;
const MIN_FOREGROUND_AREA = 0.06;
const BOX_CONFIRMATION_MS = 1000;
const BOX_TRANSITION_MS = 300;
const BOX_POSITION_TOLERANCE = 8;
const BOX_SIZE_TOLERANCE = 0.15;
const ALERT_COOLDOWN_MS = 30_000;

type FeedMode = "offline" | "webcam" | "demo";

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
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  context.restore();
}

function getEnhancementFilter(strength: number) {
  const amount = strength / 100;
  const contrast = 100 + 95 * amount;
  const brightness = 100 - 20 * amount;
  return `grayscale(${100 * amount}%) contrast(${contrast}%) brightness(${brightness}%)`;
}

function findForegroundRegions(
  context: CanvasRenderingContext2D,
  backgroundBaseline: Uint8Array | null,
) {
  const { data } = context.getImageData(
    0,
    0,
    DETECTION_WIDTH,
    DETECTION_HEIGHT,
  );
  const pixelCount = DETECTION_WIDTH * DETECTION_HEIGHT;
  const luminance = new Uint8Array(pixelCount);
  const foregroundMask = new Uint8Array(pixelCount);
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
    if (
      backgroundBaseline &&
      value <= MAX_OBJECT_LUMINANCE &&
      Math.abs(value - backgroundBaseline[pixel]) >= MIN_BACKGROUND_DIFFERENCE
    ) {
      foregroundMask[pixel] = 1;
    }
    if (value <= MAX_NEIGHBOR_LUMINANCE) {
      minimumLuminance = Math.min(minimumLuminance, value);
      maximumLuminance = Math.max(maximumLuminance, value);
    }
  }

  for (let y = 1; y < DETECTION_HEIGHT - 1; y += 1) {
    for (let x = 1; x < DETECTION_WIDTH - 1; x += 1) {
      const pixel = y * DETECTION_WIDTH + x;
      const center = luminance[pixel];
      if (center < MIN_OBJECT_LUMINANCE || center > MAX_OBJECT_LUMINANCE) {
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
      let foregroundCount = 0;
      let edgeCount = 0;
      let edgeStrength = 0;
      for (
        let y = row * CELL_SIZE;
        y < Math.min(DETECTION_HEIGHT, (row + 1) * CELL_SIZE);
        y += 1
      ) {
        for (
          let x = column * CELL_SIZE;
          x < Math.min(DETECTION_WIDTH, (column + 1) * CELL_SIZE);
          x += 1
        ) {
          const pixel = y * DETECTION_WIDTH + x;
          if (foregroundMask[pixel] === 1) foregroundCount += 1;
          if (edgeMask[pixel] === 1 && foregroundMask[pixel] === 1) {
            edgeCount += 1;
            edgeStrength += edgeStrengths[pixel];
          }
        }
      }
      const cell = row * columns + column;
      if (foregroundCount >= 2 && edgeCount >= 1) {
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
    let score = 0;
    let cellCount = 0;
    const componentCells: number[] = [];
    while (queue.length > 0) {
      const current = queue.pop();
      if (current === undefined) break;
      componentCells.push(current);
      const column = current % columns;
      const row = Math.floor(current / columns);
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
    const foregroundX: number[] = [];
    const foregroundY: number[] = [];
    for (const componentCell of componentCells) {
      const column = componentCell % columns;
      const row = Math.floor(componentCell / columns);
      for (
        let y = row * CELL_SIZE;
        y < Math.min(DETECTION_HEIGHT, (row + 1) * CELL_SIZE);
        y += 1
      ) {
        for (
          let x = column * CELL_SIZE;
          x < Math.min(DETECTION_WIDTH, (column + 1) * CELL_SIZE);
          x += 1
        ) {
          if (foregroundMask[y * DETECTION_WIDTH + x] === 1) {
            foregroundX.push(x);
            foregroundY.push(y);
          }
        }
      }
    }
    if (foregroundX.length / pixelCount < MIN_FOREGROUND_AREA) continue;
    foregroundX.sort((a, b) => a - b);
    foregroundY.sort((a, b) => a - b);
    const minX = foregroundX[Math.floor((foregroundX.length - 1) * 0.15)];
    const minY = foregroundY[Math.floor((foregroundY.length - 1) * 0.15)];
    const maxX = foregroundX[Math.floor((foregroundX.length - 1) * 0.85)];
    const maxY = foregroundY[Math.floor((foregroundY.length - 1) * 0.85)];
    regions.push({
      minX: (minX * FRAME_WIDTH) / DETECTION_WIDTH,
      minY: (minY * FRAME_HEIGHT) / DETECTION_HEIGHT,
      maxX: ((maxX + 1) * FRAME_WIDTH) / DETECTION_WIDTH,
      maxY: ((maxY + 1) * FRAME_HEIGHT) / DETECTION_HEIGHT,
      score: score / cellCount,
    });
  }

  const centerX = FRAME_WIDTH / 2;
  const centerY = FRAME_HEIGHT / 2;
  const frameDiagonal = Math.hypot(centerX, centerY);
  regions.sort((a, b) => {
    const lockScore = (region: DetectionRegion) => {
      const width = region.maxX - region.minX;
      const height = region.maxY - region.minY;
      const area = (width * height) / (FRAME_WIDTH * FRAME_HEIGHT);
      const distanceFromCenter =
        Math.hypot(
          (region.minX + region.maxX) / 2 - centerX,
          (region.minY + region.maxY) / 2 - centerY,
        ) / frameDiagonal;
      return area * 0.65 + (1 - distanceFromCenter) * 0.35;
    };
    return lockScore(b) - lockScore(a);
  });
  return {
    luminance,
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
  region: DetectionRegion | null,
  label: string,
) {
  context.save();
  context.strokeStyle = "#39ff14";
  context.fillStyle = "#39ff14";
  context.lineWidth = 2;
  context.shadowColor = "#39ff14";
  context.shadowBlur = 4;
  context.font = "bold 10px monospace";
  if (region) {
    const width = region.maxX - region.minX;
    const height = region.maxY - region.minY;
    const cornerLength = Math.max(8, Math.min(20, width * 0.22, height * 0.22));
    context.beginPath();
    context.moveTo(region.minX, region.minY + cornerLength);
    context.lineTo(region.minX, region.minY);
    context.lineTo(region.minX + cornerLength, region.minY);
    context.moveTo(region.maxX - cornerLength, region.minY);
    context.lineTo(region.maxX, region.minY);
    context.lineTo(region.maxX, region.minY + cornerLength);
    context.moveTo(region.maxX, region.maxY - cornerLength);
    context.lineTo(region.maxX, region.maxY);
    context.lineTo(region.maxX - cornerLength, region.maxY);
    context.moveTo(region.minX + cornerLength, region.maxY);
    context.lineTo(region.minX, region.maxY);
    context.lineTo(region.minX, region.maxY - cornerLength);
    context.stroke();
    context.shadowBlur = 0;
    const badgeWidth = context.measureText(label).width + 10;
    const badgeX = Math.max(
      4,
      Math.min(region.minX, FRAME_WIDTH - badgeWidth - 4),
    );
    const badgeY = Math.max(4, region.minY - 20);
    context.fillStyle = "rgba(4, 18, 19, 0.78)";
    context.fillRect(badgeX, badgeY, badgeWidth, 16);
    context.strokeStyle = "rgba(57, 255, 20, 0.55)";
    context.lineWidth = 1;
    context.strokeRect(badgeX, badgeY, badgeWidth, 16);
    context.fillStyle = "#baffae";
    context.fillText(label, badgeX + 5, badgeY + 11);
  } else {
    context.shadowBlur = 0;
    context.fillStyle = "rgba(4, 18, 19, 0.78)";
    context.fillRect(12, 12, 206, 22);
    context.fillStyle = "#9fffe0";
    context.fillText("SCANNING CORRIDOR • CLEAR", 20, 27);
  }
  context.restore();
}

function drawHighwayScene(context: CanvasRenderingContext2D) {
  const sky = context.createLinearGradient(0, 0, 0, FRAME_HEIGHT);
  sky.addColorStop(0, "#07131c");
  sky.addColorStop(0.58, "#273943");
  sky.addColorStop(1, "#10191c");
  context.fillStyle = sky;
  context.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);

  context.fillStyle = "#33423c";
  context.beginPath();
  context.moveTo(0, 195);
  context.lineTo(110, 142);
  context.lineTo(238, 193);
  context.lineTo(365, 150);
  context.lineTo(520, 195);
  context.lineTo(FRAME_WIDTH, 160);
  context.lineTo(FRAME_WIDTH, 240);
  context.lineTo(0, 240);
  context.fill();

  const road = context.createLinearGradient(0, 190, 0, FRAME_HEIGHT);
  road.addColorStop(0, "#303b3e");
  road.addColorStop(1, "#080d10");
  context.fillStyle = road;
  context.beginPath();
  context.moveTo(226, 190);
  context.lineTo(418, 190);
  context.lineTo(FRAME_WIDTH, FRAME_HEIGHT);
  context.lineTo(0, FRAME_HEIGHT);
  context.closePath();
  context.fill();

  context.strokeStyle = "rgba(215, 229, 218, 0.72)";
  context.lineWidth = 2;
  for (const laneX of [294, 360, 426]) {
    context.beginPath();
    context.moveTo(320 + (laneX - 360) * 0.34, 196);
    context.lineTo(laneX, FRAME_HEIGHT);
    context.stroke();
  }
  context.strokeStyle = "#e3c86b";
  context.lineWidth = 4;
  context.setLineDash([18, 13]);
  context.beginPath();
  context.moveTo(320, 198);
  context.lineTo(320, FRAME_HEIGHT);
  context.stroke();
  context.setLineDash([]);

  context.fillStyle = "#d3d9d4";
  context.fillRect(398, 145, 105, 68);
  context.fillStyle = "#aebbb7";
  context.fillRect(410, 132, 74, 20);
  context.fillStyle = "#29343a";
  context.fillRect(421, 139, 23, 16);
  context.fillRect(451, 139, 23, 16);
  context.fillStyle = "#111a1e";
  context.fillRect(410, 202, 25, 16);
  context.fillRect(469, 202, 25, 16);
  context.fillStyle = "#f3ca63";
  context.fillRect(398, 184, 7, 8);
  context.fillRect(496, 184, 7, 8);

  context.fillStyle = "#d0a64f";
  context.beginPath();
  context.moveTo(60, 275);
  context.lineTo(205, 258);
  context.lineTo(212, 286);
  context.lineTo(66, 306);
  context.closePath();
  context.fill();
  context.strokeStyle = "#263033";
  context.lineWidth = 6;
  for (let x = 82; x < 203; x += 32) {
    context.beginPath();
    context.moveTo(x, 271 - (x - 60) * 0.12);
    context.lineTo(x + 11, 298 - (x - 60) * 0.12);
    context.stroke();
  }

  context.fillStyle = "rgba(224, 239, 239, 0.55)";
  context.beginPath();
  context.ellipse(315, 195, 220, 22, 0, 0, Math.PI * 2);
  context.fill();
}

function regionsMatch(first: DetectionRegion, second: DetectionRegion) {
  const firstWidth = first.maxX - first.minX;
  const firstHeight = first.maxY - first.minY;
  const secondWidth = second.maxX - second.minX;
  const secondHeight = second.maxY - second.minY;
  const firstCenterX = (first.minX + first.maxX) / 2;
  const firstCenterY = (first.minY + first.maxY) / 2;
  const secondCenterX = (second.minX + second.maxX) / 2;
  const secondCenterY = (second.minY + second.maxY) / 2;
  return (
    Math.abs(firstCenterX - secondCenterX) <= BOX_POSITION_TOLERANCE &&
    Math.abs(firstCenterY - secondCenterY) <= BOX_POSITION_TOLERANCE &&
    Math.abs(firstWidth - secondWidth) <=
      Math.max(BOX_POSITION_TOLERANCE, firstWidth * BOX_SIZE_TOLERANCE) &&
    Math.abs(firstHeight - secondHeight) <=
      Math.max(BOX_POSITION_TOLERANCE, firstHeight * BOX_SIZE_TOLERANCE)
  );
}

function interpolateRegion(
  previous: DetectionRegion,
  target: DetectionRegion,
  progress: number,
): DetectionRegion {
  const easedProgress = progress * progress * (3 - 2 * progress);
  const previousWidth = previous.maxX - previous.minX;
  const previousHeight = previous.maxY - previous.minY;
  const targetWidth = target.maxX - target.minX;
  const targetHeight = target.maxY - target.minY;
  const minX =
    previous.minX * (1 - easedProgress) + target.minX * easedProgress;
  const minY =
    previous.minY * (1 - easedProgress) + target.minY * easedProgress;
  const width =
    previousWidth * (1 - easedProgress) + targetWidth * easedProgress;
  const height =
    previousHeight * (1 - easedProgress) + targetHeight * easedProgress;
  return {
    minX,
    minY,
    maxX: minX + width,
    maxY: minY + height,
    score: target.score,
  };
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
  const [feedMode, setFeedMode] = useState<FeedMode>("offline");
  const cameraActive = feedMode !== "offline";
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
  const backgroundBaselineRef = useRef<Uint8Array | null>(null);
  const recalibrateBaselineRef = useRef(false);
  const lockedRegionRef = useRef<DetectionRegion | null>(null);
  const candidateRegionRef = useRef<DetectionRegion | null>(null);
  const candidateSinceRef = useRef<number | null>(null);
  const missingSinceRef = useRef<number | null>(null);
  const boxTransitionRef = useRef<{
    from: DetectionRegion | null;
    to: DetectionRegion;
    startedAt: number;
  } | null>(null);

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
    if (feedMode !== "webcam" || !video || !streamRef.current) return;
    video.srcObject = streamRef.current;
    void video.play().catch((error: unknown) => {
      const message =
        error instanceof Error
          ? error.message
          : "The webcam feed could not start.";
      setCameraError(message);
      toast.error("Webcam preview could not start.", { description: message });
    });
  }, [feedMode]);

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
    const demoCanvas = document.createElement("canvas");
    demoCanvas.width = FRAME_WIDTH;
    demoCanvas.height = FRAME_HEIGHT;
    const demoContext = demoCanvas.getContext("2d");
    const detectionContext = detectionCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    const edgeContext = edgeCanvas.getContext("2d");
    if (
      !rawContext ||
      !enhancedContext ||
      !detectionContext ||
      !edgeContext ||
      !demoContext
    ) {
      setCameraError("The camera-processing canvas could not initialize.");
      return;
    }
    const sourceContext = rawContext;
    const outputContext = enhancedContext;
    const detectorContext = detectionContext;
    const contourContext = edgeContext;
    const sceneContext = demoContext;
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
        feedMode === "webcam" &&
        (!video ||
          video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
          video.videoWidth === 0)
      ) {
        frameRef.current = requestAnimationFrame(renderFrame);
        return;
      }

      const renderWidth =
        feedMode === "webcam" && video ? video.videoWidth || 1280 : FRAME_WIDTH;
      const renderHeight =
        feedMode === "webcam" && video
          ? video.videoHeight || 720
          : FRAME_HEIGHT;
      if (
        rawCanvas &&
        (rawCanvas.width !== renderWidth || rawCanvas.height !== renderHeight)
      ) {
        rawCanvas.width = renderWidth;
        rawCanvas.height = renderHeight;
      }
      if (
        enhancedCanvas &&
        (enhancedCanvas.width !== renderWidth ||
          enhancedCanvas.height !== renderHeight)
      ) {
        enhancedCanvas.width = renderWidth;
        enhancedCanvas.height = renderHeight;
      }
      const scaleX = renderWidth / FRAME_WIDTH;
      const scaleY = renderHeight / FRAME_HEIGHT;
      sourceContext.setTransform(1, 0, 0, 1, 0, 0);
      outputContext.setTransform(1, 0, 0, 1, 0, 0);
      sourceContext.imageSmoothingEnabled = true;
      sourceContext.imageSmoothingQuality = "high";
      outputContext.imageSmoothingEnabled = true;
      outputContext.imageSmoothingQuality = "high";

      if (feedMode === "demo") {
        sceneContext.clearRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
        drawHighwayScene(sceneContext);
        sourceContext.clearRect(0, 0, renderWidth, renderHeight);
        sourceContext.drawImage(demoCanvas, 0, 0, renderWidth, renderHeight);
        drawFogOverlay(sourceContext, 86);
        outputContext.clearRect(0, 0, renderWidth, renderHeight);
        outputContext.filter = "grayscale(100%) contrast(195%) brightness(84%)";
        outputContext.drawImage(demoCanvas, 0, 0, renderWidth, renderHeight);
        outputContext.filter = "none";
        detectorContext.clearRect(0, 0, DETECTION_WIDTH, DETECTION_HEIGHT);
        detectorContext.drawImage(
          demoCanvas,
          0,
          0,
          DETECTION_WIDTH,
          DETECTION_HEIGHT,
        );
      } else if (video) {
        sourceContext.filter = "none";
        sourceContext.drawImage(video, 0, 0, renderWidth, renderHeight);
        drawFogOverlay(sourceContext, fogPercent);

        outputContext.filter = getEnhancementFilter(dehazeStrength);
        outputContext.drawImage(video, 0, 0, renderWidth, renderHeight);
        outputContext.filter = "none";

        detectorContext.drawImage(
          video,
          0,
          0,
          DETECTION_WIDTH,
          DETECTION_HEIGHT,
        );
      }

      outputContext.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      const recaptureBackground =
        feedMode === "webcam" &&
        (backgroundBaselineRef.current === null ||
          recalibrateBaselineRef.current);
      const detection = findForegroundRegions(
        detectorContext,
        feedMode === "demo" ? null : backgroundBaselineRef.current,
      );
      if (recaptureBackground) {
        backgroundBaselineRef.current = detection.luminance;
        recalibrateBaselineRef.current = false;
        detection.regions = [];
        lockedRegionRef.current = null;
        candidateRegionRef.current = null;
        candidateSinceRef.current = null;
        missingSinceRef.current = null;
        boxTransitionRef.current = null;
      }
      drawEdgeContours(
        outputContext,
        contourContext,
        edgeCanvas,
        edgeImage,
        detection.edgeMask,
      );
      let lockLabel = "LOCKED • VERIFIED";
      let target: DetectionRegion | undefined;
      if (feedMode === "demo") {
        target = {
          minX: 386,
          minY: 126,
          maxX: 516,
          maxY: 236,
          score: 1,
        };
      } else {
        target = detection.regions[0];
      }

      const lockedRegion = lockedRegionRef.current;
      if (target) {
        missingSinceRef.current = null;
        if (lockedRegion && regionsMatch(target, lockedRegion)) {
          candidateRegionRef.current = null;
          candidateSinceRef.current = null;
        } else {
          const candidate = candidateRegionRef.current;
          if (!candidate || !regionsMatch(target, candidate)) {
            candidateRegionRef.current = target;
            candidateSinceRef.current = time;
          } else if (
            candidateSinceRef.current !== null &&
            time - candidateSinceRef.current >= BOX_CONFIRMATION_MS
          ) {
            const confirmedRegion = candidateRegionRef.current;
            if (confirmedRegion) {
              boxTransitionRef.current = {
                from: lockedRegionRef.current,
                to: confirmedRegion,
                startedAt: time,
              };
              lockedRegionRef.current = confirmedRegion;
              candidateRegionRef.current = null;
              candidateSinceRef.current = null;
            }
          }
        }
      } else {
        candidateRegionRef.current = null;
        candidateSinceRef.current = null;
        if (lockedRegionRef.current) {
          missingSinceRef.current ??= time;
          if (time - missingSinceRef.current >= BOX_CONFIRMATION_MS) {
            lockedRegionRef.current = null;
            missingSinceRef.current = null;
            boxTransitionRef.current = null;
          }
        } else {
          missingSinceRef.current = null;
        }
      }

      let displayedRegion = lockedRegionRef.current;
      const transition = boxTransitionRef.current;
      if (transition?.from) {
        const progress = (time - transition.startedAt) / BOX_TRANSITION_MS;
        if (progress >= 1) {
          boxTransitionRef.current = null;
        } else {
          displayedRegion = interpolateRegion(
            transition.from,
            transition.to,
            Math.max(0, progress),
          );
        }
      } else if (
        transition &&
        time - transition.startedAt >= BOX_TRANSITION_MS
      ) {
        boxTransitionRef.current = null;
      }
      drawObjectBoundingBox(outputContext, displayedRegion, lockLabel);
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
  }, [cameraActive, dehazeStrength, feedMode, fogPercent]);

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
      setCameraError(
        "Webcam access requires HTTPS or localhost and a supported browser.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
      streamRef.current = stream;
      backgroundBaselineRef.current = null;
      recalibrateBaselineRef.current = false;
      lockedRegionRef.current = null;
      candidateRegionRef.current = null;
      candidateSinceRef.current = null;
      missingSinceRef.current = null;
      boxTransitionRef.current = null;
      setFeedMode("webcam");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Camera access was denied.";
      setCameraError(message);
      toast.error("Could not start the webcam preview.", {
        description: message,
      });
    }
  }

  function stopWebcam() {
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    backgroundBaselineRef.current = null;
    lockedRegionRef.current = null;
    candidateRegionRef.current = null;
    candidateSinceRef.current = null;
    missingSinceRef.current = null;
    boxTransitionRef.current = null;
    setFeedMode("offline");
  }

  function startHighwayDemo() {
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    backgroundBaselineRef.current = null;
    lockedRegionRef.current = null;
    candidateRegionRef.current = null;
    candidateSinceRef.current = null;
    missingSinceRef.current = null;
    boxTransitionRef.current = null;
    setFogPercent(86);
    setCameraError(null);
    setFeedMode("demo");
  }

  function recalibrateBackground() {
    if (feedMode !== "webcam") return;
    recalibrateBaselineRef.current = true;
    toast.info("Background recalibration started", {
      description: "Keep the camera view clear for a moment.",
    });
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
            Live Webcam Vision
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Corridor Fog &amp; Glare Vision
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            Browser-side image enhancement preview from your webcam. Point a
            phone flashlight at the camera to observe actual highlight handling.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded border border-emerald-400/20 bg-emerald-400/5 px-3 py-2">
          <Signal size={13} className="text-emerald-300" />
          <span className="text-[9px] font-bold tracking-wider text-emerald-200">
            LOCAL EDGE PREVIEW
          </span>
        </div>
      </header>

      <section
        className="glass-card overflow-hidden"
        data-ocid="fog_glare.camera"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Raw Webcam / InfraOS Edge Enhancement
            </h2>
            <p className="mt-0.5 text-[9px] text-gray-500">
              Original video on both halves · local monochrome AI preview ·
              video remains in this browser
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void startWebcam()}
              disabled={feedMode === "webcam"}
              className="btn-primary inline-flex min-h-10 items-center gap-2 px-3 text-xs disabled:opacity-50"
              data-ocid="fog_glare.webcam.start"
            >
              <Camera size={13} />
              Live Webcam
            </button>
            <button
              type="button"
              onClick={() =>
                feedMode === "demo" ? stopWebcam() : startHighwayDemo()
              }
              aria-pressed={feedMode === "demo"}
              className={`btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs ${
                feedMode === "demo"
                  ? "border-emerald-400/40 text-emerald-200"
                  : ""
              }`}
              data-ocid="fog_glare.demo.toggle"
            >
              <Signal size={13} />
              NCR Highway Fog Feed
            </button>
            {cameraActive && (
              <button
                type="button"
                onClick={stopWebcam}
                className="btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
              >
                <EyeOff size={13} />
                Stop {feedMode === "demo" ? "demo" : "webcam"}
              </button>
            )}
            {feedMode === "webcam" && (
              <button
                type="button"
                onClick={recalibrateBackground}
                className="btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
                data-ocid="fog_glare.background.recalibrate"
              >
                Recalibrate Background
              </button>
            )}
          </div>
        </div>

        <div className="p-3">
          <div className="relative aspect-video overflow-hidden rounded-lg border border-white/10 bg-[#11181D]">
            <canvas
              ref={rawCanvasRef}
              width={1280}
              height={720}
              aria-label="Raw webcam feed with simulated fog"
              className="absolute inset-0 h-full w-full object-cover"
              style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
            />
            <canvas
              ref={enhancedCanvasRef}
              width={1280}
              height={720}
              aria-label="Dehazed webcam feed with neon Sobel edge contours and detected object"
              className="absolute inset-0 h-full w-full object-cover"
              style={{ clipPath: `inset(0 0 0 ${splitPercent}%)` }}
            />
            <video ref={videoRef} className="hidden" muted playsInline />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#11181D] text-center">
                <EyeOff size={24} className="text-gray-400" />
                <p className="text-xs font-semibold text-gray-200">
                  Webcam preview offline
                </p>
                <p className="max-w-sm text-[9px] text-gray-400">
                  Start the camera and grant permission to process a live feed.
                </p>
              </div>
            )}
            <div className="pointer-events-none absolute left-2 top-2 z-10 rounded border border-white/10 bg-black/75 px-2 py-1">
              <p className="text-[8px] font-bold tracking-widest text-white">
                {feedMode === "demo"
                  ? "NCR EXPRESSWAY SAMPLE · DENSE FOG"
                  : "RAW GANTRY CAMERA — FOG & GLARE"}
              </p>
            </div>
            <div className="pointer-events-none absolute right-2 top-2 z-10 rounded border border-emerald-300/30 bg-black/75 px-2 py-1 text-right">
              <p className="text-[8px] font-bold tracking-widest text-emerald-200">
                {feedMode === "demo"
                  ? "DEHAZED NIGHT VISION · DEMO"
                  : "INFRAOS EDGE AI — DEHAZED & GLARE-SUPPRESSED"}
              </p>
            </div>
            {feedMode === "demo" && (
              <>
                <div className="pointer-events-none absolute bottom-3 left-2 z-10 rounded border border-white/20 bg-white/80 px-2 py-1">
                  <p className="text-[9px] font-bold tracking-wide text-slate-900">
                    VISIBILITY: 14m
                  </p>
                </div>
                <div className="pointer-events-none absolute bottom-3 right-2 z-10 rounded border border-emerald-300/40 bg-black/80 px-2 py-1">
                  <p className="text-[9px] font-bold tracking-wide text-emerald-200">
                    STALLED VEHICLE · 142m AHEAD · VMS ALERT SENT
                  </p>
                </div>
              </>
            )}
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
                AI enhancement <span>{dehazeStrength}%</span>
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
                aria-label="Dehaze and glare suppression strength"
              />
            </label>
          </div>
          {cameraError && (
            <p role="alert" className="mt-2 text-xs text-red-300">
              {cameraError}
            </p>
          )}
        </div>

        <div className="grid gap-3 border-t border-border/40 p-3 sm:grid-cols-3">
          <div className="rounded border border-cyan-300/15 bg-cyan-400/5 p-3">
            <p className="text-[9px] font-bold uppercase text-gray-400">
              Live contrast span
            </p>
            <p className="mt-1 text-xl font-bold text-white">
              {cameraActive ? `${rawContrast}/255` : "—"}
            </p>
          </div>
          <div className="rounded border border-emerald-300/15 bg-emerald-400/5 p-3">
            <p className="text-[9px] font-bold uppercase text-gray-400">
              Image processing
            </p>
            <p className="mt-1 text-sm font-bold text-emerald-200">
              {cameraActive
                ? "GPU canvas filters · foreground boxes"
                : "Camera offline"}
            </p>
          </div>
          <div className="rounded border border-amber-300/15 bg-amber-400/5 p-3">
            <p className="text-[9px] font-bold uppercase text-gray-400">
              Sensor note
            </p>
            <p className="mt-1 text-[10px] text-amber-100">
              Torch glare is captured optically; preview is not certified driver
              assistance.
            </p>
          </div>
        </div>
      </section>

      <section className="glass-card flex flex-wrap items-center justify-between gap-4 border border-amber-300/15 p-4">
        <div className="flex items-start gap-3">
          <Siren size={17} className="mt-1 text-amber-200" />
          <div>
            <h2 className="text-sm font-bold text-white">
              Escalate Corridor Blackspot
            </h2>
            <p className="mt-1 text-[10px] text-gray-400">
              Sends a manual-review incident to Risk Hub. It does not activate
              roadway equipment.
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
