import {
  Activity,
  AlertTriangle,
  Bell,
  Camera,
  Check,
  Clock,
  Info,
  Lock,
  Unlock,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Slider } from "../components/ui/slider";
import { useRiskAlerts } from "../context/RiskAlertContext";

const SAMPLE_WIDTH = 320;
const SAMPLE_HEIGHT = 180;
const TARGET_LEFT = SAMPLE_WIDTH / 4;
const TARGET_TOP = SAMPLE_HEIGHT / 4;
const TARGET_WIDTH = SAMPLE_WIDTH / 2;
const TARGET_HEIGHT = SAMPLE_HEIGHT / 2;
const MIN_PIXEL_THRESHOLD = 8;
const MAX_PIXEL_THRESHOLD = 35;
const NOISE_CALIBRATION_MS = 1000;
const REFERENCE_SETTLE_MS = 3000;

interface ImageFeatures {
  luminance: Uint8Array;
  gradientX: Int16Array;
  gradientY: Int16Array;
}

interface SafetyAlert {
  id: number;
  timestamp: string;
  changedArea: number;
  shiftProxy: number;
  reason: "movement" | "removal";
  acknowledged: boolean;
}

const ALARM_COOLDOWN_MS = 1800;
const MOVEMENT_SETTLE_MS = 800;

function drawCameraFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
) {
  const sourceAspect = video.videoWidth / video.videoHeight;
  const targetAspect = SAMPLE_WIDTH / SAMPLE_HEIGHT;

  if (sourceAspect > targetAspect) {
    const sourceWidth = video.videoHeight * targetAspect;
    context.drawImage(
      video,
      (video.videoWidth - sourceWidth) / 2,
      0,
      sourceWidth,
      video.videoHeight,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return;
  }

  const sourceHeight = video.videoWidth / targetAspect;
  context.drawImage(
    video,
    0,
    (video.videoHeight - sourceHeight) / 2,
    video.videoWidth,
    sourceHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );
}

function getImageFeatures(
  source: HTMLCanvasElement,
  blurredCanvas: HTMLCanvasElement,
): ImageFeatures {
  if (
    blurredCanvas.width !== SAMPLE_WIDTH ||
    blurredCanvas.height !== SAMPLE_HEIGHT
  ) {
    blurredCanvas.width = SAMPLE_WIDTH;
    blurredCanvas.height = SAMPLE_HEIGHT;
  }
  const context = blurredCanvas.getContext("2d", {
    willReadFrequently: true,
  });
  if (!context)
    throw new Error("Could not initialize the image comparison canvas.");

  context.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  context.filter = "blur(0.75px)";
  context.drawImage(source, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  context.filter = "none";

  const pixels = context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
  const luminance = new Uint8Array(SAMPLE_WIDTH * SAMPLE_HEIGHT);
  for (let pixel = 0; pixel < luminance.length; pixel += 1) {
    const offset = pixel * 4;
    luminance[pixel] = Math.round(
      pixels[offset] * 0.299 +
        pixels[offset + 1] * 0.587 +
        pixels[offset + 2] * 0.114,
    );
  }

  const gradientX = new Int16Array(luminance.length);
  const gradientY = new Int16Array(luminance.length);
  for (let y = 1; y < SAMPLE_HEIGHT - 1; y += 1) {
    for (let x = 1; x < SAMPLE_WIDTH - 1; x += 1) {
      const pixel = y * SAMPLE_WIDTH + x;
      gradientX[pixel] = Math.round(
        (luminance[pixel + 1] - luminance[pixel - 1]) / 2,
      );
      gradientY[pixel] = Math.round(
        (luminance[pixel + SAMPLE_WIDTH] - luminance[pixel - SAMPLE_WIDTH]) / 2,
      );
    }
  }
  return { luminance, gradientX, gradientY };
}

export default function LiveSafetyVisionPage() {
  const { addIncident } = useRiskAlerts();
  const videoRef = useRef<HTMLVideoElement>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement>(null);
  const heatmapCanvasRef = useRef<HTMLCanvasElement>(null);
  const blurredCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const referenceImageRef = useRef<ImageFeatures | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const referenceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );
  const calibrationIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );
  const calibrationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const audioContextRef = useRef<AudioContext | null>(null);
  const alarmGainRef = useRef<GainNode | null>(null);
  const lastAlarmAtRef = useRef(Number.NEGATIVE_INFINITY);
  const previousFrameRef = useRef<ImageFeatures | null>(null);
  const shakeArmedRef = useRef(true);
  const movementSettledAtRef = useRef<number | null>(null);
  const removalLatchedRef = useRef(false);
  const pendingAlarmRef = useRef<{
    area: number;
    proxy: number;
    reason: "movement" | "removal";
  } | null>(null);
  const lastFrameTimeRef = useRef(0);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [alarmMuted, setAlarmMuted] = useState(false);
  const [sensitivityMm, setSensitivityMm] = useState(5);
  const [referenceLocked, setReferenceLocked] = useState(false);
  const [stabilizationCountdown, setStabilizationCountdown] = useState<
    number | null
  >(null);
  const [noiseCalibrationRunning, setNoiseCalibrationRunning] = useState(false);
  const [noiseCalibrationError, setNoiseCalibrationError] = useState<
    string | null
  >(null);
  const [noiseBaseline, setNoiseBaseline] = useState<number | null>(null);
  const [stability, setStability] = useState(100);
  const [changedArea, setChangedArea] = useState(0);
  const [shiftProxy, setShiftProxy] = useState(0);
  const [aboveThreshold, setAboveThreshold] = useState(false);
  const [objectRemoved, setObjectRemoved] = useState(false);
  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);

  const cameraActive = stream !== null;
  const sliderPixelThreshold =
    MIN_PIXEL_THRESHOLD +
    ((sensitivityMm - 1) / 9) * (MAX_PIXEL_THRESHOLD - MIN_PIXEL_THRESHOLD);
  const effectivePixelThreshold = Math.max(
    sliderPixelThreshold,
    noiseBaseline ?? 0,
  );

  useEffect(() => {
    if (!stream) return;
    const video = videoRef.current;
    if (!video) return;

    video.srcObject = stream;
    void video.play().catch((error: unknown) => {
      setCameraError(
        error instanceof Error
          ? error.message
          : "The webcam feed could not start.",
      );
    });

    return () => {
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    };
  }, [stream]);

  useEffect(
    () => () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      if (referenceTimeoutRef.current !== null) {
        clearTimeout(referenceTimeoutRef.current);
      }
      if (countdownIntervalRef.current !== null) {
        clearInterval(countdownIntervalRef.current);
      }
      if (calibrationIntervalRef.current !== null) {
        clearInterval(calibrationIntervalRef.current);
      }
      if (calibrationTimeoutRef.current !== null) {
        clearTimeout(calibrationTimeoutRef.current);
      }
      if (audioContextRef.current) {
        void audioContextRef.current.close();
      }
    },
    [],
  );

  const playAlarm = useCallback(async () => {
    if (alarmMuted) return;
    const audioContext = audioContextRef.current;
    if (!audioContext) {
      setAudioError(
        "Alarm audio is unavailable. Check your browser audio settings.",
      );
      return;
    }

    try {
      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }
      if (audioContext.state !== "running") {
        throw new Error("The alarm audio context is not running.");
      }
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const now = audioContext.currentTime;
      oscillator.type = "sawtooth";
      oscillator.frequency.setValueAtTime(880, now);
      oscillator.frequency.setValueAtTime(1180, now + 0.24);
      oscillator.frequency.setValueAtTime(880, now + 0.48);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.85, now + 0.02);
      gain.gain.setValueAtTime(0.85, now + 0.68);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.76);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      alarmGainRef.current = gain;
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
        if (alarmGainRef.current === gain) alarmGainRef.current = null;
      };
      oscillator.start(now);
      oscillator.stop(now + 0.77);
    } catch (error) {
      setAudioError(
        error instanceof Error
          ? error.message
          : "The alarm sound could not play.",
      );
    }
  }, [alarmMuted]);

  const recordAlert = useCallback(
    (
      area: number,
      proxy: number,
      source: "webcam" | "simulation",
      reason: "movement" | "removal" = "movement",
    ) => {
      let snapshot: string | null = null;
      try {
        snapshot =
          sampleCanvasRef.current?.toDataURL("image/jpeg", 0.6) ?? null;
      } catch (error) {
        setCameraError(
          error instanceof Error
            ? `Evidence snapshot unavailable: ${error.message}`
            : "Evidence snapshot unavailable.",
        );
      }

      const timestamp = new Date();
      const alert: SafetyAlert = {
        id: Date.now(),
        timestamp: timestamp.toLocaleString("en-IN", {
          dateStyle: "medium",
          timeStyle: "medium",
        }),
        changedArea: area,
        shiftProxy: proxy,
        reason,
        acknowledged: false,
      };
      setAlerts((current) => [alert, ...current].slice(0, 20));
      addIncident({
        id: `safety-${timestamp.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: timestamp.toISOString(),
        severity: "CRITICAL",
        severityScore: 100,
        measuredShiftMm: proxy,
        snapshot,
        project: "Delhi-Meerut Expressway Pkg-4",
        automatedAction: "Work Halted • Evacuation Siren Triggered",
        source,
      });
      toast.error(
        reason === "removal"
          ? "Critical: object removed / collapsed"
          : "Critical: structural movement detected",
        {
          description: `A ${area.toFixed(1)}% frame change was detected. Verify the scene in person.`,
        },
      );
      if (source === "webcam") void playAlarm();
    },
    [addIncident, playAlarm],
  );

  useEffect(() => {
    if (!cameraActive || !referenceLocked) return;

    const video = videoRef.current;
    const sampleCanvas = sampleCanvasRef.current;
    const heatmapCanvas = heatmapCanvasRef.current;
    const blurredCanvas =
      blurredCanvasRef.current ?? document.createElement("canvas");
    blurredCanvasRef.current = blurredCanvas;
    const reference = referenceImageRef.current;
    const sampleContext = sampleCanvas?.getContext("2d", {
      willReadFrequently: true,
    });
    const heatmapContext = heatmapCanvas?.getContext("2d");
    if (
      !video ||
      !sampleCanvas ||
      !heatmapCanvas ||
      !sampleContext ||
      !heatmapContext ||
      !reference
    ) {
      return;
    }

    const areaThreshold = 0.35 + (sensitivityMm - 1) * 0.25;

    const processFrame = (time: number) => {
      animationFrameRef.current = requestAnimationFrame(processFrame);
      if (
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        time - lastFrameTimeRef.current < 120
      ) {
        return;
      }
      lastFrameTimeRef.current = time;

      drawCameraFrame(video, sampleCanvas, sampleContext);
      let current: ImageFeatures;
      try {
        current = getImageFeatures(sampleCanvas, blurredCanvas);
      } catch (error) {
        setCameraError(
          error instanceof Error
            ? error.message
            : "Could not process the webcam image.",
        );
        return;
      }
      const heatmap = heatmapContext.createImageData(
        SAMPLE_WIDTH,
        SAMPLE_HEIGHT,
      );
      let changedPixels = 0;
      let frameChangedPixels = 0;
      const previous = previousFrameRef.current;

      for (let y = TARGET_TOP; y < TARGET_TOP + TARGET_HEIGHT; y += 1) {
        for (let x = TARGET_LEFT; x < TARGET_LEFT + TARGET_WIDTH; x += 1) {
          const pixel = y * SAMPLE_WIDTH + x;
          const difference = Math.max(
            Math.abs(current.luminance[pixel] - reference.luminance[pixel]),
            Math.abs(current.gradientX[pixel] - reference.gradientX[pixel]),
            Math.abs(current.gradientY[pixel] - reference.gradientY[pixel]),
          );
          if (
            previous &&
            Math.max(
              Math.abs(current.luminance[pixel] - previous.luminance[pixel]),
              Math.abs(current.gradientX[pixel] - previous.gradientX[pixel]),
              Math.abs(current.gradientY[pixel] - previous.gradientY[pixel]),
            ) > effectivePixelThreshold
          ) {
            frameChangedPixels += 1;
          }

          if (difference > effectivePixelThreshold) {
            changedPixels += 1;
            const offset = pixel * 4;
            const output =
              difference > effectivePixelThreshold + 4
                ? [255, 40, 20]
                : [255, 220, 0];
            heatmap.data[offset] = output[0];
            heatmap.data[offset + 1] = output[1];
            heatmap.data[offset + 2] = output[2];
            heatmap.data[offset + 3] = 170;
          }
        }
      }

      heatmapContext.putImageData(heatmap, 0, 0);
      const area = (changedPixels / (TARGET_WIDTH * TARGET_HEIGHT)) * 100;
      const frameDeltaArea =
        (frameChangedPixels / (TARGET_WIDTH * TARGET_HEIGHT)) * 100;
      const proxy = Math.min(10, (area / areaThreshold) * sensitivityMm);
      previousFrameRef.current = current;
      setChangedArea(area);
      setShiftProxy(proxy);
      setStability(Math.max(0, 100 - area));

      const objectIsRemoved = area > 45;
      const movementDetected = frameDeltaArea >= areaThreshold;
      setObjectRemoved(objectIsRemoved);
      setAboveThreshold(
        objectIsRemoved || area >= areaThreshold || movementDetected,
      );

      if (!objectIsRemoved) removalLatchedRef.current = false;
      let triggerReason: "movement" | "removal" | null = null;
      if (objectIsRemoved && !removalLatchedRef.current) {
        removalLatchedRef.current = true;
        triggerReason = "removal";
        shakeArmedRef.current = false;
        movementSettledAtRef.current = null;
      } else if (movementDetected && shakeArmedRef.current) {
        triggerReason = "movement";
        shakeArmedRef.current = false;
        movementSettledAtRef.current = null;
      }

      if (movementDetected) {
        movementSettledAtRef.current = null;
      } else if (!shakeArmedRef.current) {
        movementSettledAtRef.current ??= time;
        if (time - movementSettledAtRef.current >= MOVEMENT_SETTLE_MS) {
          shakeArmedRef.current = true;
          movementSettledAtRef.current = null;
        }
      }

      if (triggerReason) {
        const pending = pendingAlarmRef.current;
        if (!pending || triggerReason === "removal") {
          pendingAlarmRef.current = { area, proxy, reason: triggerReason };
        }
      }
      const pendingAlarm = pendingAlarmRef.current;
      if (pendingAlarm && time - lastAlarmAtRef.current >= ALARM_COOLDOWN_MS) {
        lastAlarmAtRef.current = time;
        pendingAlarmRef.current = null;
        recordAlert(
          pendingAlarm.area,
          pendingAlarm.proxy,
          "webcam",
          pendingAlarm.reason,
        );
      }
    };

    animationFrameRef.current = requestAnimationFrame(processFrame);
    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [
    cameraActive,
    effectivePixelThreshold,
    recordAlert,
    referenceLocked,
    sensitivityMm,
  ]);

  async function startCamera() {
    setCameraError(null);
    setAudioError(null);

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera access requires a secure context (HTTPS or localhost) and a supported browser.",
      );
      return;
    }

    if (typeof window.AudioContext === "undefined") {
      setAudioError(
        "Web Audio is not supported by this browser; audible alerts are unavailable.",
      );
    } else {
      try {
        let audioContext = audioContextRef.current;
        if (!audioContext || audioContext.state === "closed") {
          audioContext = new AudioContext();
          audioContextRef.current = audioContext;
        }
        if (audioContext.state === "suspended") await audioContext.resume();
      } catch (error) {
        setAudioError(
          error instanceof Error
            ? error.message
            : "Audio could not be enabled.",
        );
      }
    }

    try {
      const cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      setStream(cameraStream);
      setReferenceLocked(false);
      setStabilizationCountdown(null);
      referenceImageRef.current = null;
      setNoiseBaseline(null);
      setNoiseCalibrationError(null);
      previousFrameRef.current = null;
      shakeArmedRef.current = true;
      movementSettledAtRef.current = null;
      removalLatchedRef.current = false;
      pendingAlarmRef.current = null;
      lastAlarmAtRef.current = Number.NEGATIVE_INFINITY;
    } catch (error) {
      setCameraError(
        error instanceof Error
          ? error.message
          : "Camera access was denied or unavailable.",
      );
    }
  }

  function stopCamera() {
    if (referenceTimeoutRef.current !== null) {
      clearTimeout(referenceTimeoutRef.current);
      referenceTimeoutRef.current = null;
    }
    if (countdownIntervalRef.current !== null) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (calibrationIntervalRef.current !== null) {
      clearInterval(calibrationIntervalRef.current);
      calibrationIntervalRef.current = null;
    }
    if (calibrationTimeoutRef.current !== null) {
      clearTimeout(calibrationTimeoutRef.current);
      calibrationTimeoutRef.current = null;
    }
    setNoiseCalibrationRunning(false);
    setNoiseCalibrationError(null);
    setNoiseBaseline(null);
    setStabilizationCountdown(null);
    setStream(null);
    setReferenceLocked(false);
    referenceImageRef.current = null;
    previousFrameRef.current = null;
    shakeArmedRef.current = true;
    movementSettledAtRef.current = null;
    removalLatchedRef.current = false;
    pendingAlarmRef.current = null;
    lastAlarmAtRef.current = Number.NEGATIVE_INFINITY;
    setAboveThreshold(false);
    setObjectRemoved(false);
    setChangedArea(0);
    setShiftProxy(0);
    setStability(100);
    const context = heatmapCanvasRef.current?.getContext("2d");
    context?.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  }

  function calibrateStillNoise() {
    const video = videoRef.current;
    const canvas = sampleCanvasRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!video || !canvas || !context || video.videoWidth === 0) {
      setNoiseCalibrationError(
        "Wait for the camera feed to become ready before calibrating.",
      );
      return;
    }

    if (
      calibrationIntervalRef.current !== null ||
      calibrationTimeoutRef.current !== null
    ) {
      return;
    }

    const blurredCanvas =
      blurredCanvasRef.current ?? document.createElement("canvas");
    blurredCanvasRef.current = blurredCanvas;
    let previous: ImageFeatures | null = null;
    const differences: number[] = [];

    setNoiseCalibrationError(null);
    setNoiseCalibrationRunning(true);
    calibrationIntervalRef.current = setInterval(() => {
      try {
        if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
        drawCameraFrame(video, canvas, context);
        const current = getImageFeatures(canvas, blurredCanvas);

        if (previous) {
          for (
            let y = TARGET_TOP + 1;
            y < TARGET_TOP + TARGET_HEIGHT - 1;
            y += 1
          ) {
            for (
              let x = TARGET_LEFT + 1;
              x < TARGET_LEFT + TARGET_WIDTH - 1;
              x += 1
            ) {
              const pixel = y * SAMPLE_WIDTH + x;
              differences.push(
                Math.max(
                  Math.abs(
                    current.luminance[pixel] - previous.luminance[pixel],
                  ),
                  Math.abs(
                    current.gradientX[pixel] - previous.gradientX[pixel],
                  ),
                  Math.abs(
                    current.gradientY[pixel] - previous.gradientY[pixel],
                  ),
                ),
              );
            }
          }
        }
        previous = current;
      } catch (error) {
        setNoiseCalibrationError(
          error instanceof Error
            ? error.message
            : "Could not measure camera noise.",
        );
        if (calibrationIntervalRef.current !== null) {
          clearInterval(calibrationIntervalRef.current);
          calibrationIntervalRef.current = null;
        }
        if (calibrationTimeoutRef.current !== null) {
          clearTimeout(calibrationTimeoutRef.current);
          calibrationTimeoutRef.current = null;
        }
        setNoiseCalibrationRunning(false);
      }
    }, 100);

    calibrationTimeoutRef.current = setTimeout(() => {
      calibrationTimeoutRef.current = null;
      if (calibrationIntervalRef.current !== null) {
        clearInterval(calibrationIntervalRef.current);
        calibrationIntervalRef.current = null;
      }
      if (calibrationTimeoutRef.current !== null) {
        clearTimeout(calibrationTimeoutRef.current);
        calibrationTimeoutRef.current = null;
      }
      setNoiseCalibrationRunning(false);

      if (differences.length === 0) {
        setNoiseCalibrationError(
          "Not enough camera frames were available to calibrate noise.",
        );
        return;
      }

      differences.sort((a, b) => a - b);
      const percentileIndex = Math.floor((differences.length - 1) * 0.99);
      setNoiseBaseline(differences[percentileIndex] + 2);
    }, NOISE_CALIBRATION_MS + 100);
  }

  function toggleAlarmMute() {
    const nextMuted = !alarmMuted;
    const audioContext = audioContextRef.current;
    if (nextMuted && audioContext && alarmGainRef.current) {
      const now = audioContext.currentTime;
      alarmGainRef.current.gain.cancelScheduledValues(now);
      alarmGainRef.current.gain.setTargetAtTime(0.0001, now, 0.01);
    } else if (!nextMuted && audioContext?.state === "suspended") {
      void audioContext.resume().catch((error: unknown) => {
        setAudioError(
          error instanceof Error
            ? error.message
            : "The alarm audio could not resume.",
        );
      });
    }
    setAlarmMuted(nextMuted);
  }

  function lockReference() {
    const video = videoRef.current;
    const canvas = sampleCanvasRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!video || !canvas || !context || video.videoWidth === 0) {
      setCameraError(
        "Wait for the camera feed to become ready before locking a reference.",
      );
      return;
    }

    if (referenceTimeoutRef.current !== null) {
      clearTimeout(referenceTimeoutRef.current);
    }
    if (countdownIntervalRef.current !== null) {
      clearInterval(countdownIntervalRef.current);
    }

    setCameraError(null);
    setReferenceLocked(false);
    setStabilizationCountdown(3);
    const deadline = Date.now() + REFERENCE_SETTLE_MS;
    countdownIntervalRef.current = setInterval(() => {
      setStabilizationCountdown(
        Math.max(1, Math.ceil((deadline - Date.now()) / 1000)),
      );
    }, 100);
    referenceTimeoutRef.current = setTimeout(() => {
      referenceTimeoutRef.current = null;
      if (countdownIntervalRef.current !== null) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }

      try {
        if (video.videoWidth === 0) {
          throw new Error("The camera feed is no longer available.");
        }
        drawCameraFrame(video, canvas, context);
        const blurredCanvas =
          blurredCanvasRef.current ?? document.createElement("canvas");
        blurredCanvasRef.current = blurredCanvas;
        referenceImageRef.current = getImageFeatures(canvas, blurredCanvas);
        previousFrameRef.current = null;
        shakeArmedRef.current = true;
        movementSettledAtRef.current = null;
        removalLatchedRef.current = false;
        pendingAlarmRef.current = null;
        lastAlarmAtRef.current = Number.NEGATIVE_INFINITY;
        lastFrameTimeRef.current = 0;
        setAboveThreshold(false);
        setObjectRemoved(false);
        setChangedArea(0);
        setShiftProxy(0);
        setStability(100);
        setReferenceLocked(true);
      } catch (error) {
        setCameraError(
          error instanceof Error
            ? error.message
            : "Could not capture the reference image.",
        );
      } finally {
        setStabilizationCountdown(null);
      }
    }, REFERENCE_SETTLE_MS);
  }

  const ringColor = aboveThreshold ? "#FF4D4F" : "#00D4FF";

  return (
    <main
      className="min-h-full space-y-5 p-4 md:p-6"
      style={{ background: "#0A0C0F" }}
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs text-gray-500">
            <Activity size={13} className="text-primary" />
            SAFETY &amp; MONITORING
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Live Safety Vision
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            Camera-based visual-change monitor
          </p>
        </div>
        <span className="badge-warning">Experimental · Not safety-rated</span>
      </header>

      <div
        role="note"
        className="flex gap-3 rounded-lg border px-4 py-3 text-sm"
        style={{
          background: "rgba(255,179,0,0.07)",
          borderColor: "rgba(255,179,0,0.25)",
          color: "#E6C76A",
        }}
      >
        <Info size={18} className="mt-0.5 shrink-0" />
        <p>
          Pixel changes can be caused by lighting, camera movement, or
          vibration. This prototype cannot detect collapse or measure structural
          movement in millimeters. Do not use it for life-safety decisions.
        </p>
      </div>

      {aboveThreshold && (
        <div
          role="alert"
          className="flex animate-pulse items-center gap-3 rounded-lg border px-4 py-3 font-bold"
          style={{
            background: "rgba(255,61,0,0.16)",
            borderColor: "rgba(255,61,0,0.55)",
            color: "#FF7777",
          }}
        >
          <AlertTriangle size={20} />
          {objectRemoved
            ? "CRITICAL: OBJECT REMOVED / COLLAPSED"
            : "CRITICAL: STRUCTURAL MICRO-SHIFT"}
        </div>
      )}

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.8fr)]">
        <div className="glass-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 px-4 py-3">
            <div className="flex items-center gap-2">
              <Camera size={16} className="text-primary" />
              <h2 className="text-sm font-semibold text-white">
                Live webcam feed
              </h2>
            </div>
            <span className="flex items-center gap-2 text-xs text-gray-400">
              <span
                className={`h-2 w-2 rounded-full ${cameraActive ? "bg-green-400" : "bg-gray-600"}`}
              />
              {cameraActive ? "LIVE" : "CAMERA OFF"}
            </span>
          </div>

          <div className="relative aspect-video overflow-hidden bg-black">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              aria-label="Live webcam feed"
              className={`h-full w-full object-cover ${cameraActive ? "" : "hidden"}`}
            />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-gray-500">
                <VideoOff size={32} />
                <span className="text-sm">Camera feed is stopped</span>
              </div>
            )}
            <canvas
              ref={heatmapCanvasRef}
              width={SAMPLE_WIDTH}
              height={SAMPLE_HEIGHT}
              aria-label="Pixel difference heatmap overlay"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              style={{ imageRendering: "pixelated" }}
            />
            <canvas
              ref={sampleCanvasRef}
              width={SAMPLE_WIDTH}
              height={SAMPLE_HEIGHT}
              className="hidden"
            />
            {cameraActive && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/4 top-1/4 flex h-1/2 w-1/2 items-start justify-center border-2 border-dashed border-yellow-300/80"
              >
                <span className="-mt-5 rounded bg-black/75 px-2 py-0.5 text-[9px] font-semibold tracking-widest text-yellow-200">
                  ACTIVE STRUCTURAL ZONE
                </span>
              </div>
            )}
            {referenceLocked && (
              <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded bg-black/70 px-2 py-1 text-[10px] font-semibold tracking-wider text-primary">
                <Lock size={11} /> REFERENCE LOCKED
              </span>
            )}
            {stabilizationCountdown !== null && (
              <output className="absolute inset-0 flex items-center justify-center bg-black/45">
                <span className="rounded border border-yellow-300/50 bg-black/80 px-4 py-3 text-center font-mono text-sm font-bold tracking-wider text-yellow-200">
                  HOLD STILL · CAPTURING IN {stabilizationCountdown}
                </span>
              </output>
            )}
            {cameraActive && (
              <span className="absolute bottom-3 right-3 rounded bg-black/70 px-2 py-1 font-mono text-[10px] text-gray-300">
                CENTER 50% TARGET ZONE
              </span>
            )}
          </div>

          <div className="space-y-4 p-4">
            <div className="flex flex-wrap gap-2">
              {cameraActive ? (
                <>
                  <button
                    type="button"
                    onClick={lockReference}
                    disabled={
                      stabilizationCountdown !== null || noiseCalibrationRunning
                    }
                    className="btn-primary inline-flex min-h-11 items-center gap-2 px-4"
                  >
                    {stabilizationCountdown !== null ? (
                      <Activity size={15} className="animate-pulse" />
                    ) : referenceLocked ? (
                      <Unlock size={15} />
                    ) : (
                      <Lock size={15} />
                    )}
                    {stabilizationCountdown !== null
                      ? `Stabilizing · ${stabilizationCountdown}s`
                      : referenceLocked
                        ? "Relock Reference"
                        : "Lock Reference Structure"}
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="btn-secondary min-h-11 px-4"
                  >
                    Stop camera
                  </button>
                  <button
                    type="button"
                    onClick={calibrateStillNoise}
                    disabled={noiseCalibrationRunning}
                    className="btn-secondary inline-flex min-h-11 items-center gap-2 px-4"
                  >
                    {noiseCalibrationRunning ? (
                      <Activity size={15} className="animate-pulse" />
                    ) : (
                      <Check size={15} />
                    )}
                    {noiseCalibrationRunning
                      ? "Measuring noise…"
                      : "Calibrate Still Noise"}
                  </button>
                  <button
                    type="button"
                    aria-pressed={alarmMuted}
                    aria-label={alarmMuted ? "Unmute alarm" : "Mute alarm"}
                    onClick={toggleAlarmMute}
                    className="btn-secondary inline-flex min-h-11 items-center gap-2 px-4"
                  >
                    {alarmMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    Alarm {alarmMuted ? "Muted" : "On"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="btn-primary inline-flex min-h-11 items-center gap-2 px-4"
                  >
                    <Camera size={15} />
                    Start camera
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      recordAlert(12, Math.max(5, shiftProxy), "simulation")
                    }
                    className="btn-secondary inline-flex min-h-11 items-center gap-2 px-4"
                  >
                    <AlertTriangle size={15} />
                    Simulate critical alert
                  </button>
                </>
              )}
            </div>

            <div className="rounded-lg border border-border/60 bg-black/20 p-3">
              <div className="mb-3 flex items-center justify-between gap-3">
                <label
                  htmlFor="sensitivity"
                  className="text-sm font-medium text-gray-200"
                >
                  Sensitivity threshold
                </label>
                <span className="font-mono text-sm font-bold text-primary">
                  {sensitivityMm} mm* · {sliderPixelThreshold.toFixed(0)}/255
                </span>
              </div>
              <Slider
                id="sensitivity"
                aria-label="Sensitivity threshold in nominal millimeter settings"
                min={1}
                max={10}
                step={1}
                value={[sensitivityMm]}
                onValueChange={(value) => setSensitivityMm(value[0])}
              />
              <div className="mt-2 flex justify-between text-[10px] text-gray-500">
                <span>1 mm · more sensitive</span>
                <span>10 mm · less sensitive</span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-gray-500">
                *Nominal visual-sensitivity setting only. It is not a calibrated
                physical displacement threshold.
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-gray-500">
                Effective pixel / edge threshold:{" "}
                <span className="font-mono text-gray-300">
                  {effectivePixelThreshold.toFixed(0)}/255
                </span>
                {noiseBaseline !== null
                  ? ` · calibrated noise baseline ${noiseBaseline}/255`
                  : ""}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-gray-500">
                Calibrate with the scene still for one second. A measured noise
                floor can raise the effective threshold; it cannot guarantee a
                100% reading or distinguish camera noise from real motion.
              </p>
              {noiseCalibrationError && (
                <p role="alert" className="mt-2 text-xs text-red-300">
                  Calibration: {noiseCalibrationError}
                </p>
              )}
            </div>

            {cameraError && (
              <p role="alert" className="text-sm text-red-300">
                Camera: {cameraError}
              </p>
            )}
            {audioError && (
              <output className="text-sm text-amber-300">
                Alarm: {audioError}
              </output>
            )}
          </div>
        </div>

        <div className="space-y-5">
          <section className="glass-card p-4">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Live stability
              </h2>
              <Activity size={16} style={{ color: ringColor }} />
            </div>
            <div className="flex items-center gap-5">
              <div className="relative h-28 w-28 shrink-0">
                <svg
                  viewBox="0 0 100 100"
                  className="h-full w-full -rotate-90"
                  role="img"
                  aria-label="Visual stability gauge"
                >
                  <title>
                    {referenceLocked
                      ? `Visual stability ${stability.toFixed(1)} percent`
                      : "Visual stability unavailable until a reference is locked"}
                  </title>
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="8"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${referenceLocked ? (stability / 100) * 264 : 0} 264`}
                    style={{
                      transition:
                        "stroke-dasharray 180ms ease, stroke 180ms ease",
                    }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-xl font-bold text-white">
                    {referenceLocked ? `${stability.toFixed(1)}%` : "—"}
                  </span>
                  <span className="text-[9px] tracking-widest text-gray-500">
                    VISUAL
                  </span>
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-label">Status</p>
                <p
                  className="mt-1 text-sm font-bold"
                  style={{ color: aboveThreshold ? "#FF6B6B" : "#00E676" }}
                >
                  {objectRemoved
                    ? "CRITICAL: OBJECT REMOVED / COLLAPSED"
                    : aboveThreshold
                      ? "CRITICAL: STRUCTURAL MICRO-SHIFT"
                      : referenceLocked
                        ? "STABLE"
                        : "REFERENCE REQUIRED"}
                </p>
                <p className="mt-3 text-label">Changed frame area</p>
                <p className="mt-1 font-mono text-lg text-primary">
                  {changedArea.toFixed(2)}%
                </p>
              </div>
            </div>
            <div className="mt-4 border-t border-border/50 pt-3">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-label">Visual shift proxy</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-white">
                    {referenceLocked ? shiftProxy.toFixed(1) : "—"}{" "}
                    <span className="text-sm text-gray-400">mm*</span>
                  </p>
                </div>
                <p className="max-w-36 text-right text-[10px] leading-relaxed text-gray-500">
                  Relative image-change estimate; not a physical measurement.
                </p>
              </div>
            </div>
          </section>

          <section className="glass-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <Bell size={15} className="text-red-400" />
                <h2 className="text-sm font-semibold text-white">
                  Site Collapse Alerts
                </h2>
              </div>
              <span className="font-mono text-xs text-gray-500">
                {alerts.length.toString().padStart(2, "0")}
              </span>
            </div>
            <div className="max-h-80 divide-y divide-border/40 overflow-y-auto">
              {alerts.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                  <Check size={20} className="text-green-400" />
                  <p className="text-sm text-gray-300">
                    No visual-change alerts
                  </p>
                  <p className="text-xs text-gray-500">
                    Lock a reference to begin monitoring this camera view.
                  </p>
                </div>
              ) : (
                alerts.map((alert) => (
                  <article key={alert.id} className="flex gap-3 px-4 py-3">
                    <AlertTriangle
                      size={16}
                      className="mt-0.5 shrink-0 text-red-400"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="badge-critical">
                          {alert.acknowledged ? "ACKNOWLEDGED" : "ACTIVE"}
                        </span>
                        <span className="flex items-center gap-1 text-[10px] text-gray-500">
                          <Clock size={10} />
                          {alert.timestamp}
                        </span>
                      </div>
                      <p className="mt-2 text-xs font-medium text-gray-200">
                        {alert.reason === "removal"
                          ? "Object removed / collapsed"
                          : "Structural micro-shift"}
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-gray-500">
                        {alert.changedArea.toFixed(2)}% frame change ·{" "}
                        {alert.shiftProxy.toFixed(1)} mm* proxy
                      </p>
                      {!alert.acknowledged && (
                        <button
                          type="button"
                          className="mt-2 text-xs text-primary hover:underline"
                          onClick={() =>
                            setAlerts((current) =>
                              current.map((item) =>
                                item.id === alert.id
                                  ? { ...item, acknowledged: true }
                                  : item,
                              ),
                            )
                          }
                        >
                          Acknowledge
                        </button>
                      )}
                    </div>
                  </article>
                ))
              )}
            </div>
            {alerts.length > 0 && (
              <p className="border-t border-border/50 px-4 py-2 text-[10px] text-gray-500">
                Shared persistent feed · synced live with Risk Hub
              </p>
            )}
          </section>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-yellow-300" /> Difference
          detected
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-500" /> Strong pixel
          difference
        </span>
        <span className="flex items-center gap-1.5">
          <Lock size={11} /> Reference comparison active
        </span>
      </div>
    </main>
  );
}
