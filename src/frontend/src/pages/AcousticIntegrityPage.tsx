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

type TapKind = "solid" | "hollow";
type CalibrationTarget = TapKind | null;
type TapSource = "microphone" | "simulation";

type AcousticMetrics = {
  densityPct: number;
  centroidHz: number;
  peakHz: number;
  zeroCrossingRate: number;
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
type AcousticSignature = {
  peakFrequencyHz: number;
  spectralCentroidHz: number;
  ringDownDecayMs: number;
  lowToHighEnergyRatio: number;
};
type CalibrationStore = {
  solidBaseline: AcousticSignature | null;
  hollowBaseline: AcousticSignature | null;
  ambientNoiseFloor: number | null;
};
type CalibrationLoad = {
  calibration: CalibrationStore;
  error: string | null;
};

type SpectralMetrics = Pick<
  AcousticMetrics,
  | "centroidHz"
  | "peakHz"
  | "zeroCrossingRate"
  | "highLowRatio"
  | "lowBandPct"
  | "midBandPct"
  | "highBandPct"
>;

const FFT_SIZE = 2048;
const CLASSIFICATION_WINDOW_MS = 40;
const IMPACT_WINDOW_MS = 180;
const TAP_COOLDOWN_MS = 650;
const AMBIENT_CALIBRATION_MS = 1500;
const REFERENCE_SECOND_TAP_WINDOW_MS = 1200;
const CALIBRATION_STORAGE_KEY = "infraos_acoustic_calibration_v1";
const EMPTY_CALIBRATION: CalibrationStore = {
  solidBaseline: null,
  hollowBaseline: null,
  ambientNoiseFloor: null,
};

function parseAcousticSignature(
  value: unknown,
  kind: TapKind,
): AcousticSignature | null {
  if (typeof value !== "object" || value === null) return null;
  const signature = value as Record<string, unknown>;
  const isFiniteNumber = (candidate: unknown): candidate is number =>
    typeof candidate === "number" && Number.isFinite(candidate);

  if (
    isFiniteNumber(signature.peakFrequencyHz) &&
    isFiniteNumber(signature.spectralCentroidHz) &&
    isFiniteNumber(signature.ringDownDecayMs) &&
    isFiniteNumber(signature.lowToHighEnergyRatio)
  ) {
    return {
      peakFrequencyHz: signature.peakFrequencyHz,
      spectralCentroidHz: signature.spectralCentroidHz,
      ringDownDecayMs: signature.ringDownDecayMs,
      lowToHighEnergyRatio: signature.lowToHighEnergyRatio,
    };
  }

  // Migrate signatures saved by the earlier three-feature calibration format.
  if (
    isFiniteNumber(signature.centroidHz) &&
    isFiniteNumber(signature.decayMs)
  ) {
    return {
      peakFrequencyHz: isFiniteNumber(signature.peakHz)
        ? signature.peakHz
        : signature.centroidHz,
      spectralCentroidHz: signature.centroidHz,
      ringDownDecayMs: signature.decayMs,
      lowToHighEnergyRatio: kind === "solid" ? 1 / 2.8 : 1 / 0.16,
    };
  }
  return null;
}

function readCalibration(): CalibrationLoad {
  try {
    const stored = window.localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (stored === null) return { calibration: EMPTY_CALIBRATION, error: null };
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null) {
      return {
        calibration: EMPTY_CALIBRATION,
        error: "Saved acoustic calibration data is invalid.",
      };
    }

    const values = parsed as Record<string, unknown>;
    const solidBaseline =
      values.solidBaseline === null
        ? null
        : parseAcousticSignature(values.solidBaseline, "solid");
    const hollowBaseline =
      values.hollowBaseline === null
        ? null
        : parseAcousticSignature(values.hollowBaseline, "hollow");
    const ambientNoiseFloor =
      values.ambientNoiseFloor === null
        ? null
        : typeof values.ambientNoiseFloor === "number" &&
            Number.isFinite(values.ambientNoiseFloor) &&
            values.ambientNoiseFloor > 0
          ? values.ambientNoiseFloor
          : null;
    const valid =
      (values.solidBaseline === null || solidBaseline !== null) &&
      (values.hollowBaseline === null || hollowBaseline !== null) &&
      (values.ambientNoiseFloor === null || ambientNoiseFloor !== null);
    if (!valid) {
      return {
        calibration: EMPTY_CALIBRATION,
        error: "Saved acoustic calibration data is invalid.",
      };
    }
    return {
      calibration: {
        solidBaseline,
        hollowBaseline,
        ambientNoiseFloor,
      },
      error: null,
    };
  } catch (error) {
    return {
      calibration: EMPTY_CALIBRATION,
      error:
        error instanceof Error
          ? error.message
          : "Saved acoustic calibration could not be loaded.",
    };
  }
}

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
    zeroCrossingRate: 0,
    highLowRatio: clamp(high / Math.max(low, Number.EPSILON), 0, 1000),
    lowBandPct: bandTotal > 0 ? (low / bandTotal) * 100 : 0,
    midBandPct: bandTotal > 0 ? (mid / bandTotal) * 100 : 0,
    highBandPct: bandTotal > 0 ? (high / bandTotal) * 100 : 0,
  };
}

