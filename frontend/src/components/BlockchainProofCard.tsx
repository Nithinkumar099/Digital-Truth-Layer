import { useState } from "react";
import {
  Check,
  Clock,
  Copy,
  DatabaseZap,
  FileCode2,
  Hash,
  Link2,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { formatUnixTimestamp, truncateHash } from "../utils/crypto";

interface BlockchainProofCardProps {
  contentHash: string;
  txHash: string | null;
  timestamp: number;
  contentType: string;
  verifiedBy: string | null;
  contractAddress: string | null;
  alreadyVerified: boolean;
}

interface CopyRowProps {
  label: string;
  value: string;
  icon: React.ReactNode;
  truncate?: boolean;
}

function CopyableRow({ label, value, icon, truncate = false }: CopyRowProps) {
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

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
          {icon}
          <span>{label}</span>
        </div>
        <p className="mt-0.5 truncate font-mono text-xs text-slate-200" title={value}>
          {truncate ? truncateHash(value, 14, 12) : value}
        </p>
      </div>
      <button
        type="button"
        onClick={handleCopy}
        className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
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
}: BlockchainProofCardProps) {
  const formattedTime = formatUnixTimestamp(timestamp);

  return (
    <div className="cyber-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Blockchain Provenance Proof
        </h3>

        {alreadyVerified ? (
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
      </div>

      <div className="space-y-2.5">
        <CopyableRow
          label="SHA-256 Content Hash"
          value={contentHash}
          icon={<Hash className="h-3 w-3 text-emerald-400" />}
          truncate
        />

        {txHash ? (
          <CopyableRow
            label="Transaction Hash"
            value={txHash}
            icon={<Link2 className="h-3 w-3 text-cyan-400" />}
            truncate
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
