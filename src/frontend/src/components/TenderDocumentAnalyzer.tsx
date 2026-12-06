import {
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  Download,
  FileText,
  Loader2,
  Search,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type ClauseCategory =
  | "Financial & BOQ"
  | "Legal & Liability"
  | "Timeline & Penalties"
  | "Technical Specs";
type Severity = "CRITICAL RISK" | "MODERATE" | "STANDARD";
type AnalyzerStatus = "idle" | "parsing" | "ready" | "error";
type AnalysisStage = "extracting" | "scanning" | "flagging";
type CategoryFilter = ClauseCategory | "All";

interface TenderMetadata {
  tenderId: string;
  authority: string;
  estimatedValue: string;
  completionTimeline: string;
  emd: string;
  defectLiability: string;
}

interface RiskFinding {
  id: string;
  title: string;
  severity: Exclude<Severity, "STANDARD">;
  category: ClauseCategory;
  explanation: string;
  quote: string;
  sourceSegment: string;
  recommendation: string;
}

interface TenderClause {
  id: number;
  text: string;
  category: ClauseCategory;
  severity: Severity;
}

interface TenderAnalysis {
  metadata: TenderMetadata;
  findings: RiskFinding[];
  clauses: TenderClause[];
  riskScore: number;
  recommendation: string;
  recommendations: string[];
  pageCount: number;
}

const CATEGORIES: ClauseCategory[] = [
  "Financial & BOQ",
  "Legal & Liability",
  "Timeline & Penalties",
  "Technical Specs",
];

const SAMPLE_NHAI_TENDER = `NATIONAL HIGHWAYS AUTHORITY OF INDIA
INVITATION FOR BIDS — EPC ROAD PROJECT

Tender ID: NHAI/PIU-DEL/2026/047
Issuing Authority: National Highways Authority of India (NHAI), PIU Delhi
Project: Construction and improvement of a 42 km national highway corridor
Estimated Project Value: ₹ 486.75 Crore
Time for Completion: 180 days from the Appointed Date
Earnest Money Deposit (EMD): ₹ 9.735 Crore
Defect Liability Period: 60 months from the date of completion

Clause 1 — Scope and Technical Requirements
The Contractor shall construct the corridor in accordance with MoRTH Specifications for Road and Bridge Works, Fifth Revision, IRC:37, and the approved project drawings. The pavement shall use VG-30 bitumen and M40 grade reinforced concrete. Materials shall be tested at an NABL-accredited laboratory before incorporation into the Works.

Clause 2 — Estimated Cost and Price Schedule
The accepted Contract Price is fixed for the entire Contract Period. The quoted BOQ rates shall remain firm and final and no price escalation or adjustment for changes in bitumen, steel, cement, fuel, or labour input costs shall be payable.

Clause 3 — Eligibility and Experience
The bidder must be an authorized dealer of BharatRoad Systems Limited and shall have completed three highway packages using the same manufacturer’s proprietary paving system. No equivalent product or alternative manufacturer shall be accepted.

Clause 4 — Payment and Mobilization Advance
The Authority shall release a mobilization advance equal to 20% of the Contract Price within seven days of award, before commencement of site works. The advance shall be recovered from subsequent running account bills.

Clause 5 — Liquidated Damages
Liquidated damages shall be levied at 2% of the Contract Price for each week of delay, up to a maximum of 20% of the Contract Price. The Authority may also recover additional costs arising from any delay.

Clause 6 — Force Majeure
Force majeure shall include events or circumstances as may be determined by the Authority at its sole discretion. The Contractor shall not be entitled to an extension or compensation unless approved by the Authority.

Clause 7 — Completion and Milestones
The full 42 km corridor, including bridges, drainage, utility shifting, testing, and commissioning, shall be completed within 180 days from the Appointed Date. Time is of the essence and no extension shall be granted for ordinary seasonal weather.

Clause 8 — Defect Liability and Insurance
The Contractor shall maintain the completed Works for a period of 60 months and shall maintain all-risk construction insurance and third-party liability cover throughout the Contract Period.

Pre-Bid Queries
All requests for clarification must be submitted through the e-procurement portal no later than seven days before bid closing. The Authority may issue addenda at its discretion.`;

const FLAG_RULES = [
  {
    id: "excessive-penalty",
    category: "Timeline & Penalties" as const,
    title: "Potentially excessive liquidated damages",
    severity: "CRITICAL RISK" as const,
    explanation:
      "The delay penalty rate or aggregate cap appears unusually high, or permits stacked recovery. Validate against the governing contract and applicable procurement terms.",
    recommendation:
      "Request a reasonable per-week LD rate, a clearly defined aggregate cap, and no duplicate recovery for the same delay.",
  },
  {
    id: "missing-escalation",
    category: "Financial & BOQ" as const,
    title: "No price-escalation / input-cost adjustment found",
    severity: "MODERATE" as const,
    explanation:
      "No price adjustment mechanism was detected for volatile inputs such as bitumen, steel, cement, or fuel.",
    recommendation:
      "Raise a pre-bid query seeking a transparent index-linked adjustment formula for major input costs.",
  },
  {
    id: "single-vendor",
    category: "Technical Specs" as const,
    title: "Potentially restrictive single-vendor eligibility",
    severity: "CRITICAL RISK" as const,
    explanation:
      "The eligibility language appears to restrict participation to a named supplier, manufacturer, or proprietary system without an equivalent option.",
    recommendation:
      "Request performance-based, brand-neutral specifications and acceptance of equivalent products or qualified suppliers.",
  },
  {
    id: "force-majeure",
    category: "Legal & Liability" as const,
    title: "Force-majeure terms may be ambiguous",
    severity: "MODERATE" as const,
    explanation:
      "Force-majeure scope or relief appears discretionary or lacks objective notice, mitigation, and time-extension criteria.",
    recommendation:
      "Define qualifying events, notice and evidence requirements, mitigation duties, and proportional time/cost relief.",
  },
  {
    id: "front-loaded-payment",
    category: "Financial & BOQ" as const,
    title: "Front-loaded advance payment exposure",
    severity: "CRITICAL RISK" as const,
    explanation:
      "An unusually large advance or payment before measurable work can expose public funds before delivery.",
    recommendation:
      "Cap mobilization advance, require an unconditional bank guarantee, and tie release/recovery to verified milestones.",
  },
  {
    id: "unrealistic-deadline",
    category: "Timeline & Penalties" as const,
    title: "Potentially unrealistic completion deadline",
    severity: "MODERATE" as const,
    explanation:
      "A short completion period was detected for a multi-package or infrastructure-scale scope.",
    recommendation:
      "Request a critical-path-based completion period with realistic mobilization, utility, and weather allowances.",
  },
  {
    id: "missing-force-majeure",
    category: "Legal & Liability" as const,
    title: "Force-majeure clause not detected",
    severity: "MODERATE" as const,
    explanation:
      "No force-majeure clause was found in the extracted document text.",
    recommendation:
      "Request an express force-majeure clause covering qualifying events, notice, mitigation, and time relief.",
  },
];

function extractTextSegments(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 12);
}

