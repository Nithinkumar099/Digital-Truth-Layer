import { useState } from "react";
import { AlertTriangle, CheckCircle, Eraser, ShieldCheck } from "lucide-react";

interface TextVerifyTabProps {
  disabled?: boolean;
  onVerify: (text: string) => void;
}

const MAX_CHARS = 50_000;

const SAMPLE_REAL =
  "According to a 2025 peer-reviewed report published in Nature Climate Change by researchers at ETH Zurich, global renewable electricity generation rose by 14.2% year-over-year in 2024, supported by grid-scale battery deployments across Europe and Asia.";

const SAMPLE_FAKE =
  "SHOCKING BOMBSHELL!! Doctors HATE this 100% PROVEN miracle cure that Big Pharma doesn't want you to know!! Mainstream media won't tell you the truth—SHARE IMMEDIATELY before they delete this!!";

export function TextVerifyTab({ disabled = false, onVerify }: TextVerifyTabProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) {
      setError("Please enter text or load a sample before running verification.");
      return;
    }
    if (text.length > MAX_CHARS) {
      setError(`Text exceeds maximum limit of ${MAX_CHARS.toLocaleString()} characters.`);
      return;
    }
    setError(null);
    onVerify(text);
  };

  return (
    <form onSubmit={handleSubmit} className="cyber-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Text Credibility Verification
          </h2>
          <p className="text-xs text-slate-400">
            Detects clickbait, emotional manipulation, attribution cues, and linguistic anomalies.
          </p>
        </div>

        {/* Quick demo sample buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setError(null);
              setText(SAMPLE_REAL);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <CheckCircle className="h-3.5 w-3.5" />
            Test Real
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setError(null);
              setText(SAMPLE_FAKE);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Test Fake
          </button>
        </div>
      </div>

      <textarea
        rows={7}
        value={text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          if (error) setError(null);
        }}
        placeholder="Paste news excerpt, social post, or claim to verify authenticity and anchor proof on-chain..."
        className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-sm leading-relaxed text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60"
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs">
          <span
            className={`font-mono ${
              text.length > MAX_CHARS ? "text-rose-400" : "text-slate-400"
            }`}
          >
            {text.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} chars
          </span>
          {text.length > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setText("");
                setError(null);
              }}
              className="inline-flex items-center gap-1 text-slate-400 transition hover:text-slate-200"
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={disabled || !text.trim()}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4" />
          Verify Content
        </button>
      </div>

      {error && (
        <p className="mt-3 text-xs font-medium text-rose-400">{error}</p>
      )}
    </form>
  );
}