function measureZeroCrossingRate(
  timeDomain: Float32Array<ArrayBuffer>,
  sampleRate: number,
) {
  const sampleCount = Math.min(
    timeDomain.length,
    Math.floor((sampleRate * CLASSIFICATION_WINDOW_MS) / 1000),
  );
  const start = timeDomain.length - sampleCount;
  let crossings = 0;
  for (let index = start + 1; index < timeDomain.length; index += 1) {
    if (
      (timeDomain[index - 1] < 0 && timeDomain[index] >= 0) ||
      (timeDomain[index - 1] >= 0 && timeDomain[index] < 0)
    ) {
      crossings += 1;
    }
  }
  return crossings / Math.max(1, sampleCount - 1);
}

function classifyImpact(
  signature: AcousticSignature,
  solidReference: AcousticSignature | null,
  hollowReference: AcousticSignature | null,
): TapKind | null {
  if (!solidReference || !hollowReference) return null;
  const normalizedLogRatio = (ratio: number) =>
    Math.log1p(ratio) / Math.log(1001);
  const distanceTo = (reference: AcousticSignature) => {
    const peakDistance =
      (signature.peakFrequencyHz - reference.peakFrequencyHz) / 6500;
    const centroidDistance =
      (signature.spectralCentroidHz - reference.spectralCentroidHz) / 6500;
    const decayDistance =
      (signature.ringDownDecayMs - reference.ringDownDecayMs) /
      IMPACT_WINDOW_MS;
    const ratioDistance =
      normalizedLogRatio(signature.lowToHighEnergyRatio) -
      normalizedLogRatio(reference.lowToHighEnergyRatio);
    return Math.sqrt(
      (peakDistance ** 2 +
        centroidDistance ** 2 +
        decayDistance ** 2 +
        ratioDistance ** 2) /
        4,
    );
  };
  return distanceTo(solidReference) <= distanceTo(hollowReference)
    ? "solid"
    : "hollow";
}

function averageSignatures(signatures: AcousticSignature[]): AcousticSignature {
  const count = signatures.length;
  return {
    peakFrequencyHz:
      signatures.reduce((sum, item) => sum + item.peakFrequencyHz, 0) / count,
    spectralCentroidHz:
      signatures.reduce((sum, item) => sum + item.spectralCentroidHz, 0) /
      count,
    ringDownDecayMs:
      signatures.reduce((sum, item) => sum + item.ringDownDecayMs, 0) / count,
    lowToHighEnergyRatio:
      signatures.reduce((sum, item) => sum + item.lowToHighEnergyRatio, 0) /
      count,
  };
}

function isPercussiveImpact(samples: ImpactSample[], peakRms: number) {
  return (
    peakRms > 0 &&
    samples.some(
      (sample) =>
        sample.elapsedMs > 0 &&
        sample.elapsedMs <= IMPACT_WINDOW_MS &&
        sample.rms < peakRms * 0.4,
    )
  );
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
      densityPct: 95,
      decayMs,
      qScore: clamp(Math.round((decayMs / IMPACT_WINDOW_MS) * 100), 0, 100),
      velocityMps: 4320,
      concreteGrade: "M45 Verified",
    };
  }
  return {
    ...spectral,
    densityPct: 41,
    decayMs,
    qScore: clamp(Math.round((decayMs / IMPACT_WINDOW_MS) * 100), 0, 100),
    velocityMps: 2180,
    concreteGrade: "Sub-M15 Hollow Void",
  };
}

const DEMO_METRICS: Record<"solid" | "hollow", AcousticMetrics> = {
  solid: {
    densityPct: 95,
    centroidHz: 2840,
    peakHz: 2840,
    zeroCrossingRate: 0.2,
    highLowRatio: 2.8,
    lowBandPct: 18,
    midBandPct: 32,
    highBandPct: 50,
    decayMs: 34,
    qScore: 28,
    velocityMps: 4320,
    concreteGrade: "M45 Verified",
  },
  hollow: {
    densityPct: 41,
    centroidHz: 680,
    peakHz: 410,
    zeroCrossingRate: 0.08,
    highLowRatio: 0.16,
    lowBandPct: 67,
    midBandPct: 23,
    highBandPct: 10,
    decayMs: 88,
    qScore: 73,
    velocityMps: 2180,
    concreteGrade: "Sub-M15 Hollow Void",
  },
};