function firstCapture(text: string, patterns: RegExp[]): string {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1].trim().replace(/[.;,]+$/, "");
  }
  return "Not found in document";
}

function extractMetadata(text: string): TenderMetadata {
  return {
    tenderId: firstCapture(text, [
      /(?:Tender\s*(?:ID|No\.?|Number)|NIT\s*(?:No\.?|Number)|Bid\s*(?:ID|No\.?))\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{5,})/i,
    ]),
    authority: firstCapture(text, [
      /(?:Issuing Authority|Authority|Employer|Client)\s*[:\-]\s*([^\n]+)/i,
    ]),
    estimatedValue: firstCapture(text, [
      /(?:Estimated Project Value|Estimated Cost|Project Value|Tender Value)\s*[:\-]\s*((?:₹|INR|Rs\.?)?\s*[\d,]+(?:\.\d+)?\s*(?:Crore|Cr|Lakh|Lakhs|Million)?)/i,
    ]),
    completionTimeline: firstCapture(text, [
      /(?:Time for Completion|Completion Timeline|Completion Period|Contract Period)\s*[:\-]\s*([^\n]+)/i,
    ]),
    emd: firstCapture(text, [
      /(?:Earnest Money Deposit|EMD|Bid Security)(?:\s+Amount)?\s*[:\-]\s*((?:₹|INR|Rs\.?)?\s*[\d,]+(?:\.\d+)?\s*(?:Crore|Cr|Lakh|Lakhs)?)/i,
    ]),
    defectLiability: firstCapture(text, [
      /(?:Defect Liability Period|DLP|Defects Liability Period)\s*[:\-]\s*([^\n.;]+)/i,
    ]),
  };
}

