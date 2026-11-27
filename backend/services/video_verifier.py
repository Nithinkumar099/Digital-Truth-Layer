"""Video deepfake & manipulation verifier: OpenCV keyframe sampling + Gemini multimodal analysis."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from google.genai import types
from PIL import Image

from services.gemini_client import run_structured_verification
from services.image_verifier import analyze_frame_forensics
from services.perceptual_index import compute_phash
from services.scoring import (
    clamp_score,
    combine_ai_and_forensic_scores,
    score_to_verdict,
)

_FACE_CASCADE_PATH = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
_FACE_CASCADE = (
    cv2.CascadeClassifier(str(_FACE_CASCADE_PATH))
    if _FACE_CASCADE_PATH.exists()
    else None
)

TARGET_KEYFRAMES = 8
MAX_FRAME_WIDTH = 720

_VIDEO_VERIFIER_PROMPT = """Analyze these evenly spaced keyframes extracted chronologically from an uploaded video.

Evaluate BOTH dimensions rigorously:
1. DEEPFAKE & VISUAL MANIPULATION ARTIFACTS:
   - Look for facial boundary blending halos, unnatural eye blinking/gaze, mouth/jaw synchronization glitches, warping around hair/ears, inconsistent shadows/lighting across frames, or AI video generator artifacts (morphing textures, flickering details, impossible physics).
2. ON-SCREEN TEXT & CONTEXTUAL FACT-CHECKING:
   - Read any on-screen captions, breaking news tickers, chyrons, watermarks, or overlaid claims across the frames.
   - Fact-check visible claims and check for out-of-context or fabricated news framing.

