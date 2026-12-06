import {
  AudioLines,
  CheckCircle,
  Mic,
  MicOff,
  ShieldAlert,
  Waves,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRiskAlerts } from "../context/RiskAlertContext";

type TapKind = "solid" | "hollow" | "inconclusive";
type TapSource = "microphone" | "simulation";

type AcousticMetrics = {
  densityPct: number;
  centroidHz: number;
  peakHz: number;
  highLowRatio: number;
  lowBandPct: number;
  midBandPct: number;
  highBandPct: number;
  decayMs: number;
  qScore: number;
  velocityMps: number;
  concreteGrade: string;
};

type TapResult = AcousticMetrics & {
  id: string;
  timestamp: string;
  type: TapKind;
  source: TapSource;
};

type ImpactSample = { elapsedMs: number; rms: number };

type SpectralMetrics = Pick<
  AcousticMetrics,
  "centroidHz" | "peakHz" | "highLowRatio" | "lowBandPct" | "midBandPct" | "highBandPct"
>;

const FFT_SIZE = 4096;
const IMPACT_WINDOW_MS = 120;
const TAP_COOLDOWN_MS = 450;
const AMBIENT_CALIBRATION_MS = 1500;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function median(values: number[]) {
  if (values.length === 0) return 0.004;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function measureSpectrum(
  powerData: Float64Array<ArrayBuffer>,
  sampleRate: number,
): SpectralMetrics {
  const binHz = sampleRate / FFT_SIZE;
  let low = 0;
  let mid = 0;
  let high = 0;
  let weightedPower = 0;
  let totalPower = 0;
  let peakPower = 0;
  let peakHz = 0;

  for (let index = 1; index < powerData.length; index += 1) {
    const frequency = index * binHz;
    if (frequency < 120 || frequency > 6500) continue;
    const power = powerData[index];
    if (!Number.isFinite(power) || power <= 0) continue;
    if (frequency <= 750) low += power;
    else if (frequency < 1800) mid += power;
    else high += power;
    totalPower += power;
    weightedPower += frequency * power;
    if (power > peakPower) {
      peakPower = power;
      peakHz = frequency;
    }
  }

  const bandTotal = low + mid + high;
  return {
    centroidHz: totalPower > 0 ? weightedPower / totalPower : 0,
    peakHz,
    highLowRatio: clamp(high / Math.max(low, Number.EPSILON), 0, 1000),
    lowBandPct: bandTotal > 0 ? (low / bandTotal) * 100 : 0,
    midBandPct: bandTotal > 0 ? (mid / bandTotal) * 100 : 0,
    highBandPct: bandTotal > 0 ? (high / bandTotal) * 100 : 0,
  };
}

function calculateDecay(samples: ImpactSample[], peakRms: number) {
  const threshold = peakRms * 0.1;
  const crossing = samples.find(
    (sample) => sample.elapsedMs > 0 && sample.rms <= threshold,
  );
  return crossing?.elapsedMs ?? IMPACT_WINDOW_MS;
}

function createMetrics(
  type: TapKind,
  spectral: SpectralMetrics,
  decayMs: number,
): AcousticMetrics {
  if (type === "solid") {
    return {
      ...spectral,
      densityPct: 96,
      decayMs,
      qScore: clamp(Math.round((decayMs / IMPACT_WINDOW_MS) * 100), 0, 100),
      velocityMps: 4320,
      concreteGrade: "M40 / M45 equivalent screening estimate",
    };
  }
  if (type === "hollow") {
    return {
      ...spectral,
      densityPct: 42,
      decayMs,
      qScore: clamp(Math.round((decayMs / IMPACT_WINDOW_MS) * 100), 0, 100),
      velocityMps: 2180,
      concreteGrade: "Sub-M15 suspect void",
    };
  }
  return {
    ...spectral,
    densityPct: 0,
    decayMs,
    qScore: clamp(Math.round((decayMs / IMPACT_WINDOW_MS) * 100), 0, 100),
    velocityMps: 0,
    concreteGrade: "Inconclusive — repeat / qualified test",
  };
}

const DEMO_METRICS: Record<"solid" | "hollow", AcousticMetrics> = {
  solid: {
    densityPct: 96,
    centroidHz: 2840,
    peakHz: 2840,
    highLowRatio: 2.8,
    lowBandPct: 18,
    midBandPct: 32,
    highBandPct: 50,
    decayMs: 34,
    qScore: 28,
    velocityMps: 4320,
    concreteGrade: "M40 / M45 equivalent screening estimate",
  },
  hollow: {
    densityPct: 42,
    centroidHz: 680,
    peakHz: 410,
    highLowRatio: 0.16,
    lowBandPct: 67,
    midBandPct: 23,
    highBandPct: 10,
    decayMs: 88,
    qScore: 73,
    velocityMps: 2180,
    concreteGrade: "Sub-M15 suspect void",
  },
};

export default function AcousticIntegrityPage() {
  const { addAcousticIncident } = useRiskAlerts();
  const [microphoneActive, setMicrophoneActive] = useState(false);
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<TapResult | null>(null);
  const [ledger, setLedger] = useState<TapResult[]>([]);
  const [noiseFloor, setNoiseFloor] = useState(0.004);
  const [sensitivity, setSensitivity] = useState(3.2);
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationComplete, setCalibrationComplete] = useState(false);
  const [liveRms, setLiveRms] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationRef = useRef<number | null>(null);
  const noiseFloorRef = useRef(0.004);
  const sensitivityRef = useRef(sensitivity);
  const calibratingRef = useRef(false);
  const previousRmsRef = useRef(0);
  const lastFloorUpdateRef = useRef(0);
  const lastTapRef = useRef(0);
  const calibrationUntilRef = useRef(0);
  const calibrationSamplesRef = useRef<number[]>([]);
  const initialNoiseSamplesRef = useRef<number[]>([]);
  const captureRef = useRef<{
    startedAt: number;
    peakRms: number;
    samples: ImpactSample[];
    spectrumPower: Float64Array<ArrayBuffer>;
    spectrumFrames: number;
  } | null>(null);

  const recordInspection = useCallback(
    (type: TapKind, metrics: AcousticMetrics, source: TapSource) => {
      const result: TapResult = {
        ...metrics,
        id: `tap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: new Date().toISOString(),
        type,
        source,
      };
      setLatestResult(result);
      setLedger((current) => [result, ...current].slice(0, 50));

      const created = addAcousticIncident({
        id: result.id,
        timestamp: result.timestamp,
        severity: type === "hollow" ? "CRITICAL" : "INFO",
        severityScore: type === "hollow" ? 98 : type === "solid" ? 20 : 0,
        densityPct: metrics.densityPct,
        centroidHz: Math.round(metrics.centroidHz),
        peakHz: Math.round(metrics.peakHz),
        decayMs: metrics.decayMs,
        qScore: metrics.qScore,
        highLowRatio: metrics.highLowRatio,
        lowBandPct: metrics.lowBandPct,
        midBandPct: metrics.midBandPct,
        highBandPct: metrics.highBandPct,
        velocityMps: metrics.velocityMps,
        concreteGrade: metrics.concreteGrade,
        classification: type,
        project: "Pier P-14 — Delhi-Meerut Elevated Corridor",
        milestonePayout: "₹14.5 Cr",
        source,
        automatedAction:
          type === "hollow"
            ? "Critical acoustic screening result • qualified engineer verification required before any payout decision"
            : type === "solid"
              ? "Acoustic screening result recorded • verify with approved inspection method"
              : "Inconclusive acoustic screening result • repeat tap-test or use qualified NDT",
      });

      if (!created) return;
      if (type === "hollow") {
        toast.error("Hollow acoustic response flagged", {
          description: "Critical review alert added to Risk Hub.",
        });
      } else if (type === "solid") {
        toast.success("Solid-like response recorded", {
          description: "Inspection result logged to the ledger and Risk Hub.",
        });
      } else {
        toast.warning("Acoustic result inconclusive", {
          description: "Repeat the tap-test; result logged for review.",
        });
      }
    },
    [addAcousticIncident],
  );

  useEffect(() => {
    noiseFloorRef.current = noiseFloor;
  }, [noiseFloor]);

  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);

  useEffect(() => {
    if (!microphoneActive) return;
    const analyser = analyserRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!analyser || !canvas || !context) {
      setMicrophoneError("The live audio visualizer could not initialize.");
      return;
    }

    const activeAnalyser = analyser;
    const activeCanvas = canvas;
    const drawingContext = context;
    const spectrum = new Float32Array(activeAnalyser.frequencyBinCount);
    const waveform = new Uint8Array(activeAnalyser.fftSize);
    const timeDomain = new Float32Array(activeAnalyser.fftSize);
    const impactSpectrum = new Float32Array(activeAnalyser.frequencyBinCount);
    const initialStartedAt = performance.now();
    let active = true;
    let lastTelemetryUpdate = 0;

    function render() {
      if (!active) return;
      const now = performance.now();
      activeAnalyser.getByteTimeDomainData(waveform);
      activeAnalyser.getFloatTimeDomainData(timeDomain);

      let sumSquares = 0;
      for (const sample of timeDomain) sumSquares += sample * sample;
      const currentRms = Math.sqrt(sumSquares / timeDomain.length);
      const previousRms = previousRmsRef.current;
      previousRmsRef.current = currentRms;
      if (now - lastTelemetryUpdate > 250) {
        setLiveRms(currentRms);
        lastTelemetryUpdate = now;
      }

      const calibrationSamples = calibrationSamplesRef.current;
      if (now < calibrationUntilRef.current) {
        calibrationSamples.push(currentRms);
      } else if (calibrationUntilRef.current > 0) {
        const calibratedFloor = median(calibrationSamples);
        noiseFloorRef.current = Math.max(0.0005, calibratedFloor);
        setNoiseFloor(noiseFloorRef.current);
        lastFloorUpdateRef.current = now;
        calibrationUntilRef.current = 0;
        calibratingRef.current = false;
        calibrationSamplesRef.current = [];
        setCalibrating(false);
        setCalibrationComplete(true);
        toast.success("Ambient noise calibration complete", {
          description: `Noise floor ${(noiseFloorRef.current * 1000).toFixed(2)} mRMS`,
        });
      } else if (now - initialStartedAt < 1200) {
        initialNoiseSamplesRef.current.push(currentRms);
        if (now - initialStartedAt >= 1000) {
          noiseFloorRef.current = Math.max(
            0.0005,
            median(initialNoiseSamplesRef.current),
          );
          if (now - lastFloorUpdateRef.current > 250) {
            setNoiseFloor(noiseFloorRef.current);
            lastFloorUpdateRef.current = now;
          }
        }
      } else if (
        !captureRef.current &&
        currentRms < noiseFloorRef.current * 2.2
      ) {
        noiseFloorRef.current =
          noiseFloorRef.current * 0.995 + currentRms * 0.005;
        if (now - lastFloorUpdateRef.current > 500) {
          setNoiseFloor(noiseFloorRef.current);
          lastFloorUpdateRef.current = now;
        }
      }

      const capture = captureRef.current;
      if (capture) {
        const elapsedMs = now - capture.startedAt;
        capture.samples.push({ elapsedMs, rms: currentRms });
        if (elapsedMs <= 20) capture.peakRms = Math.max(capture.peakRms, currentRms);
        activeAnalyser.getFloatFrequencyData(impactSpectrum);
        for (let index = 0; index < impactSpectrum.length; index += 1) {
          const db = impactSpectrum[index];
          if (Number.isFinite(db) && db > -120) {
            capture.spectrumPower[index] += 10 ** (db / 10);
          }
        }
        capture.spectrumFrames += 1;
        if (elapsedMs >= IMPACT_WINDOW_MS) {
          const decayMs = calculateDecay(capture.samples, capture.peakRms);
          const averagedPower = new Float64Array(capture.spectrumPower.length);
          for (let index = 0; index < averagedPower.length; index += 1) {
            averagedPower[index] =
              capture.spectrumPower[index] / Math.max(1, capture.spectrumFrames);
          }
          const spectral = measureSpectrum(
            averagedPower,
            activeAnalyser.context.sampleRate,
          );
          const highDominates = spectral.highLowRatio > 1;
          const lowDominates = spectral.highLowRatio < 1;
          const type: TapKind =
            highDominates || decayMs < 55
              ? "solid"
              : lowDominates && decayMs >= 55
                ? "hollow"
                : "inconclusive";
          recordInspection(
            type,
            createMetrics(type, spectral, decayMs),
            "microphone",
          );
          captureRef.current = null;
        }
      } else if (
        !calibratingRef.current &&
        calibrationUntilRef.current === 0 &&
        now - initialStartedAt >= 1200 &&
        now - lastTapRef.current >= TAP_COOLDOWN_MS &&
        currentRms > noiseFloorRef.current * sensitivityRef.current &&
        currentRms > Math.max(noiseFloorRef.current, previousRms) * 1.8
      ) {
        const nextCapture = {
          startedAt: now,
          peakRms: currentRms,
          samples: [{ elapsedMs: 0, rms: currentRms }],
          spectrumPower: new Float64Array(activeAnalyser.frequencyBinCount),
          spectrumFrames: 0,
        };
        activeAnalyser.getFloatFrequencyData(impactSpectrum);
        for (let index = 0; index < impactSpectrum.length; index += 1) {
          const db = impactSpectrum[index];
          if (Number.isFinite(db) && db > -120) {
            nextCapture.spectrumPower[index] += 10 ** (db / 10);
          }
        }
        nextCapture.spectrumFrames += 1;
        captureRef.current = nextCapture;
        lastTapRef.current = now;
      }

      activeAnalyser.getFloatFrequencyData(spectrum);
      const width = activeCanvas.width;
      const height = activeCanvas.height;
      drawingContext.clearRect(0, 0, width, height);
      drawingContext.fillStyle = "#071015";
      drawingContext.fillRect(0, 0, width, height);
      const midpoint = Math.floor(height / 2);
      const binWidth = width / spectrum.length;
      for (let index = 1; index < spectrum.length; index += 2) {
        const db = Number.isFinite(spectrum[index]) ? spectrum[index] : -120;
        const barHeight = (clamp((db + 100) / 80, 0, 1)) * (midpoint - 24);
        const hue = 190 - (index / spectrum.length) * 150;
        drawingContext.fillStyle = `hsl(${hue} 90% 58%)`;
        drawingContext.fillRect(index * binWidth, midpoint - barHeight, binWidth * 1.8, barHeight);
      }
      drawingContext.strokeStyle = "rgba(0,212,255,0.2)";
      drawingContext.beginPath();
      drawingContext.moveTo(0, midpoint);
      drawingContext.lineTo(width, midpoint);
      drawingContext.stroke();
      drawingContext.strokeStyle = "#8fffd0";
      drawingContext.lineWidth = 2;
      drawingContext.beginPath();
      for (let index = 0; index < waveform.length; index += 1) {
        const x = (index / (waveform.length - 1)) * width;
        const y = midpoint + (waveform[index] / 255 - 0.5) * (midpoint - 20);
        if (index === 0) drawingContext.moveTo(x, y);
        else drawingContext.lineTo(x, y);
      }
      drawingContext.stroke();
      drawingContext.fillStyle = "#9ca3af";
      drawingContext.font = "12px monospace";
      drawingContext.fillText("LIVE FREQUENCY SPECTRUM", 14, 20);
      drawingContext.fillText("DECAY / WAVEFORM", 14, midpoint + 20);
      animationRef.current = requestAnimationFrame(render);
    }

    animationRef.current = requestAnimationFrame(render);
    return () => {
      active = false;
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
      captureRef.current = null;
    };
  }, [microphoneActive, recordInspection]);

  useEffect(
    () => () => {
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      for (const track of streamRef.current?.getTracks() ?? []) track.stop();
      void audioContextRef.current?.close();
    },
    [],
  );

  async function startMicrophone() {
    setMicrophoneError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setMicrophoneError(
        "Microphone access requires HTTPS or localhost and a supported browser.",
      );
      return;
    }
    let stream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0.2;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      streamRef.current = stream;
      audioContextRef.current = audioContext;
      analyserRef.current = analyser;
      noiseFloorRef.current = 0.004;
      setNoiseFloor(0.004);
      lastFloorUpdateRef.current = 0;
      initialNoiseSamplesRef.current = [];
      previousRmsRef.current = 0;
      await audioContext.resume();
      setMicrophoneActive(true);
    } catch (error) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (audioContext && audioContext.state !== "closed") {
        await audioContext.close();
      }
      streamRef.current = null;
      audioContextRef.current = null;
      analyserRef.current = null;
      const message =
        error instanceof Error ? error.message : "Microphone access was denied.";
      setMicrophoneError(message);
      toast.error("Could not start the microphone analyzer.", {
        description: message,
      });
    }
  }

  async function stopMicrophone() {
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    analyserRef.current = null;
    captureRef.current = null;
    calibrationUntilRef.current = 0;
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") await audioContext.close();
    setMicrophoneActive(false);
    setCalibrating(false);
  }

  function calibrateAmbient() {
    if (!microphoneActive) {
      toast.warning("Start the microphone before calibrating ambient noise.");
      return;
    }
    calibrationSamplesRef.current = [];
    calibrationUntilRef.current = performance.now() + AMBIENT_CALIBRATION_MS;
    calibratingRef.current = true;
    captureRef.current = null;
    setCalibrating(true);
    setCalibrationComplete(false);
  }

  function recordDemo(type: "solid" | "hollow") {
    recordInspection(type, DEMO_METRICS[type], "simulation");
  }

  const displayedMetrics =
    latestResult ??
    ({
      densityPct: 0,
      centroidHz: 0,
      peakHz: 0,
      highLowRatio: 0,
      lowBandPct: 0,
      midBandPct: 0,
      highBandPct: 0,
      decayMs: 0,
      qScore: 0,
      velocityMps: 0,
      concreteGrade: "Awaiting tap",
    } satisfies AcousticMetrics);

  return (
    <div className="min-h-full space-y-5 p-5 grid-overlay" data-ocid="acoustic.page">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            <AudioLines size={13} />
            Field QC &amp; NHAI Vigilance
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Acoustic Integrity Scan
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            Impact-echo screening for site engineers and auditors before milestone
            payout review.
          </p>
        </div>
        <span className="rounded border border-amber-400/20 bg-amber-400/5 px-3 py-1.5 text-[9px] font-bold tracking-wider text-amber-200">
          INDICATIVE ACOUSTIC SCREENING · VERIFY ON SITE
        </span>
      </header>

      <section className="glass-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
            Inspection point
          </p>
          <h2 className="mt-1 text-sm font-bold text-white">
            Pier P-14 — Delhi-Meerut Elevated Corridor
          </h2>
          <p className="mt-1 text-xs text-amber-200">Milestone Payout: ₹14.5 Cr</p>
        </div>
        {microphoneActive ? (
          <button
            type="button"
            onClick={() => void stopMicrophone()}
            className="btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
          >
            <MicOff size={14} /> Stop microphone
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void startMicrophone()}
            className="btn-primary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
            data-ocid="acoustic.microphone.start"
          >
            <Mic size={14} /> Start live microphone
          </button>
        )}
      </section>

      <section className="glass-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Impact-Echo Analyzer</h2>
            <p className="mt-0.5 text-[9px] text-gray-500">
              Web Audio API · FFT {FFT_SIZE} · 120 ms impact window · browser-local processing
            </p>
          </div>
          <span className="flex items-center gap-2 text-[9px] text-gray-400">
            <span className={`h-2 w-2 rounded-full ${microphoneActive ? "animate-pulse bg-red-400" : "bg-gray-600"}`} />
            {microphoneActive ? "MICROPHONE LIVE" : "MICROPHONE OFF"}
          </span>
        </div>
        <div className="p-3">
          <canvas
            ref={canvasRef}
            width={900}
            height={360}
            aria-label="Live frequency spectrum and decay waveform"
            className="h-auto max-h-[45vh] min-h-52 w-full rounded border border-white/10"
          />
          {microphoneError && (
            <p role="alert" className="mt-2 text-xs text-red-300">
              {microphoneError}
            </p>
          )}
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div className="rounded border border-cyan-300/15 bg-cyan-400/5 p-3">
              <p className="text-[9px] font-bold uppercase text-gray-400">Ambient noise floor</p>
              <p className="mt-1 font-mono text-lg text-cyan-100">
                {(noiseFloor * 1000).toFixed(2)} mRMS
              </p>
              <p className="text-[9px] text-gray-500">
                Live {microphoneActive ? (liveRms * 1000).toFixed(2) : "—"} mRMS
                {calibrationComplete ? " · calibrated" : " · initial auto-baseline"}
              </p>
            </div>
            <label className="rounded border border-white/5 bg-black/20 px-3 py-2.5">
              <span className="mb-2 flex justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
                Mic sensitivity / threshold
                <span className="font-mono text-primary">{sensitivity.toFixed(1)}×</span>
              </span>
              <input
                type="range"
                min="2"
                max="8"
                step="0.2"
                value={sensitivity}
                onChange={(event) => setSensitivity(Number(event.target.value))}
                className="w-full accent-cyan-400"
                aria-label="Microphone transient threshold multiplier"
              />
              <span className="text-[9px] text-gray-500">
                Tap triggers above noise floor × threshold (default 3.2×)
              </span>
            </label>
            <div className="flex flex-col justify-center gap-2 rounded border border-white/5 bg-black/20 p-3">
              <button
                type="button"
                onClick={calibrateAmbient}
                disabled={!microphoneActive || calibrating}
                className="btn-secondary min-h-9 px-3 text-[10px] disabled:opacity-50"
              >
                {calibrating ? "Calibrating ambient noise…" : "Calibrate Ambient Noise"}
              </button>
              <span className="text-center text-[9px] text-gray-500">
                {calibrating ? "Keep the site quiet for 1.5 seconds" : "Rolling baseline updates during quiet moments"}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Dominant Resonance"
          value={displayedMetrics.peakHz ? `${Math.round(displayedMetrics.peakHz).toLocaleString()} Hz` : "—"}
          hint={
            displayedMetrics.peakHz
              ? displayedMetrics.peakHz >= 1800
                ? "Dense concrete band · screening estimate"
                : "Low resonance · investigate void / delamination"
              : "Expected examples: 2,840 Hz dense · 410 Hz void"
          }
        />
        <MetricCard
          label="Decay / Q-Score"
          value={latestResult ? `${latestResult.decayMs} ms · ${latestResult.qScore}/100` : "—"}
          hint="RT20 from impact envelope · Q-Score is a relative ring-down index"
        />
        <MetricCard
          label="Ultrasonic Velocity Equivalent"
          value={displayedMetrics.velocityMps ? `${displayedMetrics.velocityMps.toLocaleString()} m/s` : "—"}
          hint={displayedMetrics.concreteGrade}
        />
        <MetricCard
          label="Estimated Structural Density"
          value={displayedMetrics.densityPct ? `${displayedMetrics.densityPct}%` : "—"}
          hint={
            latestResult?.type === "hollow"
              ? "Sub-M15 suspect void · engineer review required"
              : latestResult?.type === "solid"
                ? "M40 / M45 equivalent screening estimate"
                : "No field result yet"
          }
        />
      </section>

      <section className="glass-card p-4">
        <div className="mb-3 flex items-center gap-2">
          <Waves size={15} className="text-primary" />
          <h2 className="text-sm font-semibold text-white">Frequency Band Energy Breakdown</h2>
        </div>
        <div className="flex h-5 overflow-hidden rounded" aria-label="Low, mid and high frequency energy proportions">
          <div className="bg-amber-500 transition-all" style={{ width: `${displayedMetrics.lowBandPct}%` }} />
          <div className="bg-cyan-500 transition-all" style={{ width: `${displayedMetrics.midBandPct}%` }} />
          <div className="bg-emerald-500 transition-all" style={{ width: `${displayedMetrics.highBandPct}%` }} />
        </div>
        <div className="mt-3 grid gap-2 text-[9px] text-gray-400 sm:grid-cols-3">
          <p><span className="text-amber-300">Sub-Bass / Cavity (120–750 Hz)</span> · {displayedMetrics.lowBandPct.toFixed(0)}%</p>
          <p><span className="text-cyan-300">Mid Structural Body (750–1,800 Hz)</span> · {displayedMetrics.midBandPct.toFixed(0)}%</p>
          <p><span className="text-emerald-300">High-Density Crispness (1,800–6,500 Hz)</span> · {displayedMetrics.highBandPct.toFixed(0)}%</p>
        </div>
        <p className="mt-2 text-[9px] text-gray-500">
          High-to-low energy ratio: {latestResult ? latestResult.highLowRatio.toFixed(2) : "—"}×
          · classification also evaluates transient RT20 decay.
        </p>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => recordDemo("solid")}
          className="glass-card flex min-h-16 items-center justify-center gap-2 border border-emerald-400/25 p-4 text-left text-sm font-bold text-emerald-200 hover:bg-emerald-400/10"
          data-ocid="acoustic.demo.solid"
        >
          <CheckCircle size={17} />
          Simulate Solid Grade-A Pillar
        </button>
        <button
          type="button"
          onClick={() => recordDemo("hollow")}
          className="glass-card flex min-h-16 items-center justify-center gap-2 border border-red-400/25 p-4 text-left text-sm font-bold text-red-200 hover:bg-red-400/10"
          data-ocid="acoustic.demo.hollow"
        >
          <ShieldAlert size={17} />
          Simulate Hollow Void Fraud
        </button>
      </section>

      {latestResult && (
        <section
          aria-live="polite"
          className={`rounded-lg border p-4 ${
            latestResult.type === "solid"
              ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
              : latestResult.type === "hollow"
                ? "animate-pulse border-red-400/40 bg-red-500/10 text-red-200"
                : "border-amber-400/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          <p className="text-[9px] font-bold uppercase tracking-widest">
            {latestResult.source === "simulation" ? "Stage-demo result" : "Microphone screening result"}
          </p>
          <h2 className="mt-1 text-lg font-bold">
            {latestResult.type === "solid"
              ? "SOLID REINFORCED CONCRETE"
              : latestResult.type === "hollow"
                ? "HOLLOW SUBSTANDARD VOID DETECTED — PAYMENT REVIEW"
                : "INCONCLUSIVE ACOUSTIC RESPONSE — RETEST"}
            {latestResult.type !== "inconclusive" && ` (${latestResult.densityPct}% DENSITY)`}
          </h2>
          <p className="mt-1 text-[10px]">
            Peak {Math.round(latestResult.peakHz)} Hz · centroid {Math.round(latestResult.centroidHz)} Hz ·
            decay {latestResult.decayMs} ms · {latestResult.velocityMps || "—"} m/s equivalent ·
            {latestResult.concreteGrade}
          </p>
          <p className="mt-1 text-[9px] text-gray-400">
            Browser microphone screening is not a calibrated structural test or verified concrete-grade measurement.
          </p>
        </section>
      )}

      <section className="glass-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-border/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <Waves size={15} className="text-primary" />
            <h2 className="text-sm font-semibold text-white">Acoustic Inspection Ledger</h2>
          </div>
          <span className="text-[9px] text-gray-500">
            {ledger.length} recorded tap{ledger.length === 1 ? "" : "s"}
          </span>
        </div>
        {ledger.length === 0 ? (
          <p className="p-4 text-xs text-gray-500">No tap-test results recorded yet.</p>
        ) : (
          <div className="divide-y divide-white/5">
            {ledger.map((entry) => (
              <article key={entry.id} className="grid gap-2 p-4 sm:grid-cols-[1fr_auto]">
                <div>
                  <p className={`text-xs font-bold ${entry.type === "solid" ? "text-emerald-200" : entry.type === "hollow" ? "text-red-200" : "text-amber-200"}`}>
                    {classificationLabel(entry.type, entry.densityPct)}
                  </p>
                  <p className="mt-1 text-[9px] text-gray-500">
                    {new Date(entry.timestamp).toLocaleString("en-IN")} · {entry.source} · grade {entry.concreteGrade}
                  </p>
                  <p className="mt-1 text-[9px] text-gray-400">
                    Peak {Math.round(entry.peakHz)} Hz · decay {entry.decayMs} ms · {entry.velocityMps || "—"} m/s ·
                    bands L/M/H {entry.lowBandPct.toFixed(0)}/{entry.midBandPct.toFixed(0)}/{entry.highBandPct.toFixed(0)}%
                  </p>
                </div>
                <span className={`self-center rounded border px-2 py-1 text-[9px] font-bold ${entry.type === "hollow" ? "border-red-400/30 text-red-200" : "border-white/10 text-gray-400"}`}>
                  {entry.type === "hollow" ? "CRITICAL RISK HUB" : "RISK HUB LOGGED"}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>

      <p className="flex items-start gap-2 text-[9px] leading-relaxed text-gray-500">
        <ShieldAlert size={12} className="mt-0.5 shrink-0" />
        These browser-side metrics are acoustic screening indicators only. Estimated
        concrete grades and ultrasonic velocity equivalents are not measured
        material properties; use approved NDT and qualified engineering review
        before making structural or payout decisions.
      </p>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <article className="glass-card p-4">
      <p className="text-[9px] font-semibold uppercase tracking-wider text-gray-400">
        {label}
      </p>
      <p className="mt-2 text-lg font-bold text-white">{value}</p>
      <p className="mt-1 text-[9px] text-gray-500">{hint}</p>
    </article>
  );
}

function classificationLabel(type: TapKind, densityPct: number) {
  if (type === "solid") {
    return `SOLID REINFORCED CONCRETE (${densityPct}% DENSITY)`;
  }
  if (type === "hollow") {
    return `HOLLOW SUBSTANDARD VOID DETECTED (${densityPct}% DENSITY)`;
  }
  return "INCONCLUSIVE ACOUSTIC RESPONSE — RETEST";
}
