import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  FileSearch,
  Hash,
  Loader2,
  Search,
  SearchX,
  Upload,
} from "lucide-react";
import { ApiError, lookupByHash } from "../services/api";
import type { LookupResult } from "../types/verification";
import {
  computeFileSha256,
  isValidSha256Hex,
  normalizeHexHash,
  truncateHash,
} from "../utils/crypto";
import { BlockchainProofCard } from "./BlockchainProofCard";
import { TrustScoreGauge } from "./TrustScoreGauge";

interface LookupTabProps {
  recentHashes: string[];
  initialLookupHash?: string | null;
  lookupNonce?: number;
}

export function LookupTab({
  recentHashes,
  initialLookupHash = null,
  lookupNonce = 0,
}: LookupTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoLookedUpKeyRef = useRef<string | null>(null);

  const [hashInput, setHashInput] = useState(initialLookupHash ?? "");
  const [fileName, setFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);

  const executeLookup = useCallback(async (rawHash: string) => {
    const trimmed = rawHash.trim();
    if (!isValidSha256Hex(trimmed)) {
      setError(
        "Please enter a valid 64-character SHA-256 hex hash (with or without 0x prefix)."
      );
      setLookupResult(null);
      return;
    }

    const normalized = normalizeHexHash(trimmed);
    setHashInput(normalized);
    setError(null);
    setLoading(true);

    try {
      const res = await lookupByHash(normalized);
      setLookupResult(res);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Unexpected error querying blockchain registry.";
      setError(msg);
      setLookupResult(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialLookupHash) return;
    const key = `${initialLookupHash}:${lookupNonce}`;
    if (autoLookedUpKeyRef.current !== key) {
      autoLookedUpKeyRef.current = key;
      setFileName(null);
      executeLookup(initialLookupHash);
    }
  }, [initialLookupHash, lookupNonce, executeLookup]);

  const handleFileHash = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setFileName(file.name);
    setLoading(true);
    try {
      const sha = await computeFileSha256(file);
      await executeLookup(sha);
    } catch (err) {
      setLoading(false);
      setError(err instanceof Error ? err.message : "Failed to hash file in browser.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="cyber-card space-y-5 p-6">
        <div>
          <h2 className="text-base font-semibold text-white">
            On-Chain Provenance Lookup
          </h2>
          <p className="text-xs text-slate-400">
            Paste a SHA-256 content hash or drop any file to compute its hash locally via Web
            Crypto API and verify its immutable record on-chain.
          </p>
        </div>

        {/* Hash Search Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFileName(null);
            executeLookup(hashInput);
          }}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Hash className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={hashInput}
              onChange={(e) => {
                setHashInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="0x... (64-character SHA-256 hex digest)"
              className="w-full rounded-xl border border-slate-800 bg-slate-950/80 py-2.5 pl-10 pr-4 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20 sm:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !hashInput.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Lookup Record
          </button>
        </form>

        {/* Browser-side File Hasher Dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFileHash(e.dataTransfer.files?.[0]);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-dashed border-slate-700/80 bg-slate-950/40 px-4 py-3.5 transition hover:border-cyan-500/50 hover:bg-slate-900/50"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900">
              <FileSearch className="h-4 w-4 text-cyan-400" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-200 sm:text-sm">
                {fileName
                  ? `Hashed locally: ${fileName}`
                  : "Or drop / select a file to hash locally in your browser"}
              </p>
              <p className="text-[11px] text-slate-500">
                Computed with window.crypto.subtle (no upload required for lookup)
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300">
            <Upload className="h-3.5 w-3.5" />
            Choose File
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          onChange={(e) => handleFileHash(e.target.files?.[0])}
          className="hidden"
        />

        {/* Quick access to hashes verified in this session */}
        {recentHashes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-500">Recent verifications:</span>
            {recentHashes.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setFileName(null);
                  executeLookup(h);
                }}
                className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 font-mono text-[11px] text-cyan-300 transition hover:border-cyan-500/40 hover:bg-cyan-500/10"
              >
                {truncateHash(h, 8, 6)}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Lookup Results */}
      {lookupResult && lookupResult.found && lookupResult.trust_score !== null && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <TrustScoreGauge
              score={lookupResult.trust_score}
              verdict={lookupResult.verdict || "Verified"}
            />
          </div>
          <div className="lg:col-span-8">
            <BlockchainProofCard
              contentHash={lookupResult.content_hash}
              txHash={lookupResult.tx_hash}
              timestamp={lookupResult.timestamp || 0}
              contentType={lookupResult.content_type || "unknown"}
              verifiedBy={lookupResult.verified_by}
              contractAddress={lookupResult.contract_address}
              alreadyVerified={true}
              trustScore={lookupResult.trust_score}
              verdict={lookupResult.verdict || "Verified"}
              reasons={[
                "Verification record retrieved directly from the immutable TruthLayer smart contract.",
                `Content hash ${lookupResult.content_hash} was anchored on-chain with a trust score of ${lookupResult.trust_score}%.`,
              ]}
            />
          </div>
        </div>
      )}

      {lookupResult && !lookupResult.found && (
        <div className="cyber-card flex items-start gap-3.5 border-amber-500/30 p-6">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10">
            <SearchX className="h-5 w-5 text-amber-400" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-amber-300">
              No On-Chain Verification Record Found
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              This SHA-256 fingerprint has not been anchored to the{" "}
              <span className="font-mono text-slate-300">TruthLayer</span> smart contract yet.
              Submit the content under Text, Image, or Video Verification to analyze and anchor
              it.
            </p>
            <p className="mt-2 break-all font-mono text-[11px] text-slate-500">
              Queried hash: {lookupResult.content_hash}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