Scoring rule:
- Any clear deepfake artifacts, AI-generated video artifacts, or demonstrably false/misleading on-screen claims MUST score 0-35 ("Likely Fake").
- Unverifiable claims, heavy compression obscuring details, or suspicious editing MUST score 36-70 ("Suspicious").
- Natural, coherent real-world footage with no manipulation or false claims scores 71-100 ("Likely Authentic")."""


def _resize_max_width(rgb_frame: np.ndarray, max_width: int = MAX_FRAME_WIDTH) -> np.ndarray:
    """Resize RGB frame proportionally so width <= max_width."""
    h, w = rgb_frame.shape[:2]
    if w <= max_width:
        return rgb_frame
    scale = max_width / float(w)
    new_h = max(1, int(round(h * scale)))
    return cv2.resize(rgb_frame, (max_width, new_h), interpolation=cv2.INTER_AREA)


def _encode_frame_jpeg_part(rgb_frame: np.ndarray) -> types.Part:
    bgr = cv2.cvtColor(rgb_frame, cv2.COLOR_RGB2BGR)
    ok, buf = cv2.imencode(".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    if not ok:
        raise RuntimeError("Failed to encode video keyframe to JPEG.")
    return types.Part.from_bytes(data=buf.tobytes(), mime_type="image/jpeg")


def _score_single_frame_forensics(rgb_frame: np.ndarray) -> dict[str, Any]:
    """Compute local ELA/noise & Haar face-to-background metrics for a single frame."""
    forensics = analyze_frame_forensics(rgb_frame)
    ela = forensics["ela"]
    frame_score = 78.0
    flags: list[str] = []

    if ela["splice_ratio"] >= 4.0 or ela["block_cv"] >= 1.1:
        frame_score -= 24.0
        flags.append("high ELA spatial spike")
    elif ela["splice_ratio"] >= 2.5:
        frame_score -= 10.0
        flags.append("moderate ELA variance")

    if forensics["noise_cv"] >= 1.2:
        frame_score -= 16.0
        flags.append("noise inconsistency")
    elif forensics["global_noise_std"] < 1.0:
        frame_score -= 14.0
        flags.append("over-smoothed texture")

    face_detected = False
    face_mismatch_ratio = 1.0
    if _FACE_CASCADE is not None and not _FACE_CASCADE.empty():
        gray = cv2.cvtColor(rgb_frame, cv2.COLOR_RGB2GRAY)
        faces = _FACE_CASCADE.detectMultiScale(
            gray, scaleFactor=1.15, minNeighbors=5, minSize=(48, 48)
        )
        if len(faces) > 0:
            face_detected = True
            x, y, fw, fh = max(faces, key=lambda b: b[2] * b[3])
            face_gray = gray[y : y + fh, x : x + fw].astype(np.float32)
            face_lap = float(cv2.Laplacian(face_gray, cv2.CV_32F).var())

            mask = np.ones_like(gray, dtype=bool)
            mask[y : y + fh, x : x + fw] = False
            bg_vals = cv2.Laplacian(gray.astype(np.float32), cv2.CV_32F)[mask]
            bg_lap = float(np.var(bg_vals)) if bg_vals.size > 0 else face_lap

            ratio = max(face_lap, 1.0) / max(bg_lap, 1.0)
            face_mismatch_ratio = max(ratio, 1.0 / max(ratio, 1e-4))
            if face_mismatch_ratio >= 5.5:
                frame_score -= 22.0
                flags.append("face-to-background sharpness mismatch")

    return {
        "score": clamp_score(frame_score),
        "ela_mean": ela["mean_err"],
        "noise_std": forensics["global_noise_std"],
        "face_detected": face_detected,
        "face_mismatch_ratio": face_mismatch_ratio,
        "flags": flags,
    }


def _compute_temporal_delta(
    frames_rgb: list[np.ndarray], frame_results: list[dict[str, Any]]
) -> tuple[int, str | None]:
    """Detect unnatural frame-to-frame noise/compression jumps within continuous scenes."""
    if len(frames_rgb) < 3:
        return 0, None

    abrupt_anomalies = 0
    for idx in range(1, len(frames_rgb)):
        prev_hsv = cv2.cvtColor(frames_rgb[idx - 1], cv2.COLOR_RGB2HSV)
        curr_hsv = cv2.cvtColor(frames_rgb[idx], cv2.COLOR_RGB2HSV)
        hist_prev = cv2.calcHist([prev_hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
        hist_curr = cv2.calcHist([curr_hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
        cv2.normalize(hist_prev, hist_prev)
        cv2.normalize(hist_curr, hist_curr)
        hist_corr = float(cv2.compareHist(hist_prev, hist_curr, cv2.HISTCMP_CORREL))

        if hist_corr > 0.72:
            prev_r = frame_results[idx - 1]
            curr_r = frame_results[idx]
            noise_jump = abs(curr_r["noise_std"] - prev_r["noise_std"]) / max(prev_r["noise_std"], 0.8)
            ela_jump = abs(curr_r["ela_mean"] - prev_r["ela_mean"]) / max(prev_r["ela_mean"], 0.5)
            if noise_jump > 0.85 or ela_jump > 1.1:
                abrupt_anomalies += 1

    if abrupt_anomalies >= 2:
        return -20, (
            f"Detected {abrupt_anomalies} temporal noise/compression discontinuities within continuous scenes."
        )
    if abrupt_anomalies == 1:
        return -8, "Minor temporal noise discontinuity detected between adjacent keyframes."
    return 0, None


def extract_keyframes_and_metadata(
    video_bytes: bytes, filename: str | None = None
) -> tuple[list[np.ndarray], dict[str, Any]]:
    """Extract up to TARGET_KEYFRAMES evenly spaced frames (<= 720px wide) and metadata."""
    suffix = Path(filename or "upload.mp4").suffix or ".mp4"
    tmp_path: str | None = None

    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(video_bytes)
            tmp_path = tmp.name

        cap = cv2.VideoCapture(tmp_path)
        if not cap.isOpened():
            raise ValueError("Unable to decode video stream. Format may be unsupported or corrupted.")

        try:
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

            frames_rgb: list[np.ndarray] = []
            if total_frames > 0:
                sample_count = min(TARGET_KEYFRAMES, total_frames)
                indices = np.linspace(0, total_frames - 1, num=sample_count, dtype=int)
                for idx in sorted(set(int(i) for i in indices)):
                    cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
                    ok, frame_bgr = cap.read()
                    if ok and frame_bgr is not None:
                        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
                        frames_rgb.append(_resize_max_width(rgb, MAX_FRAME_WIDTH))
            else:
                step = 15
                idx = 0
                while len(frames_rgb) < TARGET_KEYFRAMES:
                    ok, frame_bgr = cap.read()
                    if not ok or frame_bgr is None:
                        break
                    if idx % step == 0:
                        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
                        frames_rgb.append(_resize_max_width(rgb, MAX_FRAME_WIDTH))
                    idx += 1
        finally:
            cap.release()
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    if not frames_rgb:
        raise ValueError("No readable video frames could be extracted from the uploaded file.")

    meta = {
        "width": width,
        "height": height,
        "fps": fps,
        "total_frames": total_frames,
    }
    return frames_rgb, meta


def compute_video_phash(
    video_bytes: bytes | None = None,
    filename: str | None = None,
    *,
    frames_rgb: list[np.ndarray] | None = None,
) -> str:
    """Compute perceptual hash (pHash) from the middle keyframe of a video."""
    if frames_rgb is None:
        if video_bytes is None:
            raise ValueError("Either video_bytes or frames_rgb must be provided.")
        frames_rgb, _ = extract_keyframes_and_metadata(video_bytes, filename)
    mid_frame = frames_rgb[len(frames_rgb) // 2]
    return compute_phash(Image.fromarray(mid_frame, mode="RGB"))


def verify_video(
    video_bytes: bytes,
    filename: str | None = None,
    *,
    precomputed_frames: list[np.ndarray] | None = None,
    precomputed_meta: dict[str, Any] | None = None,
    phash: str | None = None,
) -> dict[str, Any]:
    """Extract 6-8 keyframes via OpenCV and run multimodal Gemini + temporal deepfake checks."""
    if precomputed_frames is not None and precomputed_meta is not None:
        frames_rgb = precomputed_frames
        meta = precomputed_meta
    else:
        frames_rgb, meta = extract_keyframes_and_metadata(video_bytes, filename)

    width = int(meta["width"])
    height = int(meta["height"])
    fps = float(meta["fps"])
    total_frames = int(meta["total_frames"])
    computed_phash = phash or compute_video_phash(frames_rgb=frames_rgb)

    # 1. Local OpenCV per-frame + temporal metrics
    frame_results = [_score_single_frame_forensics(frame) for frame in frames_rgb]
    avg_frame_score = sum(r["score"] for r in frame_results) / len(frame_results)
    temporal_delta, temporal_flag = _compute_temporal_delta(frames_rgb, frame_results)
    forensic_score = clamp_score(avg_frame_score + temporal_delta)

    # 2. Single multimodal Gemini request with all extracted keyframes
    frame_parts = [_encode_frame_jpeg_part(frame) for frame in frames_rgb]
    header_prompt = (
        f"Inspect these {len(frames_rgb)} chronological keyframes sampled from a "
        f"{width}x{height} video"
        + (f" ({fps:.1f} FPS)" if fps > 0 else "")
        + ". Check for deepfake/AI generation artifacts across frames AND fact-check any visible "
        "news tickers, captions, or on-screen claims."
    )
    gemini_result, model_name, sources = run_structured_verification(
        [header_prompt, *frame_parts],
        prompt_context=_VIDEO_VERIFIER_PROMPT,
        use_google_search=True,
    )

    # 3. Combine scores conservatively
    final_score = combine_ai_and_forensic_scores(gemini_result.trust_score, forensic_score)
    final_verdict = score_to_verdict(final_score)

    reasons = list(gemini_result.reasons)
    if temporal_flag and len(reasons) < 5:
        reasons.append(temporal_flag)
    face_mismatches = sum(
        1 for r in frame_results if r["face_detected"] and r["face_mismatch_ratio"] >= 5.5
    )
    if face_mismatches > 0 and len(reasons) < 5:
        reasons.append(
            f"OpenCV detected face-to-background sharpness discrepancies in {face_mismatches}/{len(frames_rgb)} keyframes."
        )

    return {
        "trust_score": final_score,
        "verdict": final_verdict,
        "reasons": reasons[:5],
        "sources": sources,
        "frames_analyzed": len(frames_rgb),
        "video_metadata": {
            "resolution": f"{width}x{height}",
            "fps": round(fps, 2) if fps > 0 else None,
            "total_frames": total_frames if total_frames > 0 else None,
            "ai_score": gemini_result.trust_score,
            "forensic_score": forensic_score,
            "model": model_name,
            "phash": computed_phash,
        },
        "frame_scores": [r["score"] for r in frame_results],
        "phash": computed_phash,
    }