function getRelevantSegment(
  segments: string[],
  pattern: RegExp,
): string | undefined {
  return segments.find((segment) => pattern.test(segment));
}

function findRiskFindings(text: string): RiskFinding[] {
  const segments = extractTextSegments(text);
  const findings: RiskFinding[] = [];
  const addFinding = (
    ruleId: (typeof FLAG_RULES)[number]["id"],
    segment: string | undefined,
    quote?: string,
  ) => {
    const rule = FLAG_RULES.find((item) => item.id === ruleId);
    if (!rule) return;
    const sourceSegment =
      segment ??
      segments.find((item) => item.length > 20) ??
      text.trim().slice(0, 240);
    findings.push({
      id: rule.id,
      title: rule.title,
      severity: rule.severity,
      category: rule.category,
      explanation: rule.explanation,
      quote: quote ?? sourceSegment,
      sourceSegment,
      recommendation: rule.recommendation,
    });
  };

  const penaltySegment = segments.find((segment) => {
    if (!/(?:liquidated damages|\bLD\b|penalt(?:y|ies))/i.test(segment)) {
      return false;
    }
    const percentages = [...segment.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map(
      (match) => Number(match[1]),
    );
    return (
      /%\s*(?:of the Contract Price\s*)?(?:for each week|per week|per day|daily)/i.test(
        segment,
      ) ||
      percentages.some((value) => value >= 10) ||
      /additional costs|in addition to/i.test(segment)
    );
  });
  if (penaltySegment) addFinding("excessive-penalty", penaltySegment);

  const escalationPattern =
    /price\s*(?:escalation|adjustment)|cost\s*indexation|(?:bitumen|steel|cement).{0,55}(?:variation|price adjustment|index)/i;
  const escalationDenied =
    /(?:no|without|shall not|will not|not be|is not).{0,60}(?:price\s*)?(?:escalation|adjustment)|(?:price\s*)?(?:escalation|adjustment).{0,60}(?:not be payable|shall not|will not|not permitted)/i.test(
      text,
    );
  if (!escalationPattern.test(text) || escalationDenied) {
    addFinding(
      "missing-escalation",
      getRelevantSegment(
        segments,
        /(?:fixed|firm|final|contract price|BOQ|quoted rate)/i,
      ),
    );
  }

  const vendorSegment = segments.find((segment) =>
    /(?:only|sole|exclusive|must be|shall be).{0,100}(?:authorized dealer|manufacturer|supplier|vendor|brand|proprietary system)|(?:authorized dealer|manufacturer|supplier).{0,60}(?:only|exclusive|sole)/i.test(
      segment,
    ),
  );
  if (vendorSegment) addFinding("single-vendor", vendorSegment);

  const forceMajeureSegments = segments.filter((segment) =>
    /force majeure/i.test(segment),
  );
  if (forceMajeureSegments.length === 0) {
    addFinding(
      "missing-force-majeure",
      getRelevantSegment(
        segments,
        /liability|extension|delay|contract period/i,
      ),
    );
  } else {
    const ambiguousForceMajeure = forceMajeureSegments.find((segment) =>
      /sole discretion|as (?:may be )?determined|as decided|at the discretion|other events|unless approved/i.test(
        segment,
      ),
    );
    if (ambiguousForceMajeure) {
      addFinding("force-majeure", ambiguousForceMajeure);
    }
  }

  const advanceSegment = segments.find((segment) => {
    if (!/(?:mobilization advance|advance payment|advance of)/i.test(segment)) {
      return false;
    }
    const percent = segment.match(/(\d+(?:\.\d+)?)\s*%/);
    return (
      (percent !== null && Number(percent[1]) >= 15) ||
      /before commencement|before start of works|without.{0,30}guarantee/i.test(
        segment,
      )
    );
  });
  if (advanceSegment) addFinding("front-loaded-payment", advanceSegment);

  const deadlineSegment = segments.find((segment) => {
    if (!/(?:completion|complete|finish|time for completion)/i.test(segment)) {
      return false;
    }
    const days = segment.match(/(\d+)\s*days?/i);
    const months = segment.match(/(\d+)\s*months?/i);
    return (
      (days !== null && Number(days[1]) <= 180) ||
      (months !== null && Number(months[1]) <= 6)
    );
  });
  if (deadlineSegment) addFinding("unrealistic-deadline", deadlineSegment);

  return findings;
}

function classifySegment(segment: string): ClauseCategory | null {
  if (
    /BOQ|price|cost|payment|EMD|bid security|advance|escalation|rate|estimate|invoice/i.test(
      segment,
    )
  ) {
    return "Financial & BOQ";
  }
  if (
    /liability|force majeure|indemnity|insurance|dispute|termination|defect liability|warranty/i.test(
      segment,
    )
  ) {
    return "Legal & Liability";
  }
  if (
    /completion|delay|schedule|milestone|penalty|liquidated damages|extension|time for/i.test(
      segment,
    )
  ) {
    return "Timeline & Penalties";
  }
  if (
    /technical|specification|standard|grade|material|bitumen|steel|cement|quality|eligibility|contractor|NABL|IRC|MoRTH/i.test(
      segment,
    )
  ) {
    return "Technical Specs";
  }
  return null;
}

function buildAnalysis(text: string, pageCount: number): TenderAnalysis {
  const segments = extractTextSegments(text);
  const findings = findRiskFindings(text);
  const clauses = segments
    .map((segment, index) => {
      const category = classifySegment(segment);
      if (!category) return null;
      const relatedFindings = findings.filter(
        (finding) => finding.sourceSegment === segment,
      );
      const severity: Severity = relatedFindings.some(
        (finding) => finding.severity === "CRITICAL RISK",
      )
        ? "CRITICAL RISK"
        : relatedFindings.length > 0
          ? "MODERATE"
          : "STANDARD";
      return { id: index + 1, text: segment, category, severity };
    })
    .filter((clause): clause is TenderClause => clause !== null);
  const riskScore = Math.min(
    100,
    8 +
      findings.reduce(
        (score, finding) =>
          score + (finding.severity === "CRITICAL RISK" ? 22 : 12),
        0,
      ),
  );
  const recommendation =
    riskScore >= 70
      ? "DO NOT BID WITHOUT MATERIAL CLARIFICATIONS"
      : riskScore >= 40
        ? "BID ONLY AFTER PRE-BID QUERIES"
        : "PROCEED WITH STANDARD DUE DILIGENCE";
  const recommendations =
    findings.length > 0
      ? findings.map((finding) => finding.recommendation)
      : [
          "Confirm all BOQ quantities, technical specifications, and bid security conditions before submission.",
          "Submit clarifications for any clause that is not measurable or objectively testable.",
        ];
  return {
    metadata: extractMetadata(text),
    findings,
    clauses,
    riskScore,
    recommendation,
    recommendations: [...new Set(recommendations)],
    pageCount,
  };
}

async function extractDocumentText(
  file: File,
  onPageProgress: (progress: number) => void,
): Promise<{ text: string; pageCount: number }> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "txt" || extension === "md") {
    const text = await file.text();
    if (!text.trim()) throw new Error("The selected text document is empty.");
    onPageProgress(100);
    return { text, pageCount: 0 };
  }
  if (extension !== "pdf") {
    throw new Error("Unsupported file. Upload a PDF, TXT, or Markdown file.");
  }

  const task = pdfjsLib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });
  const document = await task.promise;
  try {
    const pageTexts: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      let pageText = "";
      let previousY: number | null = null;
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const y = Math.round(item.transform[5] ?? 0);
        pageText +=
          previousY === null || Math.abs(y - previousY) > 2 ? "\n" : " ";
        pageText += item.str;
        previousY = y;
      }
      pageTexts.push(pageText);
      onPageProgress(Math.round((pageNumber / document.numPages) * 55));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const text = pageTexts.join("\n\n").trim();
    if (!text) {
      throw new Error(
        "No selectable text was found in this PDF. Scanned-image OCR is not supported.",
      );
    }
    return { text, pageCount: document.numPages };
  } finally {
    await task.destroy();
  }
}

