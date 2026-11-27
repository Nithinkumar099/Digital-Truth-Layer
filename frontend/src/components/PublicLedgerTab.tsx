import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Check,
  Copy,
  Database,
  ExternalLink,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { ApiError, fetchHistory } from "../services/api";
import type {
  HealthResponse,
  HistoryRecord,
  HistoryResponse,
} from "../types/verification";
import { formatUnixTimestamp, truncateHash } from "../utils/crypto";

interface PublicLedgerTabProps {
  health: HealthResponse | null;
  healthError: string | null;
  onInspectHash: (contentHash: string) => void;
}

const EXPLORER_TX_BASE = (import.meta.env.VITE_EXPLORER_TX_URL || "").trim();

function buildExplorerUrl(txHash: string | null): string | null {
  if (!txHash || !EXPLORER_TX_BASE || !/^https?:\/\//i.test(EXPLORER_TX_BASE)) {
    return null;
  }
  const base = EXPLORER_TX_BASE.endsWith("/")
    ? EXPLORER_TX_BASE
    : `${EXPLORER_TX_BASE}/`;
  return `${base}${txHash}`;
}

function getScorePillClass(score: number): string {
  if (score >= 71) {
    return "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
  }
  if (score >= 36) {
    return "border-amber-500/35 bg-amber-500/15 text-amber-300";
  }
  return "border-rose-500/35 bg-rose-500/15 text-rose-300";
}

function getScoreLabel(score: number): string {
  if (score >= 71) return "Likely Authentic";
  if (score >= 36) return "Suspicious";
  return "Likely Fake";
}

function getTypeBadgeClass(contentType: string): string {
  switch (contentType.toLowerCase()) {
    case "text":
      return "border-cyan-500/30 bg-cyan-500/10 text-cyan-300";
    case "image":
      return "border-violet-500/30 bg-violet-500/10 text-violet-300";
    case "video":
      return "border-amber-500/30 bg-amber-500/10 text-amber-300";
    case "audio":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
    default:
      return "border-slate-700 bg-slate-800 text-slate-300";
  }
}

