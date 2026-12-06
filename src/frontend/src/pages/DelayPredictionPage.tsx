import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  CalendarDays,
  Check,
  ChevronRight,
  CloudFog,
  CloudRain,
  CloudSun,
  Construction,
  Landmark,
  type LucideIcon,
  ShieldAlert,
  ThermometerSun,
  Truck,
  Users,
  Wind,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Checkbox } from "../components/ui/checkbox";
import { useOrg } from "../context/OrgContext";
import { getOrgData } from "../data/orgData";

interface WeatherDay {
  date: string;
  rainMm: number;
  maxTempC: number;
  maxWindKmh: number;
  minVisibilityKm: number;
  fogHours: number;
}

interface WeatherForecast {
  days: WeatherDay[];
  source: "live" | "fallback";
  message: string;
}

interface ProjectProfile {
  id: string;
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  targetDate: string;
  baseSlippageDays: number;
  dailyBurnCr: number;
  clearanceBaselineDays: number;
  materials: {
    name: string;
    leadTimeDays: number;
    bufferDays: number;
    requiredBufferDays: number;
  }[];
  skilledLaborAvailability: number;
  craneUptime: number;
  clearances: { name: string; status: "PENDING" | "IN PROGRESS" | "CLEARED" }[];
  fallbackRain: number[];
}

interface StressInputs {
  weatherMultiplier: number;
  steelDelayDays: number;
  laborAvailability: number;
  equipmentUptime: number;
  additionalClearanceDays: number;
}

type ScenarioPreset = "baseline" | "monsoon" | "steel" | "custom";
type DelayDriver = "weather" | "materials" | "workforce" | "clearances";

interface MitigationOption {
  id: string;
  title: string;
  driver: DelayDriver;
  daysRecovered: number;
  implementationCostCr: number;
  rationale: string;
}

const PROJECTS: ProjectProfile[] = [
  {
    id: "delhi-meerut",
    name: "Delhi-Meerut Expressway",
    location: "Delhi NCR",
    latitude: 28.6139,
    longitude: 77.209,
    targetDate: "2027-10-31",
    baseSlippageDays: 11,
    dailyBurnCr: 0.42,
    clearanceBaselineDays: 14,
    materials: [
      { name: "Cement", leadTimeDays: 5, bufferDays: 8, requiredBufferDays: 7 },
      {
        name: "Structural steel",
        leadTimeDays: 21,
        bufferDays: 6,
        requiredBufferDays: 9,
      },
      {
        name: "Bitumen",
        leadTimeDays: 12,
        bufferDays: 7,
        requiredBufferDays: 6,
      },
    ],
    skilledLaborAvailability: 82,
    craneUptime: 86,
    clearances: [
      { name: "Land handover — Ghaziabad package", status: "IN PROGRESS" },
      { name: "Environmental NOC", status: "CLEARED" },
      { name: "Utility shifting — power & telecom", status: "PENDING" },
    ],
    fallbackRain: [9, 14, 4, 0, 21, 7, 12],
  },
  {
    id: "dwarka",
    name: "Dwarka Expressway",
    location: "Delhi NCR",
    latitude: 28.4595,
    longitude: 77.0266,
    targetDate: "2027-08-31",
    baseSlippageDays: 8,
    dailyBurnCr: 0.36,
    clearanceBaselineDays: 9,
    materials: [
      { name: "Cement", leadTimeDays: 4, bufferDays: 9, requiredBufferDays: 7 },
      {
        name: "Structural steel",
        leadTimeDays: 18,
        bufferDays: 8,
        requiredBufferDays: 9,
      },
      {
        name: "Bitumen",
        leadTimeDays: 10,
        bufferDays: 8,
        requiredBufferDays: 6,
      },
    ],
    skilledLaborAvailability: 87,
    craneUptime: 91,
    clearances: [
      { name: "Land handover — Sector 25", status: "CLEARED" },
      { name: "Environmental NOC", status: "CLEARED" },
      { name: "Utility shifting — water main", status: "IN PROGRESS" },
    ],
    fallbackRain: [7, 10, 2, 0, 18, 4, 9],
  },
  {
    id: "mumbai-coastal",
    name: "Mumbai Coastal Road",
    location: "Mumbai, Maharashtra",
    latitude: 19.076,
    longitude: 72.8777,
    targetDate: "2028-03-31",
    baseSlippageDays: 17,
    dailyBurnCr: 0.61,
    clearanceBaselineDays: 18,
    materials: [
      { name: "Cement", leadTimeDays: 6, bufferDays: 6, requiredBufferDays: 7 },
      {
        name: "Structural steel",
        leadTimeDays: 24,
        bufferDays: 5,
        requiredBufferDays: 9,
      },
      {
        name: "Bitumen",
        leadTimeDays: 16,
        bufferDays: 4,
        requiredBufferDays: 6,
      },
    ],
    skilledLaborAvailability: 76,
    craneUptime: 79,
    clearances: [
      { name: "Land / reclamation handover", status: "IN PROGRESS" },
      { name: "Coastal environmental NOC", status: "PENDING" },
      { name: "Utility shifting — marine corridor", status: "IN PROGRESS" },
    ],
    fallbackRain: [12, 19, 8, 2, 28, 13, 16],
  },
  {
    id: "bengaluru-metro",
    name: "Bengaluru Metro Phase 3",
    location: "Bengaluru, Karnataka",
    latitude: 12.9716,
    longitude: 77.5946,
    targetDate: "2028-06-30",
    baseSlippageDays: 13,
    dailyBurnCr: 0.49,
    clearanceBaselineDays: 16,
    materials: [
      { name: "Cement", leadTimeDays: 5, bufferDays: 7, requiredBufferDays: 7 },
      {
        name: "Structural steel",
        leadTimeDays: 22,
        bufferDays: 6,
        requiredBufferDays: 9,
      },
      {
        name: "Bitumen",
        leadTimeDays: 11,
        bufferDays: 8,
        requiredBufferDays: 6,
      },
    ],
    skilledLaborAvailability: 79,
    craneUptime: 83,
    clearances: [
      { name: "Land handover — North corridor", status: "IN PROGRESS" },
      { name: "Forest / environmental NOC", status: "PENDING" },
      { name: "Utility shifting — BWSSB / BESCOM", status: "PENDING" },
    ],
    fallbackRain: [6, 11, 5, 1, 16, 8, 13],
  },
];