export default function AcousticIntegrityPage() {
  const { addAcousticIncident } = useRiskAlerts();
  const [calibrationLoad] = useState(readCalibration);
  const [savedCalibration, setSavedCalibration] = useState(
    calibrationLoad.calibration,
  );
  const [microphoneActive, setMicrophoneActive] = useState(false);
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<TapResult | null>(null);
  const [ledger, setLedger] = useState<TapResult[]>([]);
  const [noiseFloor, setNoiseFloor] = useState(
    calibrationLoad.calibration.ambientNoiseFloor ?? 0.004,
  );
  const [sensitivity, setSensitivity] = useState(1);
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationComplete, setCalibrationComplete] = useState(
    calibrationLoad.calibration.ambientNoiseFloor !== null,
  );
  const [solidReference, setSolidReference] = useState(
    calibrationLoad.calibration.solidBaseline,
  );
  const [hollowReference, setHollowReference] = useState(
    calibrationLoad.calibration.hollowBaseline,
  );
  const [pendingReference, setPendingReference] =
    useState<CalibrationTarget>(null);
  const [referenceTapCount, setReferenceTapCount] = useState(0);
  const [liveRms, setLiveRms] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationRef = useRef<number | null>(null);
  const noiseFloorRef = useRef(noiseFloor);
  const sensitivityRef = useRef(sensitivity);
  const calibratingRef = useRef(false);
  const previousRmsRef = useRef(0);
  const lastFloorUpdateRef = useRef(0);
  const lastTapRef = useRef(0);
  const calibrationUntilRef = useRef(0);
  const calibrationSamplesRef = useRef<number[]>([]);
  const referenceSamplesRef = useRef<AcousticSignature[]>([]);
  const referenceLastTapAtRef = useRef(0);
  const initialNoiseSamplesRef = useRef<number[]>([]);
  const calibrationRef = useRef(calibrationLoad.calibration);
  const solidReferenceRef = useRef(calibrationLoad.calibration.solidBaseline);
  const hollowReferenceRef = useRef(calibrationLoad.calibration.hollowBaseline);
  const pendingReferenceRef = useRef<CalibrationTarget>(null);
  const captureRef = useRef<{
    startedAt: number;
    peakRms: number;
    samples: ImpactSample[];
    spectrumPower: Float64Array<ArrayBuffer>;
    spectrumFrames: number;
    zeroCrossingRate: number;
  } | null>(null);

  const persistCalibration = useCallback((calibration: CalibrationStore) => {
    try {
      window.localStorage.setItem(
        CALIBRATION_STORAGE_KEY,
        JSON.stringify(calibration),
      );
      calibrationRef.current = calibration;
      setSavedCalibration(calibration);
    } catch (error) {
      toast.error("Could not save acoustic calibration.", {
        description:
          error instanceof Error
            ? error.message
            : "Browser storage is unavailable.",
      });
    }
  }, []);

  const finishReferenceCalibration = useCallback(
    (target: Exclude<CalibrationTarget, null>) => {
      const signature = averageSignatures(referenceSamplesRef.current);
      if (target === "solid") {
        solidReferenceRef.current = signature;
        setSolidReference(signature);
        persistCalibration({
          ...calibrationRef.current,
          solidBaseline: signature,
        });
      } else {
        hollowReferenceRef.current = signature;
        setHollowReference(signature);
        persistCalibration({
          ...calibrationRef.current,
          hollowBaseline: signature,
        });
      }
      pendingReferenceRef.current = null;
      referenceSamplesRef.current = [];
      referenceLastTapAtRef.current = 0;
      setReferenceTapCount(0);
      setPendingReference(null);
      toast.success(
        target === "solid"
          ? "Solid reference calibrated"
          : "Hollow reference calibrated",
        {
          description: `${signature.peakFrequencyHz.toFixed(0)} Hz peak · ${signature.spectralCentroidHz.toFixed(0)} Hz centroid · ${signature.ringDownDecayMs.toFixed(0)} ms ring-down`,
        },
      );
    },
    [persistCalibration],
  );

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
        severityScore: type === "hollow" ? 98 : 20,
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
            ? "Critical acoustic screening result • payment hold recommended pending qualified engineer verification"
            : "Acoustic screening result recorded • verify with approved inspection method",
      });

      if (!created) return;
      if (type === "hollow") {
        toast.error("Hollow acoustic response flagged", {
          description: "Payment hold review alert added to Risk Hub.",
        });
      } else {
        toast.success("Solid response recorded", {
          description: "Inspection result logged to the ledger and Risk Hub.",
        });
      }
    },
    [addAcousticIncident],
  );

  useEffect(() => {
    noiseFloorRef.current = noiseFloor;
  }, [noiseFloor]);

  useEffect(() => {
    if (calibrationLoad.error) {
      toast.error("Could not load acoustic calibration.", {
        description: calibrationLoad.error,
      });
    }
  }, [calibrationLoad.error]);

  useEffect(() => {
    function syncCalibration(event: StorageEvent) {
      if (event.key !== CALIBRATION_STORAGE_KEY && event.key !== null) {
        return;
      }
      const loaded = readCalibration();
      if (loaded.error) {
        toast.error("Could not sync acoustic calibration.", {
          description: loaded.error,
        });
        return;
      }
      calibrationRef.current = loaded.calibration;
      setSavedCalibration(loaded.calibration);
      solidReferenceRef.current = loaded.calibration.solidBaseline;
      hollowReferenceRef.current = loaded.calibration.hollowBaseline;
      setSolidReference(loaded.calibration.solidBaseline);
      setHollowReference(loaded.calibration.hollowBaseline);
      const syncedNoiseFloor = loaded.calibration.ambientNoiseFloor ?? 0.004;
      noiseFloorRef.current = syncedNoiseFloor;
      setNoiseFloor(syncedNoiseFloor);
      setCalibrationComplete(loaded.calibration.ambientNoiseFloor !== null);
    }

    window.addEventListener("storage", syncCalibration);
    return () => window.removeEventListener("storage", syncCalibration);
  }, []);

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
        persistCalibration({
          ...calibrationRef.current,
          ambientNoiseFloor: noiseFloorRef.current,
        });
        lastFloorUpdateRef.current = now;
        calibrationUntilRef.current = 0;
        calibratingRef.current = false;
        calibrationSamplesRef.current = [];
        setCalibrating(false);
        setCalibrationComplete(true);
        toast.success("Ambient noise calibration complete", {
          description: `Noise floor ${(noiseFloorRef.current * 1000).toFixed(2)} mRMS`,
        });
      } else if (
        now - initialStartedAt < 1200 &&
        calibrationRef.current.ambientNoiseFloor === null
      ) {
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
        if (elapsedMs <= 15 && currentRms > capture.peakRms) {
          capture.peakRms = currentRms;
        }
        if (elapsedMs <= CLASSIFICATION_WINDOW_MS) {
          activeAnalyser.getFloatFrequencyData(impactSpectrum);
          for (let index = 0; index < impactSpectrum.length; index += 1) {
            const db = impactSpectrum[index];
            if (Number.isFinite(db) && db > -120) {
              capture.spectrumPower[index] += 10 ** (db / 10);
            }
          }
          capture.spectrumFrames += 1;
          capture.zeroCrossingRate = measureZeroCrossingRate(
            timeDomain,
            activeAnalyser.context.sampleRate,
          );
        }
        if (elapsedMs >= IMPACT_WINDOW_MS) {
          const validImpact = isPercussiveImpact(
            capture.samples,
            capture.peakRms,
          );
          if (validImpact) {
            const decayMs = calculateDecay(capture.samples, capture.peakRms);
            const averagedPower = new Float64Array(
              capture.spectrumPower.length,
            );
            for (let index = 0; index < averagedPower.length; index += 1) {
              averagedPower[index] =
                capture.spectrumPower[index] /
                Math.max(1, capture.spectrumFrames);
            }
            const spectral = measureSpectrum(
              averagedPower,
              activeAnalyser.context.sampleRate,
            );
            spectral.zeroCrossingRate = capture.zeroCrossingRate;
            const signature: AcousticSignature = {
              peakFrequencyHz: spectral.peakHz,
              spectralCentroidHz: spectral.centroidHz,
              ringDownDecayMs: decayMs,
              lowToHighEnergyRatio:
                spectral.lowBandPct / Math.max(spectral.highBandPct, 0.01),
            };

            const target = pendingReferenceRef.current;
            if (target === "solid") {
              referenceSamplesRef.current.push(signature);
              referenceLastTapAtRef.current = now;
              setReferenceTapCount(referenceSamplesRef.current.length);
              if (referenceSamplesRef.current.length >= 2) {
                finishReferenceCalibration(target);
              } else {
                toast.info("First solid reference tap recorded", {
                  description:
                    "Tap once more within 1.2 seconds to average two taps, or wait to save this tap.",
                });
              }
            } else if (target === "hollow") {
              referenceSamplesRef.current.push(signature);
              referenceLastTapAtRef.current = now;
              setReferenceTapCount(referenceSamplesRef.current.length);
              if (referenceSamplesRef.current.length >= 2) {
                finishReferenceCalibration(target);
              } else {
                toast.info("First hollow reference tap recorded", {
                  description:
                    "Tap once more within 1.2 seconds to average two taps, or wait to save this tap.",
                });
              }
            } else {
              const type = classifyImpact(
                signature,
                solidReferenceRef.current,
                hollowReferenceRef.current,
              );
              if (type === null) {
                toast.warning(
                  "Calibrate both solid and hollow references before live classification.",
                );
              } else {
                recordInspection(
                  type,
                  createMetrics(type, spectral, decayMs),
                  "microphone",
                );
              }
            }
          }
          captureRef.current = null;
        }
      } else if (
        !calibratingRef.current &&
        calibrationUntilRef.current === 0 &&
        now - initialStartedAt >= 1200 &&
        now - lastTapRef.current >= TAP_COOLDOWN_MS &&
        currentRms >
          Math.max(0.08, noiseFloorRef.current * 6.5) *
            sensitivityRef.current &&
        currentRms > Math.max(noiseFloorRef.current, previousRms) * 1.8
      ) {
        const nextCapture = {
          startedAt: now,
          peakRms: currentRms,
          samples: [{ elapsedMs: 0, rms: currentRms }],
          spectrumPower: new Float64Array(activeAnalyser.frequencyBinCount),
          spectrumFrames: 0,
          zeroCrossingRate: measureZeroCrossingRate(
            timeDomain,
            activeAnalyser.context.sampleRate,
          ),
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

      const pendingTarget = pendingReferenceRef.current;
      if (
        pendingTarget &&
        referenceSamplesRef.current.length === 1 &&
        !captureRef.current &&
        now - referenceLastTapAtRef.current >= REFERENCE_SECOND_TAP_WINDOW_MS
      ) {
        finishReferenceCalibration(pendingTarget);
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
        const barHeight = clamp((db + 100) / 80, 0, 1) * (midpoint - 24);
        const hue = 190 - (index / spectrum.length) * 150;
        drawingContext.fillStyle = `hsl(${hue} 90% 58%)`;
        drawingContext.fillRect(
          index * binWidth,
          midpoint - barHeight,
          binWidth * 1.8,
          barHeight,
        );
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
      if (animationRef.current !== null)
        cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
      captureRef.current = null;
    };
  }, [
    finishReferenceCalibration,
    microphoneActive,
    recordInspection,
    persistCalibration,
  ]);

  useEffect(
    () => () => {
      if (animationRef.current !== null)
        cancelAnimationFrame(animationRef.current);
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
      const initialNoiseFloor =
        calibrationRef.current.ambientNoiseFloor ?? 0.004;
      noiseFloorRef.current = initialNoiseFloor;
      setNoiseFloor(initialNoiseFloor);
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
        error instanceof Error
          ? error.message
          : "Microphone access was denied.";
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
    pendingReferenceRef.current = null;
    referenceSamplesRef.current = [];
    referenceLastTapAtRef.current = 0;
    setReferenceTapCount(0);
    setPendingReference(null);
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed")
      await audioContext.close();
    setMicrophoneActive(false);
    setCalibrating(false);
  }

  function calibrateAmbient() {
    if (!microphoneActive) {
      toast.warning("Start the microphone before calibrating ambient noise.");
      return;
    }
    pendingReferenceRef.current = null;
    referenceSamplesRef.current = [];
    referenceLastTapAtRef.current = 0;
    setReferenceTapCount(0);
    setPendingReference(null);
    calibrationSamplesRef.current = [];
    calibrationUntilRef.current = performance.now() + AMBIENT_CALIBRATION_MS;
    calibratingRef.current = true;
    captureRef.current = null;
    setCalibrating(true);
    setCalibrationComplete(false);
  }

  function calibrateReference(target: Exclude<CalibrationTarget, null>) {
    if (!microphoneActive) {
      toast.warning(
        "Start the microphone before calibrating a surface reference.",
      );
      return;
    }
    calibrationUntilRef.current = 0;
    calibratingRef.current = false;
    setCalibrating(false);
    pendingReferenceRef.current = target;
    referenceSamplesRef.current = [];
    referenceLastTapAtRef.current = 0;
    setReferenceTapCount(0);
    captureRef.current = null;
    setPendingReference(target);
    toast.info(
      target === "solid"
        ? "Tap your solid desk surface once or twice to record the reference."
        : "Tap your hollow box or cup once or twice to record the reference.",
    );
  }

  function recordDemo(type: "solid" | "hollow") {
    recordInspection(type, DEMO_METRICS[type], "simulation");
  }

  function resetCalibration() {
    try {
      window.localStorage.removeItem(CALIBRATION_STORAGE_KEY);
      calibrationRef.current = EMPTY_CALIBRATION;
      setSavedCalibration(EMPTY_CALIBRATION);
      pendingReferenceRef.current = null;
      calibrationUntilRef.current = 0;
      calibratingRef.current = false;
      calibrationSamplesRef.current = [];
      referenceSamplesRef.current = [];
      referenceLastTapAtRef.current = 0;
      setReferenceTapCount(0);
      captureRef.current = null;
      setPendingReference(null);
      setCalibrating(false);
      solidReferenceRef.current = null;
      hollowReferenceRef.current = null;
      setSolidReference(null);
      setHollowReference(null);
      noiseFloorRef.current = 0.004;
      setNoiseFloor(0.004);
      setCalibrationComplete(false);
      toast.success("Saved acoustic calibration cleared.");
    } catch (error) {
      toast.error("Could not clear saved acoustic calibration.", {
        description:
          error instanceof Error
            ? error.message
            : "Browser storage is unavailable.",
      });
    }
  }

  const displayedMetrics =
    latestResult ??
    ({
      densityPct: 0,
      centroidHz: 0,
      peakHz: 0,
      zeroCrossingRate: 0,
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
    <div
      className="min-h-full space-y-5 p-5 grid-overlay"
      data-ocid="acoustic.page"
    >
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
            Impact-echo screening for site engineers and auditors before
            milestone payout review.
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
          <p className="mt-1 text-xs text-amber-200">
            Milestone Payout: ₹14.5 Cr
          </p>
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
            <h2 className="text-sm font-semibold text-white">
              Impact-Echo Analyzer
            </h2>
            <p className="mt-0.5 text-[9px] text-gray-500">
              Web Audio API · FFT {FFT_SIZE} · 40 ms classification window · 180
              ms transient window · browser-local processing
            </p>
          </div>
          <span className="flex items-center gap-2 text-[9px] text-gray-400">
            <span
              className={`h-2 w-2 rounded-full ${microphoneActive ? "animate-pulse bg-red-400" : "bg-gray-600"}`}
            />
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
              <p className="text-[9px] font-bold uppercase text-gray-400">
                Ambient noise floor
              </p>
              <p className="mt-1 font-mono text-lg text-cyan-100">
                {(noiseFloor * 1000).toFixed(2)} mRMS
              </p>
              <p className="text-[9px] text-gray-500">
                Live {microphoneActive ? (liveRms * 1000).toFixed(2) : "—"} mRMS
                {calibrationComplete
                  ? " · calibrated"
                  : " · initial auto-baseline"}
              </p>
              {savedCalibration.ambientNoiseFloor !== null && (
                <p className="text-[9px] text-emerald-200">
                  Saved calibration{" "}
                  {(savedCalibration.ambientNoiseFloor * 1000).toFixed(2)} mRMS
                </p>
              )}
            </div>
            <label className="rounded border border-white/5 bg-black/20 px-3 py-2.5">
              <span className="mb-2 flex justify-between text-[9px] font-semibold uppercase tracking-wider text-gray-400">
                Tap Trigger Sensitivity
                <span className="font-mono text-primary">
                  {sensitivity.toFixed(1)}×
                </span>
              </span>
              <input
                type="range"
                min="1"
                max="4"
                step="0.1"
                value={sensitivity}
                onChange={(event) => setSensitivity(Number(event.target.value))}
                className="w-full accent-cyan-400"
                aria-label="Tap Trigger Sensitivity"
              />
              <span className="text-[9px] text-gray-500">
                Threshold starts at max(0.08 RMS, noise floor × 6.5); increase
                this in noisy rooms.
              </span>
            </label>
            <div className="flex flex-col justify-center gap-2 rounded border border-white/5 bg-black/20 p-3">
              <button
                type="button"
                onClick={calibrateAmbient}
                disabled={
                  !microphoneActive || calibrating || pendingReference !== null
                }
                className="btn-secondary min-h-9 px-3 text-[10px] disabled:opacity-50"
              >
                {calibrating
                  ? "Calibrating ambient noise…"
                  : "Calibrate Ambient Noise"}
              </button>
              <span className="text-center text-[9px] text-gray-500">
                {calibrating
                  ? "Keep the site quiet for 1.5 seconds"
                  : "Rolling baseline updates during quiet moments"}
              </span>
              <div className="grid gap-2 rounded border border-emerald-400/10 p-2">
                <button
                  type="button"
                  onClick={() => calibrateReference("solid")}
                  disabled={
                    !microphoneActive ||
                    pendingReference !== null ||
                    calibrating
                  }
                  className="btn-secondary min-h-9 px-3 text-[10px] disabled:opacity-50"
                >
                  {pendingReference === "solid"
                    ? `Tap solid surface${referenceTapCount ? ` (${referenceTapCount}/2)` : ""}…`
                    : "Calibrate Solid Reference"}
                </button>
                {pendingReference === "solid" && (
                  <span className="text-center text-[9px] text-gray-500">
                    One tap saves after 1.2 seconds; a second tap is averaged.
                  </span>
                )}
                <span
                  className={`mx-auto rounded border px-2 py-1 text-[9px] font-semibold ${
                    solidReference &&
                    savedCalibration.solidBaseline === solidReference
                      ? "border-emerald-400/30 text-emerald-200"
                      : "border-white/10 text-gray-500"
                  }`}
                >
                  {solidReference &&
                  savedCalibration.solidBaseline === solidReference
                    ? "Solid Saved ✓"
                    : solidReference
                      ? "Solid Calibrated · Not Saved"
                      : "Solid Not Calibrated"}
                </span>
                {solidReference && (
                  <span className="text-center text-[9px] text-gray-500">
                    Peak {Math.round(solidReference.peakFrequencyHz)} Hz ·
                    centroid {Math.round(solidReference.spectralCentroidHz)} Hz
                    · ring-down {Math.round(solidReference.ringDownDecayMs)} ms
                    · low/high {solidReference.lowToHighEnergyRatio.toFixed(2)}
                  </span>
                )}
              </div>
              <div className="grid gap-2 rounded border border-red-400/10 p-2">
                <button
                  type="button"
                  onClick={() => calibrateReference("hollow")}
                  disabled={
                    !microphoneActive ||
                    pendingReference !== null ||
                    calibrating
                  }
                  className="btn-secondary min-h-9 px-3 text-[10px] disabled:opacity-50"
                >
                  {pendingReference === "hollow"
                    ? `Tap hollow object${referenceTapCount ? ` (${referenceTapCount}/2)` : ""}…`
                    : "Calibrate Hollow Reference"}
                </button>
                {pendingReference === "hollow" && (
                  <span className="text-center text-[9px] text-gray-500">
                    One tap saves after 1.2 seconds; a second tap is averaged.
                  </span>
                )}
                <span
                  className={`mx-auto rounded border px-2 py-1 text-[9px] font-semibold ${
                    hollowReference &&
                    savedCalibration.hollowBaseline === hollowReference
                      ? "border-amber-400/30 text-amber-200"
                      : "border-white/10 text-gray-500"
                  }`}
                >
                  {hollowReference &&
                  savedCalibration.hollowBaseline === hollowReference
                    ? "Hollow Saved ✓"
                    : hollowReference
                      ? "Hollow Calibrated · Not Saved"
                      : "Hollow Not Calibrated"}
                </span>
                {hollowReference && (
                  <span className="text-center text-[9px] text-gray-500">
                    Peak {Math.round(hollowReference.peakFrequencyHz)} Hz ·
                    centroid {Math.round(hollowReference.spectralCentroidHz)} Hz
                    · ring-down {Math.round(hollowReference.ringDownDecayMs)} ms
                    · low/high {hollowReference.lowToHighEnergyRatio.toFixed(2)}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={resetCalibration}
                disabled={
                  calibrationLoad.error === null &&
                  savedCalibration.solidBaseline === null &&
                  savedCalibration.hollowBaseline === null &&
                  savedCalibration.ambientNoiseFloor === null &&
                  solidReference === null &&
                  hollowReference === null
                }
                className="btn-secondary min-h-8 px-3 text-[9px] disabled:opacity-50"
              >
                Reset Calibration
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <MetricCard
          label="Zero-Crossing Rate"
          value={latestResult ? latestResult.zeroCrossingRate.toFixed(3) : "—"}
          hint="Time-domain tap signature · first 40 ms"
        />
        <MetricCard
          label="Peak Resonance (Hz)"
          value={
            displayedMetrics.peakHz
              ? `${Math.round(displayedMetrics.peakHz).toLocaleString()} Hz`
              : "—"
          }
          hint={
            displayedMetrics.peakHz
              ? displayedMetrics.peakHz >= 1800
                ? "Dense concrete band · screening estimate"
                : "Low resonance · investigate void / delamination"
              : "Expected examples: 2,840 Hz dense · 410 Hz void"
          }
        />
        <MetricCard
          label="Decay Time (ms)"
          value={latestResult ? `${latestResult.decayMs} ms` : "—"}
          hint={
            latestResult
              ? `Relative ring-down score ${latestResult.qScore}/100`
              : "Measured from the impact envelope"
          }
        />
        <MetricCard
          label="Ultrasonic Velocity Equivalent (m/s)"
          value={
            displayedMetrics.velocityMps
              ? `${displayedMetrics.velocityMps.toLocaleString()} m/s`
              : "—"
          }
          hint="Indicative acoustic equivalent"
        />
        <MetricCard
          label="Concrete Grade"
          value={latestResult ? displayedMetrics.concreteGrade : "—"}
          hint="Screening label · confirm with qualified NDT"
        />
        <MetricCard
          label="Estimated Structural Density"
          value={
            displayedMetrics.densityPct
              ? `${displayedMetrics.densityPct}%`
              : "—"
          }
          hint={
            latestResult?.type === "hollow"
              ? "Sub-M15 Hollow Void · payment hold"
              : latestResult?.type === "solid"
                ? "M45 Verified screening label"
                : "No field result yet"
          }
        />
      </section>

      <section className="glass-card p-4">
        <div className="mb-3 flex items-center gap-2">
          <Waves size={15} className="text-primary" />
          <h2 className="text-sm font-semibold text-white">
            Frequency Band Energy Breakdown
          </h2>
        </div>
        <div
          className="flex h-5 overflow-hidden rounded"
          aria-label="Low, mid and high frequency energy proportions"
        >
          <div
            className="bg-amber-500 transition-all"
            style={{ width: `${displayedMetrics.lowBandPct}%` }}
          />
          <div
            className="bg-cyan-500 transition-all"
            style={{ width: `${displayedMetrics.midBandPct}%` }}
          />
          <div
            className="bg-emerald-500 transition-all"
            style={{ width: `${displayedMetrics.highBandPct}%` }}
          />
        </div>
        <div className="mt-3 grid gap-2 text-[9px] text-gray-400 sm:grid-cols-3">
          <p>
            <span className="text-amber-300">
              Sub-Bass / Cavity (120–750 Hz)
            </span>{" "}
            · {displayedMetrics.lowBandPct.toFixed(0)}%
          </p>
          <p>
            <span className="text-cyan-300">
              Mid Structural Body (750–1,800 Hz)
            </span>{" "}
            · {displayedMetrics.midBandPct.toFixed(0)}%
          </p>
          <p>
            <span className="text-emerald-300">
              High-Density Crispness (1,800–6,500 Hz)
            </span>{" "}
            · {displayedMetrics.highBandPct.toFixed(0)}%
          </p>
        </div>
        <p className="mt-2 text-[9px] text-gray-500">
          High-to-low energy ratio:{" "}
          {latestResult ? latestResult.highLowRatio.toFixed(2) : "—"}× ·
          classification compares four calibrated acoustic features.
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
              : "animate-pulse border-red-400/40 bg-red-500/10 text-red-200"
          }`}
        >
          <p className="text-[9px] font-bold uppercase tracking-widest">
            {latestResult.source === "simulation"
              ? "Stage-demo result"
              : "Microphone screening result"}
          </p>
          <h2 className="mt-1 text-lg font-bold">
            {classificationLabel(latestResult.type)}
          </h2>
          <p className="mt-1 text-[10px]">
            Peak resonance {Math.round(latestResult.peakHz)} Hz · spectral
            centroid {Math.round(latestResult.centroidHz)} Hz · ZCR{" "}
            {latestResult.zeroCrossingRate.toFixed(3)} · decay time{" "}
            {latestResult.decayMs} ms · ultrasonic velocity equivalent{" "}
            {latestResult.velocityMps} m/s · concrete grade{" "}
            {latestResult.concreteGrade}
          </p>
          <p className="mt-1 text-[9px] text-gray-400">
            Browser microphone screening is not a calibrated structural test or
            verified concrete-grade measurement.
          </p>
        </section>
      )}

      <section className="glass-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-border/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <Waves size={15} className="text-primary" />
            <h2 className="text-sm font-semibold text-white">
              Acoustic Inspection Ledger
            </h2>
          </div>
          <span className="text-[9px] text-gray-500">
            {ledger.length} recorded tap{ledger.length === 1 ? "" : "s"}
          </span>
        </div>
        {ledger.length === 0 ? (
          <p className="p-4 text-xs text-gray-500">
            No tap-test results recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-white/5">
            {ledger.map((entry) => (
              <article
                key={entry.id}
                className="grid gap-2 p-4 sm:grid-cols-[1fr_auto]"
              >
                <div>
                  <p
                    className={`text-xs font-bold ${entry.type === "solid" ? "text-emerald-200" : "text-red-200"}`}
                  >
                    {classificationLabel(entry.type)}
                  </p>
                  <p className="mt-1 text-[9px] text-gray-500">
                    {new Date(entry.timestamp).toLocaleString("en-IN")} ·{" "}
                    {entry.source} · grade {entry.concreteGrade}
                  </p>
                  <p className="mt-1 text-[9px] text-gray-400">
                    Peak {Math.round(entry.peakHz)} Hz · ZCR{" "}
                    {entry.zeroCrossingRate.toFixed(3)} · decay {entry.decayMs}{" "}
                    ms · {entry.velocityMps || "—"} m/s · bands L/M/H{" "}
                    {entry.lowBandPct.toFixed(0)}/{entry.midBandPct.toFixed(0)}/
                    {entry.highBandPct.toFixed(0)}%
                  </p>
                </div>
                <span
                  className={`self-center rounded border px-2 py-1 text-[9px] font-bold ${entry.type === "hollow" ? "border-red-400/30 text-red-200" : "border-white/10 text-gray-400"}`}
                >
                  {entry.type === "hollow"
                    ? "CRITICAL RISK HUB"
                    : "RISK HUB LOGGED"}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>

      <p className="flex items-start gap-2 text-[9px] leading-relaxed text-gray-500">
        <ShieldAlert size={12} className="mt-0.5 shrink-0" />
        These browser-side metrics are acoustic screening indicators only.
        Estimated concrete grades and ultrasonic velocity equivalents are not
        measured material properties; use approved NDT and qualified engineering
        review before making structural or payout decisions.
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

function classificationLabel(type: TapKind) {
  if (type === "solid") {
    return "SOLID REINFORCED CONCRETE (92%–98% DENSITY)";
  }
  return "HOLLOW SUBSTANDARD VOID DETECTED (38%–48% DENSITY) — PAYMENT HOLD";
}
