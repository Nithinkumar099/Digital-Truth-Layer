import { useState } from "react";
import {
  Check,
  Clock,
  Copy,
  DatabaseZap,
  ExternalLink,
  FileCode2,
  FileDown,
  Hash,
  Link2,
  Loader2,
  ScanSearch,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { downloadVerificationCertificate } from "../utils/certificateGenerator";
import { formatUnixTimestamp, truncateHash } from "../utils/crypto";

const EXPLORER_TX_BASE = (import.meta.env.VITE_EXPLORER_TX_URL || "").trim();

function buildExplorerTxUrl(txHash: string): string | null {
  if (!EXPLORER_TX_BASE || !/^https?:\/\//i.test(EXPLORER_TX_BASE)) {
    return null;
  }
  const base = EXPLORER_TX_BASE.endsWith("/")
    ? EXPLORER_TX_BASE
    : `${EXPLORER_TX_BASE}/`;
  return `${base}${txHash}`;
}

interface BlockchainProofCardProps {
  contentHash: string;
  txHash: string | null;
  timestamp: number;
  contentType: string;
  verifiedBy: string | null;
  contractAddress: string | null;
  alreadyVerified: boolean;
  similarMatch?: boolean;
  matchedHash?: string | null;
  hammingDistance?: number | null;
  trustScore?: number;
  verdict?: string;
  reasons?: string[];
}

interface CopyRowProps {
  label: string;
  value: string;
  icon: React.ReactNode;
  truncate?: boolean;
  href?: string | null;
}

function CopyableRow({
  label,
  value,
  icon,
  truncate = false,
  href = null,
}: CopyRowProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may fail in non-secure contexts
    }
  };

  const displayValue = truncate ? truncateHash(value, 14, 12) : value;

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
          {icon}
          <span>{label}</span>
        </div>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open transaction on block explorer (${value})`}
            className="mt-0.5 inline-flex max-w-full items-center gap-1.5 font-mono text-xs text-cyan-300 underline decoration-cyan-500/40 underline-offset-2 transition hover:text-cyan-200 hover:decoration-cyan-300"
          >
            <span className="truncate">{displayValue}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        ) : (
          <p className="mt-0.5 truncate font-mono text-xs text-slate-200" title={value}>
            {displayValue}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-medium text-cyan-300 transition hover:border-cyan-400/50 hover:bg-cyan-500/20 hover:text-white"
          >
            <span>Explorer</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

export function BlockchainProofCard({
  contentHash,
  txHash,
  timestamp,
  contentType,
  verifiedBy,
  contractAddress,
  alreadyVerified,
  similarMatch = false,
  matchedHash = null,
  hammingDistance = null,
  trustScore = 0,
  verdict = "Verified",
  reasons = [],
}: BlockchainProofCardProps) {
  const formattedTime = formatUnixTimestamp(timestamp);
  const [exportingPdf, setExportingPdf] = useState(false);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await downloadVerificationCertificate({
        trustScore,
        verdict,
        contentType,
        timestamp,
        contentHash,
        txHash,
        verifiedBy,
        contractAddress,
        alreadyVerified,
        similarMatch,
        matchedHash,
        reasons,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="cyber-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Blockchain Provenance Proof
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          {similarMatch ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/35 bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-300">
              <ScanSearch className="h-3.5 w-3.5" />
              Visually Similar Content Matched On-Chain (Perceptual Hash)
            </span>
          ) : alreadyVerified ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-300">
              <DatabaseZap className="h-3.5 w-3.5" />
              Retrieved from On-Chain Cache
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Anchored on Blockchain
            </span>
          )}

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:border-emerald-400/60 hover:bg-emerald-500/25 hover:text-white disabled:opacity-50"
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileDown className="h-3.5 w-3.5" />
            )}
            <span>{exportingPdf ? "Generating..." : "Export Proof (PDF)"}</span>
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        <CopyableRow
          label={similarMatch ? "Submitted SHA-256 Content Hash" : "SHA-256 Content Hash"}
          value={contentHash}
          icon={<Hash className="h-3 w-3 text-emerald-400" />}
          truncate
        />

        {similarMatch && matchedHash && (
          <CopyableRow
            label={`Matched On-Chain Hash${
              typeof hammingDistance === "number"
                ? ` (pHash Distance: ${hammingDistance})`
                : ""
            }`}
            value={matchedHash}
            icon={<ScanSearch className="h-3 w-3 text-violet-400" />}
            truncate
          />
        )}

        {txHash ? (
          <CopyableRow
            label="Transaction Hash"
            value={txHash}
            icon={<Link2 className="h-3 w-3 text-cyan-400" />}
            truncate
            href={buildExplorerTxUrl(txHash)}
          />
        ) : (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 text-xs text-slate-400">
            Transaction hash unavailable from RPC log scan (record verified in contract state).
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <Clock className="h-3 w-3 text-amber-400" />
              <span>Timestamp</span>
            </div>
            <p className="mt-0.5 text-xs font-medium text-slate-200">{formattedTime.local}</p>
            <p className="mt-0.5 font-mono text-[10px] text-slate-500">{formattedTime.utc}</p>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <FileCode2 className="h-3 w-3 text-violet-400" />
              <span>Content Type</span>
            </div>
            <p className="mt-1 inline-block rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-xs uppercase text-slate-200">
              {contentType}
            </p>
          </div>
        </div>

        {verifiedBy && (
          <CopyableRow
            label="Verified By (Signer)"
            value={verifiedBy}
            icon={<UserCheck className="h-3 w-3 text-slate-400" />}
            truncate
          />
        )}

        {contractAddress && (
          <CopyableRow
            label="TruthLayer Contract"
            value={contractAddress}
            icon={<ShieldCheck className="h-3 w-3 text-slate-400" />}
            truncate
          />
        )}
      </div>
    </div>
  );
}
