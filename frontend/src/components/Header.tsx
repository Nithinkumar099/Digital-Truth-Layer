import { RefreshCw, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import type { HealthResponse } from "../types/verification";
import { truncateHash } from "../utils/crypto";

interface HeaderProps {
  health: HealthResponse | null;
  healthLoading: boolean;
  healthError: string | null;
  onRefreshHealth: () => void;
}

export function Header({
  health,
  healthLoading,
  healthError,
  onRefreshHealth,
}: HeaderProps) {
  const backendOnline = Boolean(
    health && (health.backend === "ok" || health.status === "ok") && !healthError
  );
  const rpcConnected = Boolean(
    backendOnline && health?.blockchain === "connected"
  );
  const chainReady = Boolean(rpcConnected && health?.contract_deployed);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        {/* Branding */}
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/20 via-cyan-500/10 to-slate-900 shadow-lg shadow-emerald-950/50">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                Digital Truth Layer
              </h1>
              <span className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider text-emerald-300 sm:inline-block">
                v1.0
              </span>
            </div>
            <p className="text-xs text-slate-400">
              AI Forensics &amp; Immutable Blockchain Provenance
            </p>
          </div>
        </div>

        {/* Live Connectivity Status Pill */}
        <div className="flex items-center gap-2.5">
          <div
            className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs"
            title={healthError || health?.error || "All systems operational"}
          >
            <span className="flex items-center gap-1.5">
              {backendOnline ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-rose-400" />
              )}
              <span className="font-medium text-slate-300">API:</span>
              <span
                className={
                  backendOnline
                    ? "font-semibold text-emerald-400"
                    : "font-semibold text-rose-400"
                }
              >
                {backendOnline ? "Online" : "Offline"}
              </span>
            </span>

            <span className="text-slate-700">|</span>

            <span className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  chainReady
                    ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                    : rpcConnected
                    ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]"
                    : "bg-rose-500"
                }`}
              />
              <span className="font-medium text-slate-300">Blockchain:</span>
              {chainReady && health ? (
                <span className="font-mono text-emerald-300">
                  Connected (#{health.chain_id} ·{" "}
                  {truncateHash(health.contract_address || "", 6, 4)})
                </span>
              ) : rpcConnected ? (
                <span className="font-semibold text-amber-300">
                  Contract Not Deployed
                </span>
              ) : (
                <span className="font-semibold text-rose-400">Disconnected</span>
              )}
            </span>
          </div>

          <button
            type="button"
            onClick={onRefreshHealth}
            disabled={healthLoading}
            title="Refresh backend & blockchain status"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/90 text-slate-400 transition hover:border-slate-700 hover:text-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${healthLoading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>
    </header>
  );
}
