"""FastAPI application for Digital Truth Layer verification & blockchain anchoring."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from services.audio_verifier import verify_audio
from services.blockchain_service import (
    AlreadyVerifiedError,
    BlockchainConnectionError,
    BlockchainError,
    InvalidHashError,
    anchor_on_chain,
    check_on_chain,
    compute_sha256,
    get_blockchain_health,
    get_verification_history,
)
from services.gemini_client import GeminiConfigurationError, GeminiServiceError
from services.image_verifier import compute_image_phash, verify_image
from services.perceptual_index import find_similar_matches, save_phash
from services.scoring import score_to_verdict
from services.text_verifier import verify_text
from services.video_verifier import (
    compute_video_phash,
    extract_keyframes_and_metadata,
    verify_video,
)

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")

MAX_IMAGE_BYTES = int(os.getenv("MAX_IMAGE_SIZE_MB", "15")) * 1024 * 1024
MAX_VIDEO_BYTES = int(os.getenv("MAX_VIDEO_SIZE_MB", "100")) * 1024 * 1024
MAX_AUDIO_BYTES = int(os.getenv("MAX_AUDIO_SIZE_MB", "25")) * 1024 * 1024
MAX_TEXT_LENGTH = int(os.getenv("MAX_TEXT_LENGTH", "50000"))

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tiff", ".tif"}
ALLOWED_VIDEO_EXTS = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"}
ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".m4a"}

cors_raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
cors_origins = [origin.strip() for origin in cors_raw.split(",") if origin.strip()]

app = FastAPI(
    title="Digital Truth Layer API",
    description="AI authenticity verification & Ethereum/Hardhat provenance anchoring",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_origin_regex=r"^chrome-extension://[a-zA-Z0-9_-]+$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TextVerifyRequest(BaseModel):
    text: str = Field(..., description="Text content to verify for authenticity and credibility.")


class SourceCitation(BaseModel):
    title: str
    url: str


class VerificationResponse(BaseModel):
    content_hash: str
    content_type: str
    trust_score: int
    verdict: str
    reasons: list[str]
    sources: list[SourceCitation] = Field(default_factory=list)
    already_verified: bool
    similar_match: bool = False
    matched_hash: str | None = None
    hamming_distance: int | None = None
    phash: str | None = None
    tx_hash: str | None = None
    timestamp: int
    verified_by: str | None = None
    contract_address: str | None = None
    ela_image: str | None = None
    exif_summary: dict[str, Any] | None = None
    frames_analyzed: int | None = None
    transcript: str | None = None
    metadata: dict[str, Any] | None = None


class LookupResponse(BaseModel):
    found: bool
    content_hash: str
    content_type: str | None = None
    trust_score: int | None = None
    verdict: str | None = None
    timestamp: int | None = None
    verified_by: str | None = None
    tx_hash: str | None = None
    contract_address: str | None = None


class HistoryStats(BaseModel):
    total_verified: int
    authentic_count: int
    suspicious_count: int
    fake_count: int
    average_trust_score: float


class HistoryRecord(BaseModel):
    content_hash: str
    trust_score: int
    content_type: str
    timestamp: int
    tx_hash: str | None = None


class HistoryResponse(BaseModel):
    stats: HistoryStats
    records: list[HistoryRecord]
    contract_address: str | None = None
    chain_id: int | None = None


def _build_cached_response(
    on_chain: dict[str, Any],
    requested_type: str,
    *,
    uploaded_hash: str | None = None,
    similar_match: bool = False,
    hamming_distance: int | None = None,
    query_phash: str | None = None,
) -> VerificationResponse:
    """Format an already-verified on-chain record without re-running AI models."""
    score = int(on_chain["trust_score"])
    matched_on_chain_hash = on_chain["content_hash"]

    if similar_match:
        reasons = [
            f"Perceptual hash (pHash) matched visually similar content already verified on-chain (matched hash {matched_on_chain_hash}, Hamming distance {hamming_distance} <= 5).",
            f"Original record was anchored at Unix timestamp {on_chain['timestamp']} by {on_chain['verified_by']}.",
            "Skipped redundant AI execution and returned verified provenance directly from the blockchain.",
        ]
    else:
        reasons = [
            f"Hash-first lookup matched an immutable on-chain record (stored at Unix timestamp {on_chain['timestamp']} by {on_chain['verified_by']}).",
            "Skipped redundant AI execution and returned verified provenance directly from the blockchain.",
        ]

    return VerificationResponse(
        content_hash=uploaded_hash or matched_on_chain_hash,
        content_type=on_chain.get("content_type") or requested_type,
        trust_score=score,
        verdict=score_to_verdict(score),
        reasons=reasons,
        already_verified=True,
        similar_match=similar_match,
        matched_hash=matched_on_chain_hash if similar_match else None,
        hamming_distance=hamming_distance if similar_match else None,
        phash=query_phash,
        tx_hash=on_chain.get("tx_hash"),
        timestamp=int(on_chain["timestamp"]),
        verified_by=on_chain.get("verified_by"),
        contract_address=on_chain.get("contract_address"),
    )


def _lookup_similar_on_chain(
    query_phash: str, content_type: str
) -> tuple[dict[str, Any], int] | None:
    """Find closest pHash candidate in SQLite and verify its linked SHA-256 exists on-chain."""
    candidates = find_similar_matches(query_phash, content_type=content_type)
    for candidate in candidates:
        linked_hash = candidate["sha256_hash"]
        on_chain = _check_chain_or_http_error(linked_hash)
        if on_chain.get("found"):
            return on_chain, int(candidate["distance"])
    return None


def _anchor_or_fetch_existing(
    content_hash: str,
    trust_score: int,
    content_type: str,
) -> tuple[dict[str, Any], bool]:
    """Anchor verification on-chain, recovering cleanly if another request won a race."""
    try:
        tx_info = anchor_on_chain(content_hash, trust_score, content_type)
        return tx_info, False
    except AlreadyVerifiedError:
        existing = check_on_chain(content_hash)
        if existing.get("found"):
            return existing, True
        raise


def _check_chain_or_http_error(content_hash: str) -> dict[str, Any]:
    try:
        return check_on_chain(content_hash)
    except InvalidHashError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except BlockchainConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BlockchainError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


async def _read_upload_with_limit(
    file: UploadFile,
    max_bytes: int,
    allowed_exts: set[str],
    label: str,
) -> bytes:
    ext = Path(file.filename or "").suffix.lower()
    if ext and ext not in allowed_exts:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported {label} format '{ext}'. Allowed extensions: {', '.join(sorted(allowed_exts))}.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail=f"Uploaded {label} file is empty.")
    if len(data) > max_bytes:
        limit_mb = max_bytes // (1024 * 1024)
        raise HTTPException(
            status_code=413,
            detail=f"{label.capitalize()} exceeds maximum allowed size of {limit_mb} MB.",
        )
    return data


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    """Check API readiness and local/testnet blockchain connection."""
    bc = get_blockchain_health()
    is_connected = bool(bc.get("connected"))
    return {
        "backend": "ok",
        "status": "ok",
        "blockchain": "connected" if is_connected else "disconnected",
        "contract_address": bc.get("contract_address"),
        "contract_deployed": bool(bc.get("contract_deployed")),
        "chain_id": bc.get("chain_id"),
        "block_number": bc.get("block_number"),
        "rpc_url": bc.get("rpc_url"),
        "error": bc.get("error"),
    }


@app.post("/api/verify/text", response_model=VerificationResponse)
def verify_text_endpoint(payload: TextVerifyRequest) -> VerificationResponse:
    """Hash-first check + AI credibility analysis + blockchain anchoring for text."""
    text = payload.text
    if not text or not text.strip():
        raise HTTPException(status_code=400, detail="Text content cannot be empty.")
    if len(text) > MAX_TEXT_LENGTH:
        raise HTTPException(
            status_code=413,
            detail=f"Text exceeds maximum length of {MAX_TEXT_LENGTH:,} characters.",
        )

    content_hash = compute_sha256(text.encode("utf-8"))
    on_chain = _check_chain_or_http_error(content_hash)
    if on_chain["found"]:
        return _build_cached_response(on_chain, "text")

    try:
        ai_result = verify_text(text)
    except GeminiConfigurationError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except GeminiServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    try:
        tx_info, raced_cached = _anchor_or_fetch_existing(
            content_hash, ai_result["trust_score"], "text"
        )
    except BlockchainConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BlockchainError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if raced_cached:
        return _build_cached_response(tx_info, "text")

    return VerificationResponse(
        content_hash=content_hash,
        content_type="text",
        trust_score=ai_result["trust_score"],
        verdict=ai_result["verdict"],
        reasons=ai_result["reasons"],
        sources=ai_result.get("sources", []),
        already_verified=False,
        tx_hash=tx_info["tx_hash"],
        timestamp=tx_info["timestamp"],
        verified_by=tx_info["verified_by"],
        contract_address=tx_info["contract_address"],
        metadata={
            "word_count": ai_result["word_count"],
            "sentence_count": ai_result["sentence_count"],
            "model": ai_result.get("model"),
        },
    )


@app.post("/api/verify/image", response_model=VerificationResponse)
async def verify_image_endpoint(file: UploadFile = File(...)) -> VerificationResponse:
    """Hash-first check + pHash similarity check + EXIF/ELA/Gemini forensics + anchoring."""
    data = await _read_upload_with_limit(file, MAX_IMAGE_BYTES, ALLOWED_IMAGE_EXTS, "image")
    content_hash = compute_sha256(data)

    on_chain = _check_chain_or_http_error(content_hash)
    if on_chain["found"]:
        return _build_cached_response(on_chain, "image")

    try:
        query_phash = compute_image_phash(data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    similar_hit = _lookup_similar_on_chain(query_phash, "image")
    if similar_hit is not None:
        matched_chain, distance = similar_hit
        return _build_cached_response(
            matched_chain,
            "image",
            uploaded_hash=content_hash,
            similar_match=True,
            hamming_distance=distance,
            query_phash=query_phash,
        )

    try:
        ai_result = verify_image(data, filename=file.filename, phash=query_phash)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiConfigurationError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except GeminiServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    try:
        tx_info, raced_cached = _anchor_or_fetch_existing(
            content_hash, ai_result["trust_score"], "image"
        )
    except BlockchainConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BlockchainError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    save_phash(ai_result["phash"], content_hash, "image")

    if raced_cached:
        return _build_cached_response(tx_info, "image", query_phash=ai_result["phash"])

    return VerificationResponse(
        content_hash=content_hash,
        content_type="image",
        trust_score=ai_result["trust_score"],
        verdict=ai_result["verdict"],
        reasons=ai_result["reasons"],
        sources=ai_result.get("sources", []),
        already_verified=False,
        similar_match=False,
        phash=ai_result["phash"],
        tx_hash=tx_info["tx_hash"],
        timestamp=tx_info["timestamp"],
        verified_by=tx_info["verified_by"],
        contract_address=tx_info["contract_address"],
        ela_image=ai_result["ela_image"],
        exif_summary=ai_result["exif_summary"],
        metadata=ai_result["metrics"],
    )


@app.post("/api/verify/video", response_model=VerificationResponse)
async def verify_video_endpoint(file: UploadFile = File(...)) -> VerificationResponse:
    """Hash-first check + pHash similarity check + OpenCV/Gemini forensics + anchoring."""
    data = await _read_upload_with_limit(file, MAX_VIDEO_BYTES, ALLOWED_VIDEO_EXTS, "video")
    content_hash = compute_sha256(data)

    on_chain = _check_chain_or_http_error(content_hash)
    if on_chain["found"]:
        return _build_cached_response(on_chain, "video")

    try:
        frames_rgb, video_meta = extract_keyframes_and_metadata(data, filename=file.filename)
        query_phash = compute_video_phash(frames_rgb=frames_rgb)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    similar_hit = _lookup_similar_on_chain(query_phash, "video")
    if similar_hit is not None:
        matched_chain, distance = similar_hit
        return _build_cached_response(
            matched_chain,
            "video",
            uploaded_hash=content_hash,
            similar_match=True,
            hamming_distance=distance,
            query_phash=query_phash,
        )

    try:
        ai_result = verify_video(
            data,
            filename=file.filename,
            precomputed_frames=frames_rgb,
            precomputed_meta=video_meta,
            phash=query_phash,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiConfigurationError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except GeminiServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    try:
        tx_info, raced_cached = _anchor_or_fetch_existing(
            content_hash, ai_result["trust_score"], "video"
        )
    except BlockchainConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BlockchainError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    save_phash(ai_result["phash"], content_hash, "video")

    if raced_cached:
        return _build_cached_response(tx_info, "video", query_phash=ai_result["phash"])

    return VerificationResponse(
        content_hash=content_hash,
        content_type="video",
        trust_score=ai_result["trust_score"],
        verdict=ai_result["verdict"],
        reasons=ai_result["reasons"],
        sources=ai_result.get("sources", []),
        already_verified=False,
        similar_match=False,
        phash=ai_result["phash"],
        tx_hash=tx_info["tx_hash"],
        timestamp=tx_info["timestamp"],
        verified_by=tx_info["verified_by"],
        contract_address=tx_info["contract_address"],
        frames_analyzed=ai_result["frames_analyzed"],
        metadata={
            **ai_result["video_metadata"],
            "frame_scores": ai_result["frame_scores"],
        },
    )


@app.post("/api/verify/audio", response_model=VerificationResponse)
async def verify_audio_endpoint(file: UploadFile = File(...)) -> VerificationResponse:
    """Hash-first check + Gemini transcription/voice-clone forensics + blockchain anchoring."""
    data = await _read_upload_with_limit(file, MAX_AUDIO_BYTES, ALLOWED_AUDIO_EXTS, "audio")
    content_hash = compute_sha256(data)

    on_chain = _check_chain_or_http_error(content_hash)
    if on_chain["found"]:
        return _build_cached_response(on_chain, "audio")

    try:
        ai_result = verify_audio(data, filename=file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiConfigurationError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except GeminiServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    try:
        tx_info, raced_cached = _anchor_or_fetch_existing(
            content_hash, ai_result["trust_score"], "audio"
        )
    except BlockchainConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BlockchainError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if raced_cached:
        return _build_cached_response(tx_info, "audio")

    return VerificationResponse(
        content_hash=content_hash,
        content_type="audio",
        trust_score=ai_result["trust_score"],
        verdict=ai_result["verdict"],
        reasons=ai_result["reasons"],
        sources=ai_result.get("sources", []),
        already_verified=False,
        tx_hash=tx_info["tx_hash"],
        timestamp=tx_info["timestamp"],
        verified_by=tx_info["verified_by"],
        contract_address=tx_info["contract_address"],
        transcript=ai_result["transcript"],
        metadata={
            "mime_type": ai_result["mime_type"],
            "size_bytes": ai_result["size_bytes"],
            "model": ai_result["model"],
        },
    )


@app.get("/api/lookup/{content_hash}", response_model=LookupResponse)
def lookup_verification_endpoint(content_hash: str) -> LookupResponse:
    """Direct on-chain provenance lookup by SHA-256 content hash."""
    on_chain = _check_chain_or_http_error(content_hash)
    if not on_chain["found"]:
        return LookupResponse(
            found=False,
            content_hash=on_chain["content_hash"],
            contract_address=on_chain.get("contract_address"),
        )

    score = int(on_chain["trust_score"])
    return LookupResponse(
        found=True,
        content_hash=on_chain["content_hash"],
        content_type=on_chain["content_type"],
        trust_score=score,
        verdict=score_to_verdict(score),
        timestamp=int(on_chain["timestamp"]),
        verified_by=on_chain["verified_by"],
        tx_hash=on_chain.get("tx_hash"),
        contract_address=on_chain.get("contract_address"),
    )


@app.get("/api/history", response_model=HistoryResponse)
def history_endpoint(limit: int = 200) -> HistoryResponse:
    """Query past ContentVerified smart contract events sorted newest-first with KPI stats."""
    safe_limit = max(1, min(limit, 500))
    try:
        data = get_verification_history(limit=safe_limit)
    except BlockchainConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BlockchainError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    return HistoryResponse(
        stats=HistoryStats(**data["stats"]),
        records=[HistoryRecord(**rec) for rec in data["records"]],
        contract_address=data.get("contract_address"),
        chain_id=data.get("chain_id"),
    )
