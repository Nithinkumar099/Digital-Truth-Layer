import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Database,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Search,
} from "lucide-react";
import { BlockchainProofCard } from "./components/BlockchainProofCard";
import { ExplainabilityPanel } from "./components/ExplainabilityPanel";
import { Header } from "./components/Header";
import { LookupTab } from "./components/LookupTab";
import { MediaUploadZone } from "./components/MediaUploadZone";
import { PublicLedgerTab } from "./components/PublicLedgerTab";
import { TextVerifyTab } from "./components/TextVerifyTab";
import { TrustScoreGauge } from "./components/TrustScoreGauge";
import { VerificationProgress } from "./components/VerificationProgress";
import {
  ApiError,
  fetchHealth,
  verifyAudio,
  verifyImage,
  verifyText,
  verifyVideo,
} from "./services/api";
import type {
  ActiveTab,
  HealthResponse,
  VerificationResult,
} from "./types/verification";

const TABS: {
  id: ActiveTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "text", label: "Text Verification", Icon: FileText },
  { id: "image", label: "Image Verification", Icon: FileImage },
  { id: "video", label: "Video Verification", Icon: FileVideo },
  { id: "audio", label: "Audio Verification", Icon: FileAudio },
  { id: "lookup", label: "On-Chain Lookup", Icon: Search },
  { id: "ledger", label: "Public Ledger", Icon: Database },
];

function getInitialLookupFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const param = new URLSearchParams(window.location.search).get("lookup");
  return param ? param.trim() : null;
}

