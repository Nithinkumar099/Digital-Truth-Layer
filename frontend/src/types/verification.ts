export type ContentType = "text" | "image" | "video" | "audio";

export type ActiveTab = "text" | "image" | "video" | "audio" | "lookup" | "ledger";

export type Verdict = "Likely Authentic" | "Suspicious" | "Likely Fake" | string;

export interface SourceCitation {
  title: string;
  url: string;
}

export interface VerificationResult {
  content_hash: string;
  content_type: ContentType | string;
  trust_score: number;
  verdict: Verdict;
  reasons: string[];
  sources?: SourceCitation[];
  already_verified: boolean;
  similar_match?: boolean;
  matched_hash?: string | null;
  hamming_distance?: number | null;
  phash?: string | null;
  tx_hash: string | null;
  timestamp: number;
  verified_by: string | null;
  contract_address: string | null;
  ela_image: string | null;
  exif_summary: Record<string, string> | null;
  frames_analyzed: number | null;
  transcript?: string | null;
  metadata: Record<string, unknown> | null;
  /** Client-side preview URL captured during submission for side-by-side ELA comparison */
  localPreviewUrl?: string | null;
}

export interface LookupResult {
  found: boolean;
  content_hash: string;
  content_type: ContentType | string | null;
  trust_score: number | null;
  verdict: Verdict | null;
  timestamp: number | null;
  verified_by: string | null;
  tx_hash: string | null;
  contract_address: string | null;
}

export interface HealthResponse {
  backend: "ok" | string;
  status: string;
  blockchain: "connected" | "disconnected" | string;
  contract_address: string | null;
  contract_deployed: boolean;
  chain_id?: number | null;
  block_number?: number | null;
  rpc_url?: string | null;
  error?: string | null;
}

export interface HistoryStats {
  total_verified: number;
  authentic_count: number;
  suspicious_count: number;
  fake_count: number;
  average_trust_score: number;
}

export interface HistoryRecord {
  content_hash: string;
  trust_score: number;
  content_type: ContentType | string;
  timestamp: number;
  tx_hash: string | null;
}

export interface HistoryResponse {
  stats: HistoryStats;
  records: HistoryRecord[];
  contract_address?: string | null;
  chain_id?: number | null;
}
