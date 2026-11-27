import { useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Eye,
  Film,
  Globe,
  Info,
  Mic,
  Sparkles,
} from "lucide-react";
import type { VerificationResult } from "../types/verification";

interface ExplainabilityPanelProps {
  result: VerificationResult;
}

export function ExplainabilityPanel({ result }: ExplainabilityPanelProps) {
  const [transcriptExpanded, setTranscriptExpanded] = useState(true);

  const frameScores = Array.isArray(result.metadata?.frame_scores)
    ? (result.metadata?.frame_scores as number[])
    : null;

  const exifEntries = result.exif_summary
    ? Object.entries(result.exif_summary).slice(0, 8)
    : [];

  const safeSources = (result.sources ?? []).filter((src) =>
    /^https?:\/\//i.test(src.url)
  );

  return (
    <div className="cyber-card space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-cyan-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Explainable AI Findings
          </h3>
        </div>

        {/* Telemetry badges */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {typeof result.frames_analyzed === "number" && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 font-medium text-cyan-300">
              <Film className="h-3.5 w-3.5" />
              {result.frames_analyzed} Keyframes Analyzed
            </span>
          )}
          {typeof result.metadata?.word_count === "number" && (
            <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 font-mono text-slate-300">
              {result.metadata.word_count} words ·{" "}
              {String(result.metadata.sentence_count ?? 1)} sentences
            </span>
          )}
        </div>
      </div>

      {/* Reasons list */}
      <ul className="space-y-2.5">
        {result.reasons.map((reason, idx) => (
          <li
            key={idx}
            className="flex items-start gap-2.5 rounded-xl border border-slate-800/70 bg-slate-950/50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
            <span>{reason}</span>
          </li>
        ))}
      </ul>

      {/* Expandable Audio Transcript */}
      {typeof result.transcript === "string" && result.transcript.length > 0 && (
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60">
          <button
            type="button"
            onClick={() => setTranscriptExpanded((prev) => !prev)}
            className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-slate-900/50"
          >
            <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Mic className="h-4 w-4 text-cyan-400" />
              Audio Speech Transcript
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
              {transcriptExpanded ? (
                <>
                  <span>Collapse</span>
                  <ChevronUp className="h-4 w-4" />
                </>
              ) : (
                <>
                  <span>Expand</span>
                  <ChevronDown className="h-4 w-4" />
                </>
              )}
            </span>
          </button>
          {transcriptExpanded && (
            <div className="border-t border-slate-800/80 px-4 py-3">
              <p className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-200">
                {result.transcript}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Grounded Web Sources & References */}
      {safeSources.length > 0 && (
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Globe className="h-4 w-4 text-emerald-400" />
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Verified Sources &amp; References
            </h4>
          </div>
          <div className="flex flex-wrap gap-2">
            {safeSources.map((source, idx) => (
              <a
                key={`${source.url}-${idx}`}
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                title={source.url}
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-white"
              >
                <span className="truncate max-w-[260px]">{source.title || source.url}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Video per-frame score distribution */}
      {frameScores && frameScores.length > 0 && (
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="mb-3 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium uppercase tracking-wider text-slate-400">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              Keyframe Integrity Scores
            </span>
            {result.metadata?.resolution ? (
              <span className="font-mono text-slate-400">
                {String(result.metadata.resolution)}
                {result.metadata.fps ? ` · ${String(result.metadata.fps)} FPS` : ""}
              </span>
            ) : null}
          </div>
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
            {frameScores.map((fs, i) => {
              const color =
                fs >= 71
                  ? "bg-emerald-500"
                  : fs >= 36
                  ? "bg-amber-500"
                  : "bg-rose-500";
              return (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className="flex h-14 w-full items-end overflow-hidden rounded-md bg-slate-900 p-0.5">
                    <div
                      className={`w-full rounded-sm ${color}`}
                      style={{ height: `${Math.max(12, fs)}%` }}
                      title={`Frame ${i + 1}: ${fs}%`}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-slate-400">{fs}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Side-by-Side Original vs ELA Heatmap for Images */}
      {result.content_type === "image" && result.ela_image && (
        <div className="space-y-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Eye className="h-4 w-4 text-amber-400" />
              Error Level Analysis (ELA) Visual Comparison
            </span>
            <span className="text-[11px] text-slate-400">
              Bright regions indicate divergent JPEG compression levels
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {result.localPreviewUrl && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-400">Original Submitted Image</p>
                <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
                  <img
                    src={result.localPreviewUrl}
                    alt="Original submitted"
                    className="max-h-72 w-full object-contain"
                  />
                </div>
              </div>
            )}

            <div className={`space-y-1.5 ${!result.localPreviewUrl ? "md:col-span-2" : ""}`}>
              <p className="flex items-center gap-1.5 text-xs font-medium text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                ELA Forensic Heatmap
              </p>
              <div className="overflow-hidden rounded-xl border border-amber-500/30 bg-slate-900">
                <img
                  src={result.ela_image}
                  alt="Error Level Analysis Heatmap"
                  className="max-h-72 w-full object-contain"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Informational banner when image/video was served from on-chain cache */}
      {result.already_verified && result.content_type !== "text" && (
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/20 bg-sky-500/5 px-3.5 py-2.5 text-xs text-sky-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Because this file hash matched an existing on-chain verification record, heavy AI
            media pipelines and ELA heatmap generation were bypassed for instant verification.
          </span>
        </div>
      )}

      {/* EXIF Metadata Summary */}
      {exifEntries.length > 0 && (
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4">
          <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Extracted Metadata &amp; EXIF Tags
          </p>
          <div className="flex flex-wrap gap-2">
            {exifEntries.map(([key, val]) => (
              <div
                key={key}
                className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1 text-[11px]"
              >
                <span className="font-medium text-slate-400">{key}: </span>
                <span className="font-mono text-slate-200">{String(val)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
