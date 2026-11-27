import { ethers } from "ethers";
import contractConfig from "../contract_config.json";
import type {
  HealthResponse,
  HistoryResponse,
  LookupResult,
  VerificationResult,
} from "../types/verification";
import { normalizeHexHash } from "../utils/crypto";

const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const RPC_URL = import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const detail =
      payload &&
      typeof payload === "object" &&
      "detail" in payload &&
      typeof (payload as { detail?: unknown }).detail === "string"
        ? (payload as { detail: string }).detail
        : `Request failed with status ${res.status}`;
    throw new ApiError(detail, res.status);
  }

  return payload as T;
}

async function safeFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new ApiError(
      `Cannot reach backend server at ${API_BASE_URL}. Ensure FastAPI is running on port 8000.`,
      0
    );
  }
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await safeFetch(`${API_BASE_URL}/api/health`);
  return parseResponse<HealthResponse>(res);
}

export async function verifyText(text: string): Promise<VerificationResult> {
  const res = await safeFetch(`${API_BASE_URL}/api/verify/text`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  return parseResponse<VerificationResult>(res);
}

export async function verifyImage(file: File): Promise<VerificationResult> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await safeFetch(`${API_BASE_URL}/api/verify/image`, {
    method: "POST",
    body: formData,
  });
  return parseResponse<VerificationResult>(res);
}

export async function verifyVideo(file: File): Promise<VerificationResult> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await safeFetch(`${API_BASE_URL}/api/verify/video`, {
    method: "POST",
    body: formData,
  });
  return parseResponse<VerificationResult>(res);
}

export async function verifyAudio(file: File): Promise<VerificationResult> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await safeFetch(`${API_BASE_URL}/api/verify/audio`, {
    method: "POST",
    body: formData,
  });
  return parseResponse<VerificationResult>(res);
}

export async function lookupByHash(contentHash: string): Promise<LookupResult> {
  const normalized = normalizeHexHash(contentHash);
  const res = await safeFetch(
    `${API_BASE_URL}/api/lookup/${encodeURIComponent(normalized)}`
  );
  return parseResponse<LookupResult>(res);
}

export async function fetchHistory(limit = 200): Promise<HistoryResponse> {
  const res = await safeFetch(`${API_BASE_URL}/api/history?limit=${limit}`);
  return parseResponse<HistoryResponse>(res);
}

/**
 * Direct read-only RPC verification using Ethers.js and the exported TruthLayer ABI.
 * Useful as a trustless independent check straight against the JSON-RPC node.
 */
export async function lookupDirectOnRpc(contentHash: string): Promise<{
  found: boolean;
  trustScore: number;
  contentType: string;
  timestamp: number;
  verifiedBy: string;
  contractAddress: string;
}> {
  const normalized = normalizeHexHash(contentHash);
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const contract = new ethers.Contract(
    contractConfig.contractAddress,
    contractConfig.abi,
    provider
  );
  const [found, record] = await contract.getVerification(normalized);
  return {
    found: Boolean(found),
    trustScore: Number(record.trustScore),
    contentType: String(record.contentType),
    timestamp: Number(record.timestamp),
    verifiedBy: String(record.verifiedBy),
    contractAddress: contractConfig.contractAddress,
  };
}