export function PublicLedgerTab({
  health,
  healthError,
  onInspectHash,
}: PublicLedgerTabProps) {
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchHistory(200);
      setHistory(data);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load on-chain verification history."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const filteredRecords = useMemo(() => {
    const rows: HistoryRecord[] = history?.records ?? [];
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((rec) => {
      if (typeFilter !== "all" && rec.content_type.toLowerCase() !== typeFilter) {
        return false;
      }
      if (tierFilter === "authentic" && rec.trust_score < 71) return false;
      if (
        tierFilter === "suspicious" &&
        (rec.trust_score < 36 || rec.trust_score > 70)
      ) {
        return false;
      }
      if (tierFilter === "fake" && rec.trust_score > 35) return false;

      if (q) {
        const matchContent = rec.content_hash.toLowerCase().includes(q);
        const matchTx = (rec.tx_hash || "").toLowerCase().includes(q);
        if (!matchContent && !matchTx) return false;
      }
      return true;
    });
  }, [history, searchQuery, typeFilter, tierFilter]);

  const handleCopyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(hash);
      setTimeout(() => setCopiedHash(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const stats = history?.stats ?? {
    total_verified: 0,
    authentic_count: 0,
    suspicious_count: 0,
    fake_count: 0,
    average_trust_score: 0,
  };

  const chainReady = Boolean(
    !healthError &&
      health?.backend === "ok" &&
      health?.blockchain === "connected" &&
      health?.contract_deployed
  );

  return (
    <div className="space-y-6">
      {/* 4 KPI Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="cyber-card p-5">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
            <span>Total Verified</span>
            <Database className="h-4 w-4 text-cyan-400" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-white">
            {loading && !history ? "—" : stats.total_verified}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.authentic_count} authentic · {stats.suspicious_count} suspicious
          </p>
        </div>

        <div className="cyber-card p-5">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
            <span>Flagged Fake</span>
            <ShieldAlert className="h-4 w-4 text-rose-400" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-rose-400">
            {loading && !history ? "—" : stats.fake_count}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Records scoring 0–35% trust
          </p>
        </div>

        <div className="cyber-card p-5">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
            <span>Average Trust Score</span>
            <BarChart3 className="h-4 w-4 text-emerald-400" />
          </div>
          <p
            className={`mt-2 text-3xl font-extrabold ${
              stats.average_trust_score >= 71
                ? "text-emerald-400"
                : stats.average_trust_score >= 36
                ? "text-amber-400"
                : stats.total_verified > 0
                ? "text-rose-400"
                : "text-slate-300"
            }`}
          >
            {loading && !history ? "—" : `${stats.average_trust_score}%`}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Mean across all on-chain records
          </p>
        </div>

        <div className="cyber-card p-5">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
            <span>Active Chain Status</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                chainReady
                  ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                  : "bg-rose-500"
              }`}
            />
            <span
              className={`text-lg font-bold ${
                chainReady ? "text-emerald-300" : "text-rose-400"
              }`}
            >
              {chainReady ? "Connected" : "Offline"}
            </span>
          </div>
          <p className="mt-1 truncate font-mono text-xs text-slate-400">
            {chainReady && health
              ? `Chain #${health.chain_id} · ${truncateHash(
                  health.contract_address || "",
                  8,
                  6
                )}`
              : healthError || health?.error || "Node unreachable"}
          </p>
        </div>
      </div>

      {/* Search, Filters & Table Card */}
      <div className="cyber-card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Public On-Chain Verification Ledger
            </h2>
            <p className="text-xs text-slate-400">
              Live immutable <span className="font-mono text-slate-300">ContentVerified</span>{" "}
              events queried directly from the TruthLayer smart contract.
            </p>
          </div>

          <button
            type="button"
            onClick={loadHistory}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Ledger
          </button>
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by SHA-256 content hash or transaction hash..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950/80 py-2 pl-10 pr-4 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 text-slate-500">
              <Filter className="h-3.5 w-3.5" />
              Type:
            </span>
            {(["all", "text", "image", "video", "audio"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`rounded-lg border px-2.5 py-1 font-medium capitalize transition ${
                  typeFilter === t
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                    : "border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200"
                }`}
              >
                {t}
              </button>
            ))}

            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              aria-label="Filter by trust verdict tier"
              className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-cyan-500/50"
            >
              <option value="all">All Verdicts</option>
              <option value="authentic">Likely Authentic (71–100%)</option>
              <option value="suspicious">Suspicious (36–70%)</option>
              <option value="fake">Likely Fake (0–35%)</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Loading state */}
        {loading && !history && (
          <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            <span>Querying TruthLayer smart contract events…</span>
          </div>
        )}

        {/* Ledger Table */}
        {!error && (!loading || history) && (
          <div className="overflow-x-auto rounded-xl border border-slate-800/80">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-3">Content Hash</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Trust Score</th>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Transaction</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 bg-slate-900/40">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-10 text-center text-xs text-slate-500"
                    >
                      {stats.total_verified === 0
                        ? "No verifications anchored on the current contract yet."
                        : "No records match the current search or filter criteria."}
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((rec) => {
                    const explorerUrl = buildExplorerUrl(rec.tx_hash);
                    const formatted = formatUnixTimestamp(rec.timestamp);
                    return (
                      <tr
                        key={`${rec.content_hash}-${rec.tx_hash || rec.timestamp}`}
                        className="transition hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="font-mono text-slate-200"
                              title={rec.content_hash}
                            >
                              {truncateHash(rec.content_hash, 10, 8)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyHash(rec.content_hash)}
                              title="Copy SHA-256 hash"
                              className="rounded p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                            >
                              {copiedHash === rec.content_hash ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded-md border px-2 py-0.5 font-mono text-[11px] uppercase ${getTypeBadgeClass(
                              rec.content_type
                            )}`}
                          >
                            {rec.content_type}
                          </span>
                        </td>

                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold ${getScorePillClass(
                              rec.trust_score
                            )}`}
                          >
                            <span>{rec.trust_score}%</span>
                            <span className="hidden opacity-85 sm:inline">
                              · {getScoreLabel(rec.trust_score)}
                            </span>
                          </span>
                        </td>

                        <td className="px-4 py-3 text-slate-300" title={formatted.utc}>
                          {formatted.local}
                        </td>

                        <td className="px-4 py-3 font-mono">
                          {rec.tx_hash ? (
                            explorerUrl ? (
                              <a
                                href={explorerUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-cyan-300 underline decoration-cyan-500/40 underline-offset-2 hover:text-cyan-200"
                              >
                                {truncateHash(rec.tx_hash, 8, 6)}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-slate-400" title={rec.tx_hash}>
                                {truncateHash(rec.tx_hash, 8, 6)}
                              </span>
                            )
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onInspectHash(rec.content_hash)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:border-cyan-400/60 hover:bg-cyan-500/20 hover:text-white"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Inspect
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
