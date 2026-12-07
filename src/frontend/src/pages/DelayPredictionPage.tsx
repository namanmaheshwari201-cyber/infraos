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
import { useRiskAlerts } from "../context/RiskAlertContext";
import { getOrgData } from "../data/orgData";

interface WeatherDay {
  date: string;
  rainMm: number;
  maxTempC: number;
  maxWindKmh: number;
  minVisibilityKm: number;
  fogHours: number;
  weatherCode: number;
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
  baselineBudgetCr: number;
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
  rainfallIntensity: number;
  materialLeadTimeDelayDays: number;
  laborAvailability: number;
  equipmentUptime: number;
  additionalClearanceDays: number;
  scenarioDelayDays: number;
}

type ScenarioPreset = "baseline" | "monsoon" | "steel" | "fog" | "custom";
type DelayDriver = "weather" | "materials" | "workforce" | "clearances";

interface MitigationOption {
  id: string;
  title: string;
  driver: DelayDriver;
  daysRecovered: number;
  costSavedCr: number;
  rationale: string;
}

const PROJECTS: ProjectProfile[] = [
  {
    id: "delhi-meerut",
    name: "Delhi-Meerut Expressway Pkg-4 (Ghaziabad)",
    location: "Ghaziabad, Uttar Pradesh",
    latitude: 28.6139,
    longitude: 77.209,
    targetDate: "2027-10-31",
    baselineBudgetCr: 3500,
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
    name: "Dwarka Expressway Tunnel & Flyover (Gurugram)",
    location: "Gurugram, Haryana",
    latitude: 28.4595,
    longitude: 77.0266,
    targetDate: "2027-08-31",
    baselineBudgetCr: 9100,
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
    name: "Mumbai Coastal Road Phase-2 (Mumbai)",
    location: "Mumbai, Maharashtra",
    latitude: 19.076,
    longitude: 72.8777,
    targetDate: "2028-03-31",
    baselineBudgetCr: 12800,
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
    id: "chenab-bridge",
    name: "Chenab Rail Corridor Bridge (Jammu)",
    location: "Jammu and Kashmir",
    latitude: 33.15,
    longitude: 75.03,
    targetDate: "2027-12-31",
    baselineBudgetCr: 37000,
    baseSlippageDays: 13,
    dailyBurnCr: 0.72,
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
    fallbackRain: [3, 8, 12, 4, 17, 6, 9],
  },
];

const MITIGATIONS: MitigationOption[] = [
  {
    id: "rapid-hardening",
    title: "Rapid-Hardening Concrete Mix",
    driver: "materials",
    daysRecovered: 5,
    costSavedCr: 3.2,
    rationale: "Shortens cure-and-release cycle for concrete pours.",
  },
  {
    id: "secondary-steel",
    title: "Secondary Ghaziabad Steel Vendor",
    driver: "materials",
    daysRecovered: 4,
    costSavedCr: 2.6,
    rationale: "Adds an alternate supply route for structural steel.",
  },
  {
    id: "night-shift",
    title: "Night-Shift Pre-Cast Assembly",
    driver: "workforce",
    daysRecovered: 6,
    costSavedCr: 4.1,
    rationale:
      "Adds parallel production capacity during available work windows.",
  },
  {
    id: "dewatering-pumps",
    title: "High-Capacity Dewatering Pumps",
    driver: "weather",
    daysRecovered: 3,
    costSavedCr: 1.9,
    rationale:
      "Reduces water ingress and restores work areas after heavy rain.",
  },
  {
    id: "utility-crew",
    title: "Fast-Track Utility Shifting Parallel Crew",
    driver: "clearances",
    daysRecovered: 6,
    costSavedCr: 3.5,
    rationale: "Runs utility relocations and civil handover tasks in parallel.",
  },
];

