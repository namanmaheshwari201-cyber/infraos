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

type TapResult = {
  id: string;
  timestamp: string;
  type: "solid" | "hollow";
  density: number;
  centroidHz: number;
  source: "microphone" | "simulation";
};

const FFT_SIZE = 2048;

export default function AcousticIntegrityPage() {
  const { addAcousticIncident } = useRiskAlerts();
  const [microphoneActive, setMicrophoneActive] = useState(false);
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<TapResult | null>(null);
  const [ledger, setLedger] = useState<TapResult[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationRef = useRef<number | null>(null);
  const lastTapRef = useRef(0);
  const previousPeakRef = useRef(0);

  const recordInspection = useCallback(
    (
      type: TapResult["type"],
      centroidHz: number,
      source: TapResult["source"],
    ) => {
      const density = type === "solid" ? 96 : 42;
      const result: TapResult = {
        id: `tap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: new Date().toISOString(),
        type,
        density,
        centroidHz: Math.round(centroidHz),
        source,
      };
      setLatestResult(result);
      setLedger((current) => [result, ...current].slice(0, 50));

      if (type === "hollow") {
        const created = addAcousticIncident({
          id: result.id,
          timestamp: result.timestamp,
          severity: "CRITICAL",
          severityScore: 98,
          densityPct: density,
          centroidHz: result.centroidHz,
          project: "Pier P-14 — Delhi-Meerut Elevated Corridor",
          milestonePayout: "₹14.5 Cr",
          source,
          automatedAction:
            "Critical acoustic screening result recorded • milestone payout hold recommended pending engineer verification",
        });
        if (created) {
          toast.error("Hollow acoustic response flagged", {
            description: "Critical review alert added to Risk Hub.",
          });
        }
      } else {
        toast.success("High-frequency tap response recorded", {
          description: "Acoustic screening result logged for engineer review.",
        });
      }
    },
    [addAcousticIncident],
  );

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
    const spectrum = new Uint8Array(activeAnalyser.frequencyBinCount);
    const waveform = new Uint8Array(activeAnalyser.fftSize);
    const timeDomain = new Float32Array(activeAnalyser.fftSize);
    let active = true;

    function render() {
      if (!active) return;
      activeAnalyser.getByteFrequencyData(spectrum);
      activeAnalyser.getByteTimeDomainData(waveform);
      activeAnalyser.getFloatTimeDomainData(timeDomain);

      const width = activeCanvas.width;
      const height = activeCanvas.height;
      drawingContext.clearRect(0, 0, width, height);
      drawingContext.fillStyle = "#071015";
      drawingContext.fillRect(0, 0, width, height);

      const midpoint = Math.floor(height / 2);
      const barWidth = width / spectrum.length;
      for (let index = 0; index < spectrum.length; index += 2) {
        const barHeight = (spectrum[index] / 255) * (midpoint - 24);
        const hue = 190 - (index / spectrum.length) * 150;
        drawingContext.fillStyle = `hsl(${hue} 90% 58%)`;
        drawingContext.fillRect(index * barWidth, midpoint - barHeight, barWidth * 1.7, barHeight);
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

      let peak = 0;
      for (const sample of timeDomain) peak = Math.max(peak, Math.abs(sample));
      const impactOnset = peak > 0.24 && previousPeakRef.current <= 0.24;
      previousPeakRef.current = peak;
      if (impactOnset && performance.now() - lastTapRef.current > 650) {
        let totalEnergy = 0;
        let highFrequencyEnergy = 0;
        let weightedFrequency = 0;
        for (let index = 1; index < spectrum.length; index += 1) {
          const energy = spectrum[index] * spectrum[index];
          const frequency =
            (index * activeAnalyser.context.sampleRate) / activeAnalyser.fftSize;
          totalEnergy += energy;
          weightedFrequency += frequency * energy;
          if (frequency >= 2500) highFrequencyEnergy += energy;
        }
        const centroid = totalEnergy > 0 ? weightedFrequency / totalEnergy : 0;
        const highFrequencyRatio =
          totalEnergy > 0 ? highFrequencyEnergy / totalEnergy : 0;
        lastTapRef.current = performance.now();
        recordInspection(
          highFrequencyRatio > 0.3 && centroid > 1500 ? "solid" : "hollow",
          centroid,
          "microphone",
        );
      }
      animationRef.current = requestAnimationFrame(render);
    }

    animationRef.current = requestAnimationFrame(render);
    return () => {
      active = false;
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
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
      setMicrophoneError("Microphone access requires HTTPS or localhost and a supported browser.");
      return;
    }

    let stream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      streamRef.current = stream;
      audioContextRef.current = audioContext;
      analyserRef.current = analyser;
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
      const message = error instanceof Error ? error.message : "Microphone access was denied.";
      setMicrophoneError(message);
      toast.error("Could not start the microphone analyzer.", { description: message });
    }
  }

  async function stopMicrophone() {
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    analyserRef.current = null;
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") await audioContext.close();
    setMicrophoneActive(false);
  }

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
            Field tap-test screening for site engineers and auditors before
            milestone payout release.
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
            <h2 className="text-sm font-semibold text-white">Impact-Echo Analyzer</h2>
            <p className="mt-0.5 text-[9px] text-gray-500">
              Web Audio API · AnalyserNode FFT size {FFT_SIZE} · browser-local processing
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
          {microphoneError && <p role="alert" className="mt-2 text-xs text-red-300">{microphoneError}</p>}
          {!microphoneActive && !microphoneError && (
            <p className="mt-2 text-[10px] text-gray-500">
              Grant microphone access for live tap-impact analysis, or use the stage-demo controls.
            </p>
          )}
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => recordInspection("solid", 3200, "simulation")}
          className="glass-card flex min-h-16 items-center justify-center gap-2 border border-emerald-400/25 p-4 text-left text-sm font-bold text-emerald-200 hover:bg-emerald-400/10"
          data-ocid="acoustic.demo.solid"
        >
          <CheckCircle size={17} />
          Simulate Solid Grade-A Pillar
        </button>
        <button
          type="button"
          onClick={() => recordInspection("hollow", 680, "simulation")}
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
            {latestResult.source === "simulation" ? "Stage-demo result" : "Microphone screening result"}
          </p>
          <h2 className="mt-1 text-lg font-bold">
            {latestResult.type === "solid"
              ? "SOLID REINFORCED CONCRETE (96% DENSITY)"
              : "HOLLOW SUBSTANDARD VOID DETECTED (42% DENSITY) — PAYMENT HOLD"}
          </h2>
          <p className="mt-1 text-[10px]">
            Spectral centroid: {latestResult.centroidHz} Hz · indicative acoustic
            screening only; verify with approved NDT and engineer inspection.
          </p>
        </section>
      )}

      <section className="glass-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-border/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <Waves size={15} className="text-primary" />
            <h2 className="text-sm font-semibold text-white">Acoustic Inspection Ledger</h2>
          </div>
          <span className="text-[9px] text-gray-500">{ledger.length} recorded tap{ledger.length === 1 ? "" : "s"}</span>
        </div>
        {ledger.length === 0 ? (
          <p className="p-4 text-xs text-gray-500">No tap-test results recorded yet.</p>
        ) : (
          <div className="divide-y divide-white/5">
            {ledger.map((entry) => (
              <article key={entry.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className={`text-xs font-bold ${entry.type === "solid" ? "text-emerald-200" : "text-red-200"}`}>
                    {entry.type === "solid"
                      ? "SOLID REINFORCED CONCRETE (96% DENSITY)"
                      : "HOLLOW SUBSTANDARD VOID DETECTED (42% DENSITY) — PAYMENT HOLD"}
                  </p>
                  <p className="mt-1 text-[9px] text-gray-500">
                    {new Date(entry.timestamp).toLocaleString("en-IN")} · {entry.source} · centroid {entry.centroidHz} Hz
                  </p>
                </div>
                {entry.type === "hollow" && (
                  <span className="rounded border border-red-400/30 px-2 py-1 text-[9px] font-bold text-red-200">
                    RISK HUB ALERT
                  </span>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <p className="flex items-start gap-2 text-[9px] leading-relaxed text-gray-500">
        <ShieldAlert size={12} className="mt-0.5 shrink-0" />
        Smartphone microphones and browser-side spectral heuristics are not
        calibrated structural testing equipment. Demo outcomes are simulated;
        do not release or withhold payment without qualified inspection.
      </p>
    </div>
  );
}
