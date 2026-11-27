import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { formatUnixTimestamp } from "./crypto";

export interface CertificateData {
  trustScore: number;
  verdict: string;
  contentType: string;
  timestamp: number;
  contentHash: string;
  txHash: string | null;
  verifiedBy: string | null;
  contractAddress: string | null;
  alreadyVerified: boolean;
  similarMatch?: boolean;
  matchedHash?: string | null;
  reasons?: string[];
}

function getScoreRgb(score: number): [number, number, number] {
  if (score >= 71) return [16, 185, 129]; // Emerald
  if (score >= 36) return [245, 158, 11]; // Amber
  return [239, 68, 68]; // Rose
}

export async function generateCertificatePdfBytes(
  data: CertificateData
): Promise<{ bytes: ArrayBuffer; filename: string; lookupUrl: string }> {
  const targetHash = data.matchedHash || data.contentHash;
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost:5173";
  const lookupUrl = `${origin}/?lookup=${encodeURIComponent(targetHash)}`;

  const qrDataUrl = await QRCode.toDataURL(lookupUrl, {
    width: 240,
    margin: 1,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const scoreColor = getScoreRgb(data.trustScore);
  const formattedTime = formatUnixTimestamp(data.timestamp);

  // ── Header Banner ──
  doc.setFillColor(15, 23, 42); // Slate-900
  doc.rect(0, 0, pageWidth, 34, "F");
  doc.setFillColor(16, 185, 129); // Emerald accent bar
  doc.rect(0, 34, pageWidth, 1.5, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Digital Truth Layer — Certificate of Verification", margin, 16);

  doc.setTextColor(148, 163, 184);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(
    "AI Forensic Authenticity Assessment & Immutable Blockchain Provenance",
    margin,
    24
  );

  // ── Summary Score & Metadata Box ──
  let y = 44;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 34, 3, 3, "FD");

  // Score pill on the left
  doc.setFillColor(...scoreColor);
  doc.roundedRect(margin + 5, y + 5, 38, 24, 2.5, 2.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(`${Math.round(data.trustScore)}%`, margin + 24, y + 17, {
    align: "center",
  });
  doc.setFontSize(7.5);
  doc.text("TRUST SCORE", margin + 24, y + 24, { align: "center" });

  // Verdict & Metadata on the right
  const metaX = margin + 50;
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(`Verdict: ${data.verdict}`, metaX, y + 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  const statusLabel = data.similarMatch
    ? "Visually Similar Content Matched On-Chain (Perceptual Hash)"
    : data.alreadyVerified
    ? "Retrieved from On-Chain Cache"
    : "Anchored on Blockchain";

  doc.text(
    `Content Type: ${data.contentType.toUpperCase()}    |    Status: ${statusLabel}`,
    metaX,
    y + 19
  );
  doc.text(
    `Verified At: ${formattedTime.local} (${formattedTime.utc})`,
    metaX,
    y + 26
  );

  // ── Cryptographic Hashes & Provenance ──
  y += 42;
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Cryptographic & On-Chain Proof", margin, y);
  y += 4;

  const proofRows: { label: string; value: string }[] = [
    {
      label: data.similarMatch
        ? "Submitted SHA-256 Content Hash"
        : "SHA-256 Content Hash",
      value: data.contentHash,
    },
  ];

  if (data.similarMatch && data.matchedHash) {
    proofRows.push({
      label: "Matched On-Chain SHA-256 Hash",
      value: data.matchedHash,
    });
  }

  proofRows.push({
    label: "Blockchain Transaction Hash",
    value:
      data.txHash ||
      "Unavailable from RPC log scan (record verified in smart contract state)",
  });

  if (data.verifiedBy) {
    proofRows.push({ label: "Verified By (Signer)", value: data.verifiedBy });
  }
  if (data.contractAddress) {
    proofRows.push({
      label: "TruthLayer Smart Contract",
      value: data.contractAddress,
    });
  }

  const rowHeightEstimate = proofRows.length * 12 + 6;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, rowHeightEstimate, 2.5, 2.5, "FD");

  let rowY = y + 6;
  for (const row of proofRows) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(row.label.toUpperCase(), margin + 4, rowY);

    doc.setFont("courier", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(row.value, contentWidth - 8);
    doc.text(wrapped[0] || "", margin + 4, rowY + 4.3);
    rowY += 12;
  }

  y += rowHeightEstimate + 8;

  // ── AI Forensic Reasons ──
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text("AI Forensic Reasons & Findings", margin, y);
  y += 5.5;

  const reasonsList =
    data.reasons && data.reasons.length > 0
      ? data.reasons.slice(0, 5)
      : [
          "Verification record confirmed against immutable TruthLayer smart contract state.",
          `Content hash ${targetHash} anchored with a calibrated trust score of ${Math.round(
            data.trustScore
          )}%.`,
        ];

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.2);
  doc.setTextColor(30, 41, 59);

  for (const reason of reasonsList) {
    if (y > 224) break;
    const lines = doc.splitTextToSize(`•  ${reason}`, contentWidth - 4);
    doc.text(lines, margin + 2, y);
    y += lines.length * 4.5 + 2.5;
  }

  // ── Scannable QR Verification Block (Bottom of Page) ──
  const qrBoxY = 236;
  const qrSize = 34;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, qrBoxY, contentWidth, 42, 3, 3, "FD");

  doc.addImage(qrDataUrl, "PNG", margin + 4, qrBoxY + 4, qrSize, qrSize);

  const qrTextX = margin + qrSize + 10;
  const qrTextMaxW = contentWidth - qrSize - 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text("Scan QR Code to Verify On-Chain", qrTextX, qrBoxY + 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    "Open this URL in Digital Truth Layer to verify the immutable smart contract record:",
    qrTextX,
    qrBoxY + 17
  );

  doc.setFont("courier", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  const urlLines = doc.splitTextToSize(lookupUrl, qrTextMaxW);
  doc.text(urlLines.slice(0, 3), qrTextX, qrBoxY + 23);

  // Footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generated by Digital Truth Layer  •  ${new Date().toISOString()}`,
    pageWidth / 2,
    290,
    { align: "center" }
  );

  const shortHex = targetHash.replace(/^0x/i, "").slice(0, 10);
  const filename = `digital-truth-certificate-${shortHex}.pdf`;

  return {
    bytes: doc.output("arraybuffer"),
    filename,
    lookupUrl,
  };
}

export async function downloadVerificationCertificate(
  data: CertificateData
): Promise<void> {
  const { bytes, filename } = await generateCertificatePdfBytes(data);
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