export function App() {
  const [lookupTarget, setLookupTarget] = useState<{
    hash: string | null;
    nonce: number;
  }>(() => ({
    hash: getInitialLookupFromUrl(),
    nonce: 0,
  }));
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    getInitialLookupFromUrl() ? "lookup" : "text"
  );

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [verifying, setVerifying] = useState(false);
  const [verifyingType, setVerifyingType] = useState<string>("content");
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [resultsByTab, setResultsByTab] = useState<
    Partial<Record<"text" | "image" | "video" | "audio", VerificationResult>>
  >({});
  const [recentHashes, setRecentHashes] = useState<string[]>([]);

  const activeResult =
    activeTab === "text" ||
    activeTab === "image" ||
    activeTab === "video" ||
    activeTab === "audio"
      ? resultsByTab[activeTab] ?? null
      : null;

  const refreshHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
      setHealthError(null);
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : "Backend offline");
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshHealth();
    const timer = setInterval(refreshHealth, 15_000);
    return () => clearInterval(timer);
  }, [refreshHealth]);

  const recordResult = (
    tab: "text" | "image" | "video" | "audio",
    res: VerificationResult,
    previewFile?: File
  ) => {
    const ownedPreviewUrl =
      previewFile && res.content_type === "image"
        ? URL.createObjectURL(previewFile)
        : null;
    setResultsByTab((prev) => {
      const oldPreview = prev[tab]?.localPreviewUrl;
      if (oldPreview) {
        URL.revokeObjectURL(oldPreview);
      }
      return {
        ...prev,
        [tab]: { ...res, localPreviewUrl: ownedPreviewUrl },
      };
    });
    setRecentHashes((prev) =>
      [res.content_hash, ...prev.filter((h) => h !== res.content_hash)].slice(0, 6)
    );
  };

  useEffect(() => {
    return () => {
      Object.values(resultsByTab).forEach((entry) => {
        if (entry?.localPreviewUrl) {
          URL.revokeObjectURL(entry.localPreviewUrl);
        }
      });
    };
  }, [resultsByTab]);

  const handleRunVerification = async (
    tab: "text" | "image" | "video" | "audio",
    action: () => Promise<VerificationResult>,
    previewFile?: File
  ) => {
    setVerifying(true);
    setVerifyingType(tab);
    setVerifyError(null);
    setResultsByTab((prev) => {
      const oldPreview = prev[tab]?.localPreviewUrl;
      if (oldPreview) {
        URL.revokeObjectURL(oldPreview);
      }
      const next = { ...prev };
      delete next[tab];
      return next;
    });

    try {
      const data = await action();
      recordResult(tab, data, previewFile);
      refreshHealth();
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Verification failed due to an unexpected error.";
      setVerifyError(message);
    } finally {
      setVerifying(false);
    }
  };

  const handleTabChange = (tab: ActiveTab) => {
    setActiveTab(tab);
    setVerifyError(null);
  };

  const handleInspectHash = (contentHash: string) => {
    setLookupTarget((prev) => ({ hash: contentHash, nonce: prev.nonce + 1 }));
    setVerifyError(null);
    setActiveTab("lookup");
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header
        health={health}
        healthLoading={healthLoading}
        healthError={healthError}
        onRefreshHealth={refreshHealth}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        {/* Offline / Disconnected Warning Banner */}
        {(healthError || (health && (health.blockchain !== "connected" || !health.contract_deployed))) && (
          <div className="cyber-card flex items-start gap-3 border-amber-500/40 bg-amber-950/25 px-5 py-3.5 text-xs text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <span className="font-semibold text-amber-300">
                {healthError
                  ? "Backend Server Offline: "
                  : health?.blockchain !== "connected"
                  ? "Blockchain Node Disconnected: "
                  : "Smart Contract Not Deployed: "}
              </span>
              <span>
                {healthError ||
                  health?.error ||
                  "Start the local Hardhat node (`npx hardhat node`) and deploy TruthLayer before submitting verifications."}
              </span>
            </div>
          </div>
        )}

        {/* Tab Navigation */}
        <nav
          aria-label="Verification workspace tabs"
          className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-1.5 backdrop-blur-xl sm:grid-cols-3 lg:grid-cols-6"
        >
          {TABS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleTabChange(id)}
                className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition sm:text-sm ${
                  isActive
                    ? "bg-gradient-to-r from-emerald-500/20 to-cyan-500/20 text-white border border-emerald-500/40 shadow-inner"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200 border border-transparent"
                }`}
              >
                <Icon className={`h-4 w-4 ${isActive ? "text-emerald-400" : ""}`} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Workspace Tab */}
        {activeTab === "text" && (
          <TextVerifyTab
            disabled={verifying}
            onVerify={(text) => handleRunVerification("text", () => verifyText(text))}
          />
        )}

        {activeTab === "image" && (
          <MediaUploadZone
            mode="image"
            disabled={verifying}
            onVerify={(file) =>
              handleRunVerification("image", () => verifyImage(file), file)
            }
          />
        )}

        {activeTab === "video" && (
          <MediaUploadZone
            mode="video"
            disabled={verifying}
            onVerify={(file) =>
              handleRunVerification("video", () => verifyVideo(file))
            }
          />
        )}

        {activeTab === "audio" && (
          <MediaUploadZone
            mode="audio"
            disabled={verifying}
            onVerify={(file) =>
              handleRunVerification("audio", () => verifyAudio(file))
            }
          />
        )}

        {activeTab === "lookup" && (
          <LookupTab
            recentHashes={recentHashes}
            initialLookupHash={lookupTarget.hash}
            lookupNonce={lookupTarget.nonce}
          />
        )}

        {activeTab === "ledger" && (
          <PublicLedgerTab
            health={health}
            healthError={healthError}
            onInspectHash={handleInspectHash}
          />
        )}

        {/* Loading Progress (shown on verification tabs) */}
        {activeTab !== "lookup" && activeTab !== "ledger" && verifying && (
          <VerificationProgress contentType={verifyingType} />
        )}

        {/* Error Banner */}
        {activeTab !== "lookup" && activeTab !== "ledger" && verifyError && (
          <div className="cyber-card flex items-start gap-3 border-rose-500/40 bg-rose-950/30 p-5 text-sm text-rose-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold text-rose-300">Verification Error</p>
              <p className="mt-0.5 text-xs leading-relaxed text-rose-200/90">
                {verifyError}
              </p>
            </div>
          </div>
        )}

        {/* Results Dashboard */}
        {activeTab !== "lookup" && activeTab !== "ledger" && !verifying && activeResult && (
          <section className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <TrustScoreGauge
                  score={activeResult.trust_score}
                  verdict={activeResult.verdict}
                />
              </div>
              <div className="lg:col-span-8">
                <BlockchainProofCard
                  contentHash={activeResult.content_hash}
                  txHash={activeResult.tx_hash}
                  timestamp={activeResult.timestamp}
                  contentType={activeResult.content_type}
                  verifiedBy={activeResult.verified_by}
                  contractAddress={activeResult.contract_address}
                  alreadyVerified={activeResult.already_verified}
                  similarMatch={activeResult.similar_match}
                  matchedHash={activeResult.matched_hash}
                  hammingDistance={activeResult.hamming_distance}
                  trustScore={activeResult.trust_score}
                  verdict={activeResult.verdict}
                  reasons={activeResult.reasons}
                />
              </div>
            </div>

            <ExplainabilityPanel result={activeResult} />
          </section>
        )}
      </main>

      <footer className="border-t border-slate-900/90 py-4 text-center text-xs text-slate-500">
        Digital Truth Layer · SHA-256 Fingerprinting · Explainable AI · Ethereum / Hardhat
        Provenance
      </footer>
    </div>
  );
}

export default App;