const MITIGATIONS: MitigationOption[] = [
  {
    id: "admixture",
    title: "Switch to Fast-Curing Admixture Concrete",
    driver: "materials",
    daysRecovered: 4,
    implementationCostCr: 0.8,
    rationale: "Shortens cure-and-release cycle for concrete pours.",
  },
  {
    id: "secondary-steel",
    title: "Activate Secondary Steel Vendor in Ghaziabad",
    driver: "materials",
    daysRecovered: 5,
    implementationCostCr: 1.2,
    rationale: "Adds an alternate supply route for structural steel.",
  },
  {
    id: "night-shift",
    title: "Add Night-Shift Pre-Cast Assembly",
    driver: "workforce",
    daysRecovered: 3,
    implementationCostCr: 0.9,
    rationale:
      "Adds parallel production capacity during available work windows.",
  },
  {
    id: "utility-crew",
    title: "Fast-Track Utility Shifting Parallel Crew",
    driver: "clearances",
    daysRecovered: 6,
    implementationCostCr: 1.5,
    rationale: "Runs utility relocations and civil handover tasks in parallel.",
  },
];

function getFallbackForecast(project: ProjectProfile): WeatherForecast {
  const start = new Date();
  const days = project.fallbackRain.map((rainMm, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return {
      date: date.toISOString().slice(0, 10),
      rainMm,
      maxTempC: 28 + ((index + project.id.length) % 8),
      maxWindKmh: 16 + ((index * 3 + project.id.length) % 21),
      minVisibilityKm: index === 3 ? 0.8 : 4.2 + (index % 4),
      fogHours: index === 3 ? 2 : 0,
    };
  });
  return {
    days,
    source: "fallback",
    message:
      "Illustrative fallback values are shown; live forecast data is unavailable.",
  };
}

