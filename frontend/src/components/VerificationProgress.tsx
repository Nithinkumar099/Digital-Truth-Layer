import { useEffect, useState } from "react";
import { Cpu, Database, Hash, Loader2, ShieldCheck } from "lucide-react";

interface VerificationProgressProps {
  contentType: string;
}

const STEPS = [
  { label: "Hashing content (SHA-256)", Icon: Hash },
  { label: "Checking blockchain registry", Icon: Database },
  { label: "Running AI forensic analysis", Icon: Cpu },
  { label: "Anchoring immutable proof", Icon: ShieldCheck },
];

export function VerificationProgress({ contentType }: VerificationProgressProps) {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    setActiveStep(0);
    const interval = setInterval(() => {
      setActiveStep((prev) => (prev < STEPS.length - 1 ? prev + 1 : prev));
    }, 850);
    return () => clearInterval(interval);
  }, [contentType]);

  return (
    <div className="cyber-card border-emerald-500/30 p-6">
      <div className="mb-4 flex items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
        <div>
          <p className="text-sm font-semibold text-white">
            Verifying {contentType} authenticity…
          </p>
          <p className="text-xs text-slate-400">
            Hashing content → Checking blockchain → Running AI analysis
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
        {STEPS.map((step, idx) => {
          const StepIcon = step.Icon;
          const done = idx < activeStep;
          const active = idx === activeStep;
          return (
            <div
              key={step.label}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs transition ${
                active
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200"
                  : done
                  ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-200"
                  : "border-slate-800 bg-slate-950/50 text-slate-500"
              }`}
            >
              <StepIcon className={`h-4 w-4 shrink-0 ${active ? "animate-pulse" : ""}`} />
              <span className="font-medium">{step.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
