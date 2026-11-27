import { useEffect, useState } from "react";
import { AlertTriangle, ShieldAlert, ShieldCheck } from "lucide-react";

interface TrustScoreGaugeProps {
  score: number;
  verdict: string;
}

function getScorePalette(score: number) {
  if (score >= 71) {
    return {
      stroke: "#10b981",
      trackGlow: "drop-shadow(0 0 14px rgba(16, 185, 129, 0.35))",
      textClass: "text-emerald-400",
      badgeClass: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
      Icon: ShieldCheck,
    };
  }
  if (score >= 36) {
    return {
      stroke: "#f59e0b",
      trackGlow: "drop-shadow(0 0 14px rgba(245, 158, 11, 0.32))",
      textClass: "text-amber-400",
      badgeClass: "border-amber-500/30 bg-amber-500/15 text-amber-300",
      Icon: AlertTriangle,
    };
  }
  return {
    stroke: "#ef4444",
    trackGlow: "drop-shadow(0 0 14px rgba(239, 68, 68, 0.35))",
    textClass: "text-rose-400",
    badgeClass: "border-rose-500/30 bg-rose-500/15 text-rose-300",
    Icon: ShieldAlert,
  };
}

export function TrustScoreGauge({ score, verdict }: TrustScoreGaugeProps) {
  const clampedTarget = Math.max(0, Math.min(100, Math.round(score)));
  const [displayScore, setDisplayScore] = useState(0);

  useEffect(() => {
    let frameId = 0;
    const duration = 700;
    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayScore(Math.round(eased * clampedTarget));
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };

    setDisplayScore(0);
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [clampedTarget]);

  const size = 188;
  const strokeWidth = 14;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (displayScore / 100) * circumference;

  const palette = getScorePalette(clampedTarget);
  const VerdictIcon = palette.Icon;

  return (
    <div className="cyber-card flex flex-col items-center justify-center p-6 text-center">
      <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-400">
        Credibility Trust Score
      </p>

      <div className="relative flex items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          style={{ filter: palette.trackGlow }}
        >
          {/* Background track */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(30, 41, 59, 0.9)"
            strokeWidth={strokeWidth}
          />
          {/* Animated score arc */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={palette.stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        </svg>

        <div className="absolute flex flex-col items-center">
          <span className={`text-4xl font-extrabold tracking-tight ${palette.textClass}`}>
            {displayScore}
            <span className="text-xl font-semibold opacity-80">%</span>
          </span>
          <span className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            of 100
          </span>
        </div>
      </div>

      <div
        className={`mt-4 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${palette.badgeClass}`}
      >
        <VerdictIcon className="h-4 w-4" />
        <span>{verdict}</span>
      </div>

      <div className="mt-4 flex w-full items-center justify-between border-t border-slate-800/80 pt-3 text-[11px] text-slate-500">
        <span className="text-rose-400/80">0–35 Fake</span>
        <span className="text-amber-400/80">36–70 Suspicious</span>
        <span className="text-emerald-400/80">71–100 Authentic</span>
      </div>
    </div>
  );
}