async function fetchForecast(
  project: ProjectProfile,
  signal: AbortSignal,
): Promise<WeatherForecast> {
  const params = new URLSearchParams({
    latitude: String(project.latitude),
    longitude: String(project.longitude),
    daily: "precipitation_sum,temperature_2m_max,wind_speed_10m_max",
    hourly: "visibility",
    forecast_days: "7",
    timezone: "auto",
  });
  const response = await fetch(
    `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(`Forecast service returned HTTP ${response.status}.`);
  }

  const payload = (await response.json()) as {
    daily?: {
      time?: string[];
      precipitation_sum?: number[];
      temperature_2m_max?: number[];
      wind_speed_10m_max?: number[];
    };
    hourly?: { time?: string[]; visibility?: number[] };
  };
  const { time, precipitation_sum, temperature_2m_max, wind_speed_10m_max } =
    payload.daily ?? {};
  if (
    !time?.length ||
    !precipitation_sum ||
    !temperature_2m_max ||
    !wind_speed_10m_max ||
    time.length < 7 ||
    precipitation_sum.length < 7 ||
    temperature_2m_max.length < 7 ||
    wind_speed_10m_max.length < 7
  ) {
    throw new Error("Forecast service returned incomplete daily data.");
  }

  const hourlyTimes = payload.hourly?.time ?? [];
  const hourlyVisibility = payload.hourly?.visibility ?? [];
  const days = time.slice(0, 7).map((date, index) => {
    const visibilityForDay = hourlyTimes.reduce<number[]>((values, hour, i) => {
      if (hour.startsWith(date) && Number.isFinite(hourlyVisibility[i])) {
        values.push(hourlyVisibility[i]);
      }
      return values;
    }, []);
    const minVisibilityMeters =
      visibilityForDay.length > 0 ? Math.min(...visibilityForDay) : 10_000;
    return {
      date,
      rainMm: precipitation_sum[index],
      maxTempC: temperature_2m_max[index],
      maxWindKmh: wind_speed_10m_max[index],
      minVisibilityKm: minVisibilityMeters / 1000,
      fogHours: visibilityForDay.filter((visibility) => visibility < 1000)
        .length,
    };
  });

  return {
    days,
    source: "live",
    message:
      "7-day Open-Meteo forecast · updated for selected project location.",
  };
}

function formatDate(
  date: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(
    "en-IN",
    options ?? { day: "2-digit", month: "short" },
  );
}

function formatCompletionDate(targetDate: string, days: number): string {
  const completion = new Date(`${targetDate}T12:00:00Z`);
  completion.setUTCDate(completion.getUTCDate() + days);
  return completion.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function RangeControl({
  label,
  value,
  min,
  max,
  unit,
  onChange,
  step = 1,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (value: number) => void;
  step?: number;
}) {
  return (
    <label className="block space-y-2">
      <span className="flex items-center justify-between gap-3 text-xs">
        <span className="text-gray-300">{label}</span>
        <span className="font-mono font-semibold text-primary">
          {value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        className="w-full accent-cyan-400"
      />
      <span className="flex justify-between font-mono text-[10px] text-gray-500">
        <span>
          {min}
          {unit}
        </span>
        <span>
          {max}
          {unit}
        </span>
      </span>
    </label>
  );
}

export default function DelayPredictionPage() {
  const { selectedOrg } = useOrg();
  const orgData = getOrgData(selectedOrg.key);
  const [selectedProjectId, setSelectedProjectId] = useState(PROJECTS[0].id);
  const [forecast, setForecast] = useState<WeatherForecast>(
    getFallbackForecast(PROJECTS[0]),
  );
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [stress, setStress] = useState<StressInputs>({
    weatherMultiplier: 1,
    steelDelayDays: 0,
    laborAvailability: PROJECTS[0].skilledLaborAvailability,
    equipmentUptime: PROJECTS[0].craneUptime,
    additionalClearanceDays: 0,
  });
  const [activePreset, setActivePreset] = useState<ScenarioPreset>("baseline");
  const [selectedMitigations, setSelectedMitigations] = useState<string[]>([]);
  const [planApplied, setPlanApplied] = useState(false);

  const project =
    PROJECTS.find((item) => item.id === selectedProjectId) ?? PROJECTS[0];

  useEffect(() => {
    const controller = new AbortController();
    setWeatherLoading(true);
    setForecast(getFallbackForecast(project));

    void fetchForecast(project, controller.signal)
      .then((liveForecast) => setForecast(liveForecast))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setForecast({
          ...getFallbackForecast(project),
          message:
            error instanceof Error
              ? `${error.message} Illustrative fallback values are shown.`
              : "Live forecast unavailable. Illustrative fallback values are shown.",
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) setWeatherLoading(false);
      });

    return () => controller.abort();
  }, [project]);

  const weatherMetrics = useMemo(() => {
    const rainTotal = forecast.days.reduce((sum, day) => sum + day.rainMm, 0);
    const rainDays = forecast.days.filter((day) => day.rainMm >= 10).length;
    const heatDays = forecast.days.filter((day) => day.maxTempC >= 38).length;
    const highWindDays = forecast.days.filter(
      (day) => day.maxWindKmh >= 35,
    ).length;
    const fogHours = forecast.days.reduce((sum, day) => sum + day.fogHours, 0);
    const weatherDays = Math.min(
      45,
      Math.round(
        (rainDays * 1.5 + heatDays + highWindDays * 0.75 + fogHours * 0.4) *
          stress.weatherMultiplier,
      ),
    );
    return {
      rainTotal,
      rainDays,
      heatDays,
      highWindDays,
      fogHours,
      weatherDays,
    };
  }, [forecast, stress.weatherMultiplier]);

  const materialMetrics = useMemo(() => {
    const materialShortfallDays = project.materials.reduce((sum, material) => {
      const buffer =
        material.bufferDays -
        (material.name === "Structural steel" ? stress.steelDelayDays : 0);
      return sum + Math.max(0, material.requiredBufferDays - buffer);
    }, 0);
    const delayDays = Math.ceil(
      materialShortfallDays * 0.6 + stress.steelDelayDays * 0.7,
    );
    return { materialShortfallDays, delayDays };
  }, [project, stress.steelDelayDays]);

  const workforceDays = Math.round(
    Math.max(0, 85 - stress.laborAvailability) * 0.25 +
      Math.max(0, 90 - stress.equipmentUptime) * 0.22,
  );
  const clearanceDays =
    project.clearanceBaselineDays + stress.additionalClearanceDays;
  const driverDays: Record<DelayDriver, number> = {
    weather: weatherMetrics.weatherDays,
    materials: materialMetrics.delayDays,
    workforce: workforceDays,
    clearances: clearanceDays,
  };
  const totalSlippageDays =
    project.baseSlippageDays +
    Object.values(driverDays).reduce((a, b) => a + b, 0);
  const selectedOptions = MITIGATIONS.filter((option) =>
    selectedMitigations.includes(option.id),
  );
  const grossDaysRecovered = selectedOptions.reduce(
    (sum, option) => sum + option.daysRecovered,
    0,
  );
  const daysRecovered = Math.min(totalSlippageDays, grossDaysRecovered);
  const revisedSlippageDays = Math.max(0, totalSlippageDays - daysRecovered);
  const grossCostSavedCr = daysRecovered * project.dailyBurnCr;
  const implementationCostCr = selectedOptions.reduce(
    (sum, option) => sum + option.implementationCostCr,
    0,
  );
  const netCostSavedCr = Math.max(0, grossCostSavedCr - implementationCostCr);
  const estimatedOverrunCr = totalSlippageDays * project.dailyBurnCr;
  const revisedOverrunCr = revisedSlippageDays * project.dailyBurnCr;

  const driverScores: Record<DelayDriver, number> = {
    weather: Math.min(
      100,
      20 + weatherMetrics.weatherDays * 5 + weatherMetrics.rainDays * 3,
    ),
    materials: Math.min(100, 20 + materialMetrics.delayDays * 7),
    workforce: Math.min(
      100,
      18 +
        Math.max(0, 85 - stress.laborAvailability) * 2 +
        Math.max(0, 90 - stress.equipmentUptime) * 1.5,
    ),
    clearances: Math.min(100, 20 + clearanceDays * 3),
  };
  const rankedMitigations = [...MITIGATIONS].sort(
    (a, b) => driverScores[b.driver] - driverScores[a.driver],
  );
  const riskTimeline = [
    {
      week: 1,
      phase: "Outdoor earthworks",
      driver: "weather" as const,
      detail: `${weatherMetrics.rainDays} heavy-rain days · ${weatherMetrics.fogHours} dense-fog hours in forecast`,
    },
    {
      week: 2,
      phase: "Cement & foundation pours",
      driver: "materials" as const,
      detail: `Cement buffer ${project.materials[0].bufferDays} days · lead time ${project.materials[0].leadTimeDays} days`,
    },
    {
      week: 3,
      phase: "Steel package erection",
      driver: "materials" as const,
      detail: `Steel buffer ${Math.max(0, project.materials[1].bufferDays - stress.steelDelayDays)} days · ${stress.steelDelayDays} stress-delay days`,
    },
    {
      week: 4,
      phase: "Utilities & land handover",
      driver: "clearances" as const,
      detail: `${project.clearanceBaselineDays + stress.additionalClearanceDays} estimated clearance days`,
    },
    {
      week: 5,
      phase: "Pre-cast & systems installation",
      driver: "workforce" as const,
      detail: `${stress.laborAvailability}% skilled labor · ${stress.equipmentUptime}% equipment uptime`,
    },
    {
      week: 6,
      phase: "Testing & commissioning",
      driver: "clearances" as const,
      detail: "Downstream handover depends on package and utility close-out",
    },
  ];
  const rankedDriverLabels: { driver: DelayDriver; label: string }[] = [
    { driver: "weather", label: "Weather exposure" },
    { driver: "materials", label: "Supply chain & materials" },
    { driver: "workforce", label: "Workforce & equipment" },
    { driver: "clearances", label: "Regulatory clearances" },
  ];

  function applyPreset(preset: ScenarioPreset) {
    setActivePreset(preset);
    setPlanApplied(false);
    if (preset === "baseline") {
      setStress({
        weatherMultiplier: 1,
        steelDelayDays: 0,
        laborAvailability: project.skilledLaborAvailability,
        equipmentUptime: project.craneUptime,
        additionalClearanceDays: 0,
      });
    } else if (preset === "monsoon") {
      setStress({
        weatherMultiplier: 2.2,
        steelDelayDays: 0,
        laborAvailability: Math.max(45, project.skilledLaborAvailability - 8),
        equipmentUptime: Math.max(45, project.craneUptime - 10),
        additionalClearanceDays: 2,
      });
    } else {
      setStress({
        weatherMultiplier: 1,
        steelDelayDays: 21,
        laborAvailability: project.skilledLaborAvailability,
        equipmentUptime: project.craneUptime,
        additionalClearanceDays: 0,
      });
    }
  }

  function updateStress(key: keyof StressInputs, value: number) {
    setActivePreset("custom");
    setPlanApplied(false);
    setStress((current) => ({ ...current, [key]: value }));
  }

  function selectProject(id: string) {
    const nextProject = PROJECTS.find((item) => item.id === id);
    if (!nextProject) return;
    setSelectedProjectId(id);
    setStress({
      weatherMultiplier: 1,
      steelDelayDays: 0,
      laborAvailability: nextProject.skilledLaborAvailability,
      equipmentUptime: nextProject.craneUptime,
      additionalClearanceDays: 0,
    });
    setActivePreset("baseline");
    setSelectedMitigations([]);
    setPlanApplied(false);
  }

  function toggleMitigation(id: string, checked: boolean) {
    setSelectedMitigations((current) =>
      checked
        ? [...current, id]
        : current.filter((selectedId) => selectedId !== id),
    );
    setPlanApplied(false);
  }

  function applySelectedPlan() {
    setPlanApplied(true);
    toast.success("Mitigation plan applied to this scenario", {
      description:
        "Updated forecast reflects this local simulation; no project records were changed.",
    });
  }

  return (
    <main
      className="min-h-full space-y-5 p-4 md:p-6"
      style={{ background: "#0A0C0F" }}
      data-ocid="delay_prediction.page"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs text-gray-500">
            <Bot size={14} className="text-primary" />
            INTELLIGENCE MODULES
            <ChevronRight size={12} />
            EXECUTION FORECAST
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Delay Prediction
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            Multi-factor schedule risk, stress scenarios, and mitigation
            planning
          </p>
        </div>
        <div className="flex min-w-[250px] flex-col gap-1">
          <label htmlFor="delay-project" className="text-label">
            Selected project
          </label>
          <select
            id="delay-project"
            value={selectedProjectId}
            onChange={(event) => selectProject(event.currentTarget.value)}
            className="h-10 rounded-md border border-primary/20 bg-[#111820] px-3 text-sm text-white outline-none focus:border-primary"
            data-ocid="delay_prediction.project_select"
          >
            {PROJECTS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <span className="text-[11px] text-gray-500">
            {project.location} · baseline target{" "}
            {formatDate(project.targetDate, {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </span>
        </div>
      </header>

      <section
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        data-ocid="delay_prediction.summary_cards"
      >
        <MetricCard
          label="Total Schedule Slippage"
          value={`${totalSlippageDays} days`}
          detail={`${daysRecovered} days recovered in selected plan`}
          tone={totalSlippageDays > 30 ? "critical" : "warning"}
          icon={CalendarDays}
        />
        <MetricCard
          label="Revised Completion Date"
          value={formatCompletionDate(project.targetDate, revisedSlippageDays)}
          detail={`Baseline ${formatDate(project.targetDate, { month: "short", year: "numeric" })}`}
          tone="primary"
          icon={CalendarDays}
        />
        <MetricCard
          label="Estimated Cost Overrun"
          value={`₹${estimatedOverrunCr.toFixed(1)} Cr`}
          detail={
            selectedOptions.length > 0
              ? `After plan: ₹${revisedOverrunCr.toFixed(1)} Cr`
              : `${project.dailyBurnCr.toFixed(2)} Cr / schedule day`
          }
          tone="critical"
          icon={ArrowUpRight}
        />
        <MetricCard
          label="Selected Plan · Cost Saved"
          value={`₹${netCostSavedCr.toFixed(1)} Cr`}
          detail={`${daysRecovered} days recovered · ₹${implementationCostCr.toFixed(1)} Cr plan cost`}
          tone="success"
          icon={ArrowDownRight}
        />
      </section>

      <div
        role="note"
        className="flex gap-3 rounded-lg border px-4 py-3 text-xs leading-relaxed"
        style={{
          background: "rgba(255,179,0,0.06)",
          borderColor: "rgba(255,179,0,0.2)",
          color: "#D8C27B",
        }}
      >
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        <p>
          Planning estimate, not a committed project forecast. Weather is
          fetched from Open-Meteo when available; workforce, materials,
          clearances, schedule burn, and mitigation impacts are illustrative
          scenario inputs and should be replaced with verified project controls
          data.
        </p>
      </div>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(330px,0.8fr)]">
        <div className="space-y-5">
          <Panel
            icon={CloudSun}
            title="Live Weather Forecast"
            detail={project.location}
            action={
              <span
                className={
                  forecast.source === "live" ? "badge-success" : "badge-warning"
                }
              >
                {weatherLoading
                  ? "UPDATING"
                  : forecast.source === "live"
                    ? "OPEN-METEO LIVE"
                    : "FALLBACK"}
              </span>
            }
          >
            <p className="mb-3 text-xs text-gray-400">{forecast.message}</p>
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <WeatherMetric
                icon={CloudRain}
                label="7-day rainfall"
                value={`${weatherMetrics.rainTotal.toFixed(1)} mm`}
              />
              <WeatherMetric
                icon={ThermometerSun}
                label="Extreme heat"
                value={`${weatherMetrics.heatDays} days ≥38°C`}
              />
              <WeatherMetric
                icon={Wind}
                label="High wind"
                value={`${weatherMetrics.highWindDays} days ≥35 km/h`}
              />
              <WeatherMetric
                icon={CloudFog}
                label="Dense fog"
                value={`${weatherMetrics.fogHours} hrs <1 km`}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="text-label">
                  <tr>
                    <th className="px-2 py-2">Day</th>
                    <th className="px-2 py-2">Rain</th>
                    <th className="px-2 py-2">Max temp</th>
                    <th className="px-2 py-2">Max wind</th>
                    <th className="px-2 py-2">Min visibility</th>
                  </tr>
                </thead>
                <tbody>
                  {forecast.days.map((day) => (
                    <tr
                      key={day.date}
                      className="border-t border-border/40 text-gray-300"
                    >
                      <td className="px-2 py-2 font-medium">
                        {formatDate(day.date)}
                      </td>
                      <td
                        className={
                          day.rainMm >= 10
                            ? "px-2 py-2 text-amber-300"
                            : "px-2 py-2"
                        }
                      >
                        {day.rainMm.toFixed(1)} mm
                      </td>
                      <td
                        className={
                          day.maxTempC >= 38
                            ? "px-2 py-2 text-red-300"
                            : "px-2 py-2"
                        }
                      >
                        {day.maxTempC.toFixed(1)}°C
                      </td>
                      <td
                        className={
                          day.maxWindKmh >= 35
                            ? "px-2 py-2 text-amber-300"
                            : "px-2 py-2"
                        }
                      >
                        {day.maxWindKmh.toFixed(0)} km/h
                      </td>
                      <td
                        className={
                          day.minVisibilityKm < 1
                            ? "px-2 py-2 text-amber-300"
                            : "px-2 py-2"
                        }
                      >
                        {day.minVisibilityKm.toFixed(1)} km
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel
              icon={Truck}
              title="Supply Chain & Material Lead Time"
              detail="Delivery buffer status"
            >
              <div className="space-y-3">
                {project.materials.map((material) => {
                  const stressDelay =
                    material.name === "Structural steel"
                      ? stress.steelDelayDays
                      : 0;
                  const bufferDays = Math.max(
                    0,
                    material.bufferDays - stressDelay,
                  );
                  const atRisk = bufferDays < material.requiredBufferDays;
                  return (
                    <div
                      key={material.name}
                      className="flex items-center justify-between gap-3 border-b border-border/40 pb-3 last:border-0 last:pb-0"
                    >
                      <div>
                        <p className="text-xs font-semibold text-gray-200">
                          {material.name}
                        </p>
                        <p className="mt-1 text-[11px] text-gray-500">
                          Lead {material.leadTimeDays + stressDelay} days ·
                          buffer {bufferDays} / {material.requiredBufferDays}{" "}
                          days
                        </p>
                      </div>
                      <span
                        className={atRisk ? "badge-warning" : "badge-success"}
                      >
                        {atRisk ? "AT RISK" : "BUFFERED"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Panel>

            <Panel
              icon={Users}
              title="Workforce & Equipment"
              detail="Utilization scenario"
            >
              <div className="space-y-4">
                <RangeControl
                  label="Skilled labor availability"
                  value={stress.laborAvailability}
                  min={35}
                  max={100}
                  unit="%"
                  onChange={(value) => updateStress("laborAvailability", value)}
                />
                <RangeControl
                  label="Heavy machinery / crane uptime"
                  value={stress.equipmentUptime}
                  min={35}
                  max={100}
                  unit="%"
                  onChange={(value) => updateStress("equipmentUptime", value)}
                />
                <p className="text-[11px] text-gray-500">
                  Baseline workforce: {project.skilledLaborAvailability}% ·
                  equipment: {project.craneUptime}%
                </p>
              </div>
            </Panel>
          </div>

          <Panel
            icon={Landmark}
            title="Regulatory & Utility Clearances"
            detail={`${clearanceDays} modeled hold days`}
          >
            <div className="grid gap-2 md:grid-cols-3">
              {project.clearances.map((clearance) => (
                <div
                  key={clearance.name}
                  className="rounded-md border border-border/50 bg-black/20 p-3"
                >
                  <p className="text-xs font-medium text-gray-200">
                    {clearance.name}
                  </p>
                  <span
                    className={`mt-2 inline-flex ${clearance.status === "CLEARED" ? "badge-success" : clearance.status === "PENDING" ? "badge-critical" : "badge-warning"}`}
                  >
                    {clearance.status}
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        </div>

        <aside className="space-y-5">
          <Panel
            icon={Construction}
            title="What-If Stress Simulator"
            detail="Scenario controls"
          >
            <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
              <PresetButton
                active={activePreset === "baseline"}
                onClick={() => applyPreset("baseline")}
              >
                Normal Baseline
              </PresetButton>
              <PresetButton
                active={activePreset === "monsoon"}
                onClick={() => applyPreset("monsoon")}
              >
                Heavy Monsoon Spell
              </PresetButton>
              <PresetButton
                active={activePreset === "steel"}
                onClick={() => applyPreset("steel")}
              >
                Steel Supply Delay
              </PresetButton>
            </div>
            <div className="space-y-4">
              <RangeControl
                label="Weather exposure multiplier"
                value={stress.weatherMultiplier}
                min={0.5}
                max={2.5}
                step={0.1}
                unit="×"
                onChange={(value) => updateStress("weatherMultiplier", value)}
              />
              <RangeControl
                label="Additional steel arrival delay"
                value={stress.steelDelayDays}
                min={0}
                max={30}
                unit=" days"
                onChange={(value) => updateStress("steelDelayDays", value)}
              />
              <RangeControl
                label="Skilled labor availability"
                value={stress.laborAvailability}
                min={35}
                max={100}
                unit="%"
                onChange={(value) => updateStress("laborAvailability", value)}
              />
              <RangeControl
                label="Crane / machinery uptime"
                value={stress.equipmentUptime}
                min={35}
                max={100}
                unit="%"
                onChange={(value) => updateStress("equipmentUptime", value)}
              />
              <RangeControl
                label="Additional clearance delay"
                value={stress.additionalClearanceDays}
                min={0}
                max={45}
                unit=" days"
                onChange={(value) =>
                  updateStress("additionalClearanceDays", value)
                }
              />
            </div>
          </Panel>

          <Panel
            icon={ShieldAlert}
            title="Active Delay Drivers"
            detail="Ranked by modeled impact"
          >
            <div className="space-y-3">
              {rankedDriverLabels
                .sort((a, b) => driverScores[b.driver] - driverScores[a.driver])
                .map(({ driver, label }) => (
                  <div key={driver}>
                    <div className="mb-1 flex justify-between gap-3 text-xs">
                      <span className="text-gray-300">{label}</span>
                      <span className="font-mono text-primary">
                        +{driverDays[driver]} days
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-700 to-cyan-300"
                        style={{
                          width: `${driverScores[driver]}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          </Panel>
        </aside>
      </section>

      <Panel
        icon={CalendarDays}
        title="Upcoming Risk Timeline"
        detail="Indicative work-package sequence · next six weeks"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {riskTimeline.map((item) => {
            const score = driverScores[item.driver];
            const highRisk = score >= 65;
            return (
              <div
                key={item.week}
                className="rounded-lg border border-border/50 bg-black/20 p-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] tracking-wide text-gray-500">
                    WEEK {String(item.week).padStart(2, "0")}
                  </span>
                  <span
                    className={
                      highRisk
                        ? "badge-critical"
                        : score >= 40
                          ? "badge-warning"
                          : "badge-success"
                    }
                  >
                    {highRisk
                      ? "HIGH BOTTLENECK"
                      : score >= 40
                        ? "WATCH"
                        : "MANAGEABLE"}
                  </span>
                </div>
                <p className="text-sm font-semibold text-gray-100">
                  {item.phase}
                </p>
                <p className="mt-1 min-h-8 text-[11px] leading-relaxed text-gray-500">
                  {item.detail}
                </p>
                <div className="mt-3 h-1.5 rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full ${highRisk ? "bg-red-500" : score >= 40 ? "bg-amber-400" : "bg-emerald-400"}`}
                    style={{ width: `${score}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel
        icon={Bot}
        title="Ranked Mitigation Options"
        detail="Select a combination to model schedule and cost impact"
        action={
          <span className="font-mono text-xs text-gray-500">
            {selectedOptions.length} SELECTED
          </span>
        }
      >
        <div className="grid gap-3 lg:grid-cols-2">
          {rankedMitigations.map((option, index) => {
            const checked = selectedMitigations.includes(option.id);
            return (
              <div
                key={option.id}
                className={`flex cursor-pointer gap-3 rounded-lg border p-3 transition-smooth ${
                  checked
                    ? "border-primary/50 bg-primary/5"
                    : "border-border/50 bg-black/20 hover:border-primary/25"
                }`}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={(value) =>
                    toggleMitigation(option.id, value === true)
                  }
                  aria-label={`Select mitigation: ${option.title}`}
                  data-ocid={`delay_prediction.mitigation.${index + 1}`}
                  className="mt-0.5"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gray-100">
                      {index + 1}. {option.title}
                    </span>
                    <span className="font-mono text-xs text-emerald-300">
                      −{option.daysRecovered} days
                    </span>
                  </span>
                  <span className="mt-1 block text-[11px] leading-relaxed text-gray-400">
                    {option.rationale}
                  </span>
                  <span className="mt-1 block text-[10px] text-gray-500">
                    Driver: {option.driver} · estimated implementation ₹
                    {option.implementationCostCr.toFixed(1)} Cr
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-4">
          <div className="flex flex-wrap gap-5">
            <div>
              <p className="text-label">Days recovered</p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-300">
                {daysRecovered}
              </p>
            </div>
            <div>
              <p className="text-label">Estimated cost saved</p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-300">
                ₹{netCostSavedCr.toFixed(1)} Cr
              </p>
            </div>
            <div>
              <p className="text-label">Revised completion</p>
              <p className="mt-1 font-mono text-sm text-gray-200">
                {formatCompletionDate(project.targetDate, revisedSlippageDays)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={applySelectedPlan}
            disabled={selectedOptions.length === 0}
            className="btn-primary inline-flex min-h-11 items-center gap-2 px-4 disabled:cursor-not-allowed disabled:opacity-50"
            data-ocid="delay_prediction.apply_plan"
          >
            <Check size={15} />
            {planApplied ? "Plan Applied to Scenario" : "Apply Selected Plan"}
          </button>
        </div>
        <p className="mt-3 text-[10px] text-gray-500">
          Simulation only. Applying a plan updates this scenario and does not
          dispatch crews, commit funds, or change project records.
        </p>
      </Panel>

      <div className="flex items-center justify-between gap-4 border-t border-border/40 pt-3">
        <span className="text-[10px] text-gray-500">
          Data context: {selectedOrg.shortLabel} · {orgData.projects.length}{" "}
          active portfolio projects
        </span>
        <Link
          to="/app/execution"
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          Execution Intelligence <ChevronRight size={13} />
        </Link>
      </div>
    </main>
  );
}

function MetricCard({
  label,
  value,
  detail,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  detail: string;
  tone: "critical" | "warning" | "primary" | "success";
  icon: LucideIcon;
}) {
  const tones = {
    critical: {
      color: "#FF6B6B",
      background: "rgba(255,61,0,0.07)",
      border: "rgba(255,61,0,0.2)",
    },
    warning: {
      color: "#FFB300",
      background: "rgba(255,179,0,0.07)",
      border: "rgba(255,179,0,0.2)",
    },
    primary: {
      color: "#00D4FF",
      background: "rgba(0,212,255,0.06)",
      border: "rgba(0,212,255,0.18)",
    },
    success: {
      color: "#00E676",
      background: "rgba(0,230,118,0.06)",
      border: "rgba(0,230,118,0.18)",
    },
  };
  const style = tones[tone];
  return (
    <div
      className="rounded-lg border p-4 backdrop-blur-sm"
      style={{ background: style.background, borderColor: style.border }}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-label">{label}</p>
        <Icon size={15} style={{ color: style.color }} />
      </div>
      <p
        className="mt-3 font-mono text-xl font-bold"
        style={{ color: style.color }}
      >
        {value}
      </p>
      <p className="mt-1 text-[10px] text-gray-500">{detail}</p>
    </div>
  );
}

function Panel({
  icon: Icon,
  title,
  detail,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="glass-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
        <div className="flex items-center gap-2">
          <Icon size={15} className="text-primary" />
          <div>
            <h2 className="text-sm font-semibold text-gray-100">{title}</h2>
            {detail && (
              <p className="mt-0.5 text-[10px] text-gray-500">{detail}</p>
            )}
          </div>
        </div>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function WeatherMetric({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-md border border-border/50 bg-black/20 p-2.5">
      <div className="flex items-center gap-1.5 text-[10px] text-gray-500">
        <Icon size={12} className="text-primary" />
        {label}
      </div>
      <p className="mt-1.5 font-mono text-xs font-semibold text-gray-100">
        {value}
      </p>
    </div>
  );
}

function PresetButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-9 rounded border px-2 py-1.5 text-[10px] font-semibold transition-smooth ${
        active
          ? "border-primary/50 bg-primary/10 text-primary"
          : "border-border/50 bg-black/20 text-gray-400 hover:border-primary/30 hover:text-gray-200"
      }`}
    >
      {children}
    </button>
  );
}