function severityClass(severity: Severity): string {
  if (severity === "CRITICAL RISK") return "badge-critical";
  if (severity === "MODERATE") return "badge-warning";
  return "badge-success";
}

function categoryFindingSeverity(
  clauses: TenderClause[],
  category: ClauseCategory,
): Severity {
  const matching = clauses.filter((clause) => clause.category === category);
  if (matching.some((clause) => clause.severity === "CRITICAL RISK")) {
    return "CRITICAL RISK";
  }
  if (matching.some((clause) => clause.severity === "MODERATE")) {
    return "MODERATE";
  }
  return matching.length > 0 ? "STANDARD" : "MODERATE";
}

export default function TenderDocumentAnalyzer() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<AnalyzerStatus>("idle");
  const [stage, setStage] = useState<AnalysisStage>("extracting");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [documentText, setDocumentText] = useState("");
  const [analysis, setAnalysis] = useState<TenderAnalysis | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("All");
  const [dragging, setDragging] = useState(false);

  async function runAnalysis(name: string, text: string, pageCount = 0) {
    setStatus("parsing");
    setError(null);
    setProgress(60);
    setStage("scanning");
    await new Promise((resolve) => setTimeout(resolve, 80));
    const result = buildAnalysis(text, pageCount);
    setProgress(85);
    setStage("flagging");
    await new Promise((resolve) => setTimeout(resolve, 80));
    setFileName(name);
    setDocumentText(text);
    setAnalysis(result);
    setProgress(100);
    setStatus("ready");
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !["pdf", "txt", "md"].includes(extension)) {
      setError(
        "Unsupported file. Upload a .pdf, .txt, or .md tender document.",
      );
      setStatus("error");
      return;
    }
    if (file.size > 40 * 1024 * 1024) {
      setError("File exceeds the 40 MB browser parsing limit.");
      setStatus("error");
      return;
    }

    setStatus("parsing");
    setStage("extracting");
    setProgress(4);
    setError(null);
    setFileName(file.name);
    setAnalysis(null);
    try {
      const { text, pageCount } = await extractDocumentText(file, setProgress);
      await runAnalysis(file.name, text, pageCount);
    } catch (parseError) {
      setStatus("error");
      setError(
        parseError instanceof Error
          ? parseError.message
          : "The tender document could not be parsed.",
      );
    }
  }

  function loadSample() {
    void runAnalysis("Sample-NHAI-EPC-Tender.txt", SAMPLE_NHAI_TENDER);
    setProgress(100);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files[0]);
  }

  async function copyRecommendations() {
    if (!analysis) return;
    try {
      await navigator.clipboard.writeText(
        analysis.recommendations
          .map((item, index) => `${index + 1}. ${item}`)
          .join("\n"),
      );
      toast.success("Pre-bid recommendations copied");
    } catch (copyError) {
      toast.error(
        copyError instanceof Error
          ? `Could not copy recommendations: ${copyError.message}`
          : "Could not copy recommendations.",
      );
    }
  }

  function exportRecommendations() {
    if (!analysis) return;
    const report = [
      "INFRAOS TENDER ANALYSIS — PRE-BID RECOMMENDATIONS",
      `Document: ${fileName}`,
      `Tender ID: ${analysis.metadata.tenderId}`,
      `Risk score: ${analysis.riskScore}/100`,
      `Bid recommendation: ${analysis.recommendation}`,
      "",
      ...analysis.recommendations.map((item, index) => `${index + 1}. ${item}`),
      "",
      "Automated text-screening output. Confirm findings with procurement counsel.",
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob([report], { type: "text/plain;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `Tender-PreBid-Queries-${new Date().toISOString().slice(0, 10)}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const filteredClauses = useMemo(() => {
    if (!analysis) return [];
    const query = search.trim().toLowerCase();
    return analysis.clauses.filter(
      (clause) =>
        (categoryFilter === "All" || clause.category === categoryFilter) &&
        (!query || clause.text.toLowerCase().includes(query)),
    );
  }, [analysis, categoryFilter, search]);

  const stageIndex = {
    extracting: 0,
    scanning: 1,
    flagging: 2,
  }[stage];

  return (
    <section
      id="tender-document-analysis"
      className="space-y-4"
      data-ocid="procurement.document_analyzer"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <ShieldAlert size={16} className="text-primary" />
            Tender Document Analysis Engine
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Browser-side PDF/TXT/Markdown extraction · no paid API key required
          </p>
        </div>
        <button
          type="button"
          onClick={loadSample}
          className="btn-secondary inline-flex min-h-10 items-center gap-2 px-3 text-xs"
          data-ocid="procurement.load_sample_button"
        >
          <FileText size={14} />
          Load Realistic Sample NHAI Tender
        </button>
      </div>

      <div
        onDrop={handleDrop}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-smooth ${
          dragging
            ? "border-primary bg-primary/10"
            : "border-primary/25 bg-primary/[0.02] hover:border-primary/45"
        }`}
        data-ocid="procurement.upload.dropzone"
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
          className="sr-only"
          aria-label="Upload tender document"
          onChange={(event) => {
            void handleFile(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        <Upload size={23} className="text-primary/70" />
        <p className="text-sm font-medium text-foreground">
          Drop tender document here or choose a file
        </p>
        <p className="text-xs text-muted-foreground">
          PDF, TXT, or Markdown · up to 40 MB · PDF text layer required
        </p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="btn-primary mt-1 inline-flex min-h-10 items-center gap-2 px-4"
          data-ocid="procurement.choose_file_button"
        >
          <Upload size={14} /> Choose Document
        </button>
      </div>

      {status === "parsing" && (
        <div
          className="glass-card space-y-3 p-4"
          data-ocid="procurement.analysis.loading_state"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Loader2 size={15} className="animate-spin text-primary" />
              Analyzing {fileName}
            </span>
            <span className="font-mono text-xs text-primary">{progress}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            {(
              [
                ["extracting", "Extracting PDF pages"],
                ["scanning", "Scanning Legal Clauses"],
                ["flagging", "Flagging Financial Risks"],
              ] as [AnalysisStage, string][]
            ).map(([key, label], index) => (
              <div
                key={key}
                className={`flex items-center gap-2 text-xs ${
                  index < stageIndex
                    ? "text-emerald-300"
                    : key === stage
                      ? "font-semibold text-white"
                      : "text-gray-500"
                }`}
              >
                {index < stageIndex ? (
                  <CheckCircle2 size={13} />
                ) : key === stage ? (
                  <Loader2 size={13} className="animate-spin text-primary" />
                ) : (
                  <span className="h-3 w-3 rounded-full border border-white/20" />
                )}
                {label}
              </div>
            ))}
          </div>
        </div>
      )}

      {status === "error" && error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-200"
          data-ocid="procurement.analysis.error_state"
        >
          <span className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => {
              setError(null);
              setStatus(analysis ? "ready" : "idle");
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {analysis && status === "ready" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/15 bg-primary/[0.03] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2 size={16} className="shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-gray-100">
                  {fileName}
                </p>
                <p className="text-[11px] text-gray-500">
                  {analysis.pageCount > 0
                    ? `${analysis.pageCount} PDF pages · `
                    : ""}
                  {analysis.clauses.length} categorized clauses ·{" "}
                  {analysis.findings.length} red flags
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Clear analysis"
              onClick={() => {
                setAnalysis(null);
                setDocumentText("");
                setStatus("idle");
              }}
              className="btn-ghost inline-flex items-center gap-1 text-xs"
            >
              <X size={13} /> Clear
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <MetadataCard
              label="Tender ID"
              value={analysis.metadata.tenderId}
            />
            <MetadataCard
              label="Issuing Authority"
              value={analysis.metadata.authority}
            />
            <MetadataCard
              label="Estimated Project Value"
              value={analysis.metadata.estimatedValue}
            />
            <MetadataCard
              label="Completion Timeline"
              value={analysis.metadata.completionTimeline}
            />
            <MetadataCard
              label="EMD / Bid Security"
              value={analysis.metadata.emd}
            />
            <MetadataCard
              label="Defect Liability Period"
              value={analysis.metadata.defectLiability}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
            <div className="glass-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Extracted Document Text
                  </h3>
                  <p className="mt-0.5 text-[10px] text-gray-500">
                    Browser-extracted source · findings quote this text
                  </p>
                </div>
                <span className="font-mono text-[10px] text-gray-500">
                  {documentText.length.toLocaleString()} CHARACTERS
                </span>
              </div>
              <pre className="max-h-[560px] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-[11px] leading-relaxed text-gray-300">
                {documentText}
              </pre>
            </div>

            <div className="glass-card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Automated Risk Findings
                  </h3>
                  <p className="mt-0.5 text-[10px] text-gray-500">
                    Deterministic clause-pattern screening
                  </p>
                </div>
                <span
                  className={`font-mono text-lg font-bold ${
                    analysis.riskScore >= 70
                      ? "text-red-400"
                      : analysis.riskScore >= 40
                        ? "text-amber-300"
                        : "text-emerald-300"
                  }`}
                >
                  {analysis.riskScore}/100
                </span>
              </div>
              <div className="max-h-[560px] space-y-3 overflow-auto p-4">
                {analysis.findings.length === 0 ? (
                  <div className="rounded border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-emerald-200">
                    No configured risk patterns were detected. This does not
                    establish that the tender is compliant or low risk.
                  </div>
                ) : (
                  analysis.findings.map((finding) => (
                    <article
                      key={finding.id}
                      className="rounded-lg border border-border/50 bg-black/20 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-gray-100">
                          {finding.title}
                        </h4>
                        <span className={severityClass(finding.severity)}>
                          {finding.severity}
                        </span>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-gray-400">
                        {finding.explanation}
                      </p>
                      <blockquote className="mt-2 border-l-2 border-amber-400/60 bg-amber-400/[0.04] px-3 py-2 text-[11px] italic leading-relaxed text-amber-100/90">
                        “{finding.quote}”
                      </blockquote>
                      <p className="mt-2 text-[11px] leading-relaxed text-primary/90">
                        Pre-bid query: {finding.recommendation}
                      </p>
                    </article>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="glass-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Clause-by-Clause Compliance Matrix
                </h3>
                <p className="mt-0.5 text-[10px] text-gray-500">
                  {filteredClauses.length} of {analysis.clauses.length}{" "}
                  extracted categorized clauses
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative">
                  <Search
                    size={13}
                    className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-500"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.currentTarget.value)}
                    placeholder="Search clauses"
                    className="h-8 w-40 rounded border border-border/60 bg-black/20 pl-7 pr-2 text-xs text-white outline-none focus:border-primary/50"
                    data-ocid="procurement.analysis.clause_search"
                  />
                </label>
                <select
                  aria-label="Filter clauses by category"
                  value={categoryFilter}
                  onChange={(event) =>
                    setCategoryFilter(
                      event.currentTarget.value as CategoryFilter,
                    )
                  }
                  className="h-8 rounded border border-border/60 bg-[#111820] px-2 text-xs text-white"
                >
                  <option value="All">All categories</option>
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid gap-3 p-4 md:grid-cols-2">
              {CATEGORIES.map((category) => (
                <div
                  key={category}
                  className="rounded-lg border border-border/50 bg-black/15"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border/40 px-3 py-2">
                    <h4 className="text-xs font-semibold text-gray-200">
                      {category}
                    </h4>
                    <span
                      className={severityClass(
                        categoryFindingSeverity(analysis.clauses, category),
                      )}
                    >
                      {categoryFindingSeverity(analysis.clauses, category)}
                    </span>
                  </div>
                  <div className="max-h-64 divide-y divide-border/30 overflow-auto">
                    {filteredClauses
                      .filter((clause) => clause.category === category)
                      .map((clause) => (
                        <article key={clause.id} className="p-3">
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-gray-500">
                              CLAUSE {String(clause.id).padStart(2, "0")}
                            </span>
                            <span className={severityClass(clause.severity)}>
                              {clause.severity}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-gray-300">
                            {clause.text}
                          </p>
                        </article>
                      ))}
                    {filteredClauses.filter(
                      (clause) => clause.category === category,
                    ).length === 0 && (
                      <p className="p-3 text-[11px] text-gray-500">
                        No matching clauses in this filter.
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <section className="glass-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    Bid Recommendation
                  </h3>
                  <span
                    className={
                      analysis.riskScore >= 70
                        ? "badge-critical"
                        : analysis.riskScore >= 40
                          ? "badge-warning"
                          : "badge-success"
                    }
                  >
                    {analysis.recommendation}
                  </span>
                </div>
                <p className="mt-2 text-[11px] text-gray-400">
                  Pattern-based screening only. Confirm all findings with
                  procurement and legal reviewers before a bid decision.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void copyRecommendations()}
                  className="btn-secondary inline-flex min-h-9 items-center gap-2 px-3 text-xs"
                  data-ocid="procurement.analysis.copy_button"
                >
                  <Clipboard size={13} /> Copy Queries
                </button>
                <button
                  type="button"
                  onClick={exportRecommendations}
                  className="btn-secondary inline-flex min-h-9 items-center gap-2 px-3 text-xs"
                  data-ocid="procurement.analysis.export_button"
                >
                  <Download size={13} /> Export
                </button>
              </div>
            </div>
            <ol className="mt-4 grid gap-2 md:grid-cols-2">
              {analysis.recommendations.map((recommendation, index) => (
                <li
                  key={recommendation}
                  className="flex gap-2 rounded border border-border/40 bg-black/15 p-3 text-xs leading-relaxed text-gray-300"
                >
                  <span className="font-mono text-primary">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {recommendation}
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </section>
  );
}

function MetadataCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass-card min-w-0 p-3">
      <p className="text-label">{label}</p>
      <p className="mt-1 break-words text-xs font-semibold text-gray-100">
        {value}
      </p>
    </div>
  );
}