function getFallbackForecast(
  project: ProjectProfile,
  todayKey = getLocalDateKey(new Date()),
): WeatherForecast {
  const start = new Date(`${todayKey}T12:00:00`);
  const days = project.fallbackRain.map((rainMm, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return {
      date: getLocalDateKey(date),
      rainMm,
      maxTempC: 28 + ((index + project.id.length) % 8),
      maxWindKmh: 16 + ((index * 3 + project.id.length) % 21),
      minVisibilityKm: index === 3 ? 0.8 : 4.2 + (index % 4),
      fogHours: index === 3 ? 2 : 0,
      weatherCode: index === 3 ? 45 : rainMm >= 10 ? 61 : 3,
    };
  });
  return {
    days,
    source: "fallback",
    message:
      "Illustrative fallback values are shown; live forecast data is unavailable.",
  };
}

function getLocalDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getRollingDateKeys(todayKey: string) {
  const start = new Date(`${todayKey}T12:00:00`);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return getLocalDateKey(date);
  });
}

function formatForecastDate(date: string, todayKey: string) {
  const parsedDate = new Date(`${date}T12:00:00`);
  const formattedDate = parsedDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  if (date === todayKey) return `Today • ${formattedDate}`;
  return `${parsedDate.toLocaleDateString("en-US", { weekday: "short" })} • ${formattedDate}`;
}

function getSiteWorkHaltRisk(day: WeatherDay) {
  const riskPoints =
    (day.rainMm >= 20 ? 2 : day.rainMm >= 10 ? 1 : 0) +
    (day.minVisibilityKm < 1 ? 2 : 0) +
    (day.fogHours >= 2 ? 1 : 0) +
    (day.maxWindKmh >= 45 ? 1 : 0) +
    (day.maxTempC >= 40 ? 1 : 0);
  if (riskPoints >= 4) return { label: "High", className: "text-red-300" };
  if (riskPoints >= 2)
    return { label: "Elevated", className: "text-amber-300" };
  return { label: "Low", className: "text-emerald-300" };
}

