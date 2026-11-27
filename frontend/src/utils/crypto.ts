const HEX_SHA256_RE = /^(0x)?[0-9a-fA-F]{64}$/;

export function isValidSha256Hex(value: string): boolean {
  return HEX_SHA256_RE.test(value.trim());
}

export function normalizeHexHash(value: string): string {
  const cleaned = value.trim().toLowerCase();
  return cleaned.startsWith("0x") ? cleaned : `0x${cleaned}`;
}

function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `0x${hex}`;
}

export async function computeFileSha256(file: File): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error("Web Crypto API is unavailable in this browser context.");
  }
  const arrayBuffer = await file.arrayBuffer();
  const digest = await window.crypto.subtle.digest("SHA-256", arrayBuffer);
  return bufferToHex(digest);
}

export async function computeTextSha256(text: string): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error("Web Crypto API is unavailable in this browser context.");
  }
  const encoded = new TextEncoder().encode(text);
  const digest = await window.crypto.subtle.digest("SHA-256", encoded);
  return bufferToHex(digest);
}

export function truncateHash(hash: string, prefix = 10, suffix = 8): string {
  if (!hash || hash.length <= prefix + suffix + 3) return hash;
  return `${hash.slice(0, prefix)}...${hash.slice(-suffix)}`;
}

export function formatUnixTimestamp(unixSeconds: number): {
  local: string;
  utc: string;
} {
  const date = new Date(unixSeconds * 1000);
  return {
    local: date.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
    utc: date.toISOString().replace("T", " ").replace(".000Z", " UTC"),
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