async function fetchForecast(
  project: ProjectProfile,
  signal: AbortSignal,
  todayKey: string,
): Promise<WeatherForecast> {
  const params = new URLSearchParams({
    latitude: String(project.latitude),
    longitude: String(project.longitude),
    daily:
      "temperature_2m_max,precipitation_sum,wind_speed_10m_max,weather_code",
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
      weather_code?: number[];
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
    !payload.daily?.weather_code ||
    time.length < 7 ||
    precipitation_sum.length < 7 ||
    temperature_2m_max.length < 7 ||
    wind_speed_10m_max.length < 7 ||
    payload.daily.weather_code.length < 7 ||
    time.slice(0, 7).some((date) => typeof date !== "string") ||
    precipitation_sum.slice(0, 7).some((value) => !Number.isFinite(value)) ||
    temperature_2m_max.slice(0, 7).some((value) => !Number.isFinite(value)) ||
    wind_speed_10m_max.slice(0, 7).some((value) => !Number.isFinite(value)) ||
    payload.daily.weather_code
      .slice(0, 7)
      .some((value) => !Number.isFinite(value))
  ) {
    throw new Error("Forecast service returned incomplete daily data.");
  }

  const hourlyTimes = payload.hourly?.time ?? [];
  const hourlyVisibility = payload.hourly?.visibility ?? [];
  const fallbackDays = getFallbackForecast(project, todayKey).days;
  const liveDays = new Map(
    time.map((date, index) => {
      const visibilityForDay = hourlyTimes.reduce<number[]>(
        (values, hour, i) => {
          if (hour.startsWith(date) && Number.isFinite(hourlyVisibility[i])) {
            values.push(hourlyVisibility[i]);
          }
          return values;
        },
        [],
      );
      const minVisibilityMeters =
        visibilityForDay.length > 0 ? Math.min(...visibilityForDay) : 10_000;
      return [
        date,
        {
          date,
          rainMm: precipitation_sum[index],
          maxTempC: temperature_2m_max[index],
          maxWindKmh: wind_speed_10m_max[index],
          minVisibilityKm: minVisibilityMeters / 1000,
          fogHours: visibilityForDay.filter((visibility) => visibility < 1000)
            .length,
          weatherCode: payload.daily?.weather_code?.[index] ?? 0,
        },
      ] as const;
    }),
  );
  const fallbackByDate = new Map(
    fallbackDays.map((day) => [day.date, day] as const),
  );
  const days = getRollingDateKeys(todayKey).map((date) => {
    const day = liveDays.get(date) ?? fallbackByDate.get(date);
    if (!day) {
      throw new Error(
        "Forecast service could not provide the rolling 7-day window.",
      );
    }
    return day;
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
  const { addScheduleMitigationIncident } = useRiskAlerts();
  const orgData = getOrgData(selectedOrg.key);
  const [selectedProjectId, setSelectedProjectId] = useState(PROJECTS[0].id);
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey(new Date()));
  const [forecast, setForecast] = useState<WeatherForecast>(
    getFallbackForecast(PROJECTS[0]),
  );
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [stress, setStress] = useState<StressInputs>({
    rainfallIntensity: 1,
    materialLeadTimeDelayDays: 0,
    laborAvailability: PROJECTS[0].skilledLaborAvailability,
    equipmentUptime: PROJECTS[0].craneUptime,
    additionalClearanceDays: 0,
    scenarioDelayDays: 0,
  });
  const [activePreset, setActivePreset] = useState<ScenarioPreset>("baseline");
  const [selectedMitigations, setSelectedMitigations] = useState<string[]>([]);
  const [planApplied, setPlanApplied] = useState(false);

  const project =
    PROJECTS.find((item) => item.id === selectedProjectId) ?? PROJECTS[0];

  useEffect(() => {
    let timer: number;
    function scheduleNextDayRefresh() {
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setHours(24, 0, 0, 100);
      timer = window.setTimeout(
        () => {
          setTodayKey(getLocalDateKey(new Date()));
          scheduleNextDayRefresh();
        },
        Math.max(1, tomorrow.getTime() - now.getTime()),
      );
    }

    scheduleNextDayRefresh();
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 2500);
    setWeatherLoading(true);
    setPlanApplied(false);
    setForecast(getFallbackForecast(project, todayKey));

    void fetchForecast(project, controller.signal, todayKey)
      .then((liveForecast) => {
        if (!cancelled) setForecast(liveForecast);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setForecast({
          ...getFallbackForecast(project, todayKey),
          message: timedOut
            ? "Open-Meteo did not respond within 2.5 seconds. Illustrative fallback values are shown."
            : error instanceof Error
              ? `${error.message} Illustrative fallback values are shown.`
              : "Live forecast unavailable. Illustrative fallback values are shown.",
        });
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (!cancelled) setWeatherLoading(false);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [project, todayKey]);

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
        rainDays * 1.5 * stress.rainfallIntensity +
          heatDays +
          highWindDays * 0.75 +
          fogHours * 0.4,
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
  }, [forecast, stress.rainfallIntensity]);

  const materialMetrics = useMemo(() => {
    const materialShortfallDays = project.materials.reduce((sum, material) => {
      return (
        sum + Math.max(0, material.requiredBufferDays - material.bufferDays)
      );
    }, 0);
    const delayDays =
      Math.ceil(materialShortfallDays * 0.6) + stress.materialLeadTimeDelayDays;
    return { materialShortfallDays, delayDays };
  }, [project, stress.materialLeadTimeDelayDays]);

  const workforceDays = Math.round(
    Math.max(0, 85 - stress.laborAvailability) * 0.25 +
      Math.max(0, 90 - stress.equipmentUptime) * 0.22,
  );
  const clearanceDays =
    project.clearanceBaselineDays + stress.additionalClearanceDays;
  const presetDriver: DelayDriver | null =
    activePreset === "monsoon"
      ? "weather"
      : activePreset === "fog"
        ? "clearances"
        : null;
  const driverDays: Record<DelayDriver, number> = {
    weather:
      weatherMetrics.weatherDays +
      (presetDriver === "weather" ? stress.scenarioDelayDays : 0),
    materials:
      materialMetrics.delayDays +
      (activePreset === "steel" ? stress.scenarioDelayDays : 0),
    workforce: workforceDays,
    clearances:
      clearanceDays +
      (presetDriver === "clearances" ? stress.scenarioDelayDays : 0),
  };
  const totalSlippageDays =
    project.baseSlippageDays +
    Object.values(driverDays).reduce((a, b) => a + b, 0);
  const phaseSlippage = [
    { label: "Baseline schedule exposure", days: project.baseSlippageDays },
    { label: "Weather & site access", days: driverDays.weather },
    { label: "Materials & delivery", days: driverDays.materials },
    { label: "Workforce & equipment", days: driverDays.workforce },
    { label: "Clearances & holds", days: driverDays.clearances },
  ];
  const maxPhaseSlippage = Math.max(
    1,
    ...phaseSlippage.map((phase) => phase.days),
  );
  const selectedOptions = MITIGATIONS.filter((option) =>
    selectedMitigations.includes(option.id),
  );
  const grossDaysRecovered = selectedOptions.reduce(
    (sum, option) => sum + option.daysRecovered,
    0,
  );
  const daysRecovered = Math.min(totalSlippageDays, grossDaysRecovered);
  const revisedSlippageDays = Math.max(0, totalSlippageDays - daysRecovered);
  const selectedCostSavedCr = selectedOptions.reduce(
    (sum, option) => sum + option.costSavedCr,
    0,
  );
  const estimatedOverrunCr = totalSlippageDays * project.dailyBurnCr;
  const netCostSavedCr = Math.min(estimatedOverrunCr, selectedCostSavedCr);
  const revisedOverrunCr = Math.max(0, estimatedOverrunCr - netCostSavedCr);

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
      detail: `Steel buffer ${Math.max(0, project.materials[1].bufferDays - stress.materialLeadTimeDelayDays)} days · ${stress.materialLeadTimeDelayDays} stress-delay days`,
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
    setSelectedMitigations([]);
    setStress({
      rainfallIntensity: 1,
      materialLeadTimeDelayDays: preset === "steel" ? 14 : 0,
      laborAvailability: project.skilledLaborAvailability,
      equipmentUptime: project.craneUptime,
      additionalClearanceDays: 0,
      scenarioDelayDays: preset === "monsoon" ? 18 : preset === "fog" ? 21 : 0,
    });
  }

  function updateStress(key: keyof StressInputs, value: number) {
    setActivePreset("custom");
    setPlanApplied(false);
    setStress((current) => ({
      ...current,
      [key]: value,
      scenarioDelayDays: 0,
    }));
  }

  function selectProject(id: string) {
    const nextProject = PROJECTS.find((item) => item.id === id);
    if (!nextProject) return;
    setSelectedProjectId(id);
    setStress({
      rainfallIntensity: 1,
      materialLeadTimeDelayDays: 0,
      laborAvailability: nextProject.skilledLaborAvailability,
      equipmentUptime: nextProject.craneUptime,
      additionalClearanceDays: 0,
      scenarioDelayDays: 0,
    });
    setActivePreset("baseline");
    setSelectedMitigations([]);
    setPlanApplied(false);
  }

  function toggleMitigation(id: string, checked: boolean) {
    setSelectedMitigations((current) =>
      checked
        ? current.includes(id)
          ? current
          : [...current, id]
        : current.filter((selectedId) => selectedId !== id),
    );
    setPlanApplied(false);
  }

  function applySelectedPlan() {
    const now = new Date();
    const created = addScheduleMitigationIncident({
      id: `schedule-mitigation-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: now.toISOString(),
      severity: "INFO",
      severityScore: Math.min(
        100,
        Math.round((daysRecovered / Math.max(1, totalSlippageDays)) * 100),
      ),
      project: project.name,
      selectedMitigations: selectedOptions.map((option) => option.title),
      originalDelayDays: totalSlippageDays,
      netDelayDays: revisedSlippageDays,
      daysSaved: daysRecovered,
      originalCostOverrunCr: estimatedOverrunCr,
      revisedCostImpactCr: revisedOverrunCr,
      costSavedCr: netCostSavedCr,
      revisedCompletionDate: formatCompletionDate(
        project.targetDate,
        revisedSlippageDays,
      ),
      automatedAction:
        "Selected mitigation scenario saved to the Risk Hub for execution review.",
    });
    if (!created) return;
    setPlanApplied(true);
    toast.success("Mitigation plan applied to this scenario", {
      description: `${daysRecovered} days and ₹${netCostSavedCr.toFixed(1)} Cr saved. Scenario logged to Risk Hub.`,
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
            })}{" "}
            · illustrative budget ₹
            {project.baselineBudgetCr.toLocaleString("en-IN")} Cr
          </span>
        </div>
      </header>

      <section
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
        data-ocid="delay_prediction.summary_cards"
      >
        <MetricCard
          label="Illustrative Project Budget"
          value={`₹${project.baselineBudgetCr.toLocaleString("en-IN")} Cr`}
          detail="Portfolio planning baseline"
          tone="primary"
          icon={Landmark}
        />
        <MetricCard
          label="Predicted Delay (Days)"
          value={`${totalSlippageDays} days`}
          detail={`Original ${totalSlippageDays}d · mitigated ${revisedSlippageDays}d · −${daysRecovered}d saved`}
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
              ? `Original ₹${estimatedOverrunCr.toFixed(1)} Cr · revised ₹${revisedOverrunCr.toFixed(1)} Cr · ₹${netCostSavedCr.toFixed(1)} Cr saved`
              : `${project.dailyBurnCr.toFixed(2)} Cr / schedule day`
          }
          tone="critical"
          icon={ArrowUpRight}
        />
        <MetricCard
          label="Selected Plan · Cost Saved"
          value={`₹${netCostSavedCr.toFixed(1)} Cr`}
          detail={`${daysRecovered} days recovered across selected mitigations`}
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
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
              {forecast.days.map((day) => {
                const haltRisk = getSiteWorkHaltRisk(day);
                return (
                  <article
                    key={day.date}
                    className="rounded-md border border-border/50 bg-black/20 p-3"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                      {formatForecastDate(day.date, todayKey)}
                    </p>
                    <p className="mt-2 font-mono text-lg font-semibold text-white">
                      {day.maxTempC.toFixed(1)}°C
                      <span className="ml-1 text-[10px] font-normal text-gray-500">
                        max
                      </span>
                    </p>
                    <div className="mt-2 space-y-1.5 text-[10px] text-gray-400">
                      <p className="flex justify-between gap-2">
                        <span>Rainfall</span>
                        <span
                          className={
                            day.rainMm >= 10
                              ? "text-amber-300"
                              : "text-gray-200"
                          }
                        >
                          {day.rainMm.toFixed(1)} mm
                        </span>
                      </p>
                      <p className="flex justify-between gap-2">
                        <span>Wind</span>
                        <span className="text-gray-200">
                          {day.maxWindKmh.toFixed(0)} km/h
                        </span>
                      </p>
                      <p className="flex justify-between gap-2">
                        <span>Fog / visibility</span>
                        <span
                          className={
                            day.minVisibilityKm < 1
                              ? "text-amber-300"
                              : "text-gray-200"
                          }
                        >
                          {day.fogHours} h · {day.minVisibilityKm.toFixed(1)} km
                        </span>
                      </p>
                      <p className="flex justify-between gap-2 border-t border-border/40 pt-1.5">
                        <span>Work-halt risk</span>
                        <span className={`font-semibold ${haltRisk.className}`}>
                          {haltRisk.label}
                        </span>
                      </p>
                    </div>
                  </article>
                );
              })}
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
                      ? stress.materialLeadTimeDelayDays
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
            <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-4">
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
                Heavy Monsoon Spell (+18 Days)
              </PresetButton>
              <PresetButton
                active={activePreset === "steel"}
                onClick={() => applyPreset("steel")}
              >
                Steel &amp; Bitumen Crunch (+14 Days)
              </PresetButton>
              <PresetButton
                active={activePreset === "fog"}
                onClick={() => applyPreset("fog")}
              >
                NCR Dense Fog &amp; Clearance Hold (+21 Days)
              </PresetButton>
            </div>
            <div className="space-y-4">
              <RangeControl
                label="Rainfall intensity"
                value={stress.rainfallIntensity}
                min={0.5}
                max={2.5}
                step={0.1}
                unit="×"
                onChange={(value) => updateStress("rainfallIntensity", value)}
              />
              <RangeControl
                label="Material lead-time delay"
                value={stress.materialLeadTimeDelayDays}
                min={0}
                max={30}
                unit=" days"
                onChange={(value) =>
                  updateStress("materialLeadTimeDelayDays", value)
                }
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
        title="Phase Slippage Breakdown"
        detail={`Modeled delay by execution phase · ${totalSlippageDays} days total`}
      >
        <div className="space-y-3">
          {phaseSlippage.map((phase) => (
            <div key={phase.label}>
              <div className="mb-1 flex justify-between gap-3 text-xs">
                <span className="text-gray-300">{phase.label}</span>
                <span className="font-mono text-gray-200">
                  {phase.days} days
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-700 to-cyan-300 transition-[width]"
                  style={{
                    width: `${(phase.days / maxPhaseSlippage) * 100}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </Panel>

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
                className={`flex gap-3 rounded-lg border p-3 transition-smooth ${
                  checked
                    ? "border-primary/50 bg-primary/5"
                    : "border-border/50 bg-black/20 hover:border-primary/25"
                }`}
              >
                <label
                  htmlFor={`mitigation-${option.id}`}
                  className="flex min-w-0 flex-1 cursor-pointer gap-3"
                >
                  <Checkbox
                    id={`mitigation-${option.id}`}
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
                      Driver: {option.driver} · saves ₹
                      {option.costSavedCr.toFixed(1)} Cr
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => toggleMitigation(option.id, !checked)}
                  aria-pressed={checked}
                  className={`self-start rounded border px-2.5 py-1.5 text-[10px] font-semibold transition-colors ${
                    checked
                      ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
                      : "border-white/10 text-gray-300 hover:border-primary/40"
                  }`}
                >
                  {checked ? "Applied" : "Select"}
                </button>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-4">
          <div className="flex flex-wrap gap-5">
            <div>
              <p className="text-label">Original predicted delay</p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-300">
                {totalSlippageDays} days
              </p>
              <span className="mt-1 inline-flex rounded bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                −{daysRecovered} Days Saved
              </span>
            </div>
            <div>
              <p className="text-label">Net delay remaining</p>
              <p className="mt-1 font-mono text-lg font-semibold text-amber-300">
                {revisedSlippageDays} days
              </p>
            </div>
            <div>
              <p className="text-label">Revised cost impact</p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-300">
                ₹{revisedOverrunCr.toFixed(1)} Cr
              </p>
              <span className="mt-1 inline-flex rounded bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                ₹{netCostSavedCr.toFixed(1)} Cr Saved
              </span>
            </div>
            <div>
              <p className="text-label">Revised completion</p>
              <p className="mt-1 font-mono text-sm text-gray-200">
                {formatCompletionDate(project.targetDate, revisedSlippageDays)}
              </p>
            </div>
          </div>
          <div className="mt-4 w-full">
            <div className="mb-1 flex justify-between text-[10px] text-gray-400">
              <span>Schedule risk reduction</span>
              <span>
                {totalSlippageDays > 0
                  ? Math.round((daysRecovered / totalSlippageDays) * 100)
                  : 0}
                %
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              tabIndex={0}
              aria-label="Schedule risk reduction"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                totalSlippageDays > 0
                  ? Math.round((daysRecovered / totalSlippageDays) * 100)
                  : 0
              }
            >
              <div
                className="h-full rounded-full bg-emerald-400 transition-[width]"
                style={{
                  width: `${
                    totalSlippageDays > 0
                      ? (daysRecovered / totalSlippageDays) * 100
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
          {planApplied && (
            <output
              aria-label="Mitigation plan confirmation"
              className="mt-4 w-full rounded-md border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-200"
            >
              Selected execution plan saved to Risk Hub · {daysRecovered} days
              recovered · ₹{netCostSavedCr.toFixed(1)} Cr saved.
            </output>
          )}
          <button
            type="button"
            onClick={applySelectedPlan}
            disabled={selectedOptions.length === 0}
            className="btn-primary inline-flex min-h-11 items-center gap-2 px-4 disabled:cursor-not-allowed disabled:opacity-50"
            data-ocid="delay_prediction.apply_plan"
          >
            <Check size={15} />
            {planApplied
              ? "Plan Applied to Execution"
              : "Apply Selected Mitigations to Execution Plan"}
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
