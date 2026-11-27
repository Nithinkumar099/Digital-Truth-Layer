"""Image forensics verifier: EXIF metadata, Error Level Analysis (ELA), and Gemini multimodal inspection."""

from __future__ import annotations

import base64
from io import BytesIO
from typing import Any

import cv2
import numpy as np
from google.genai import types
from PIL import ExifTags, Image, UnidentifiedImageError

from services.gemini_client import run_structured_verification
from services.perceptual_index import compute_phash
from services.scoring import (
    clamp_score,
    combine_ai_and_forensic_scores,
    score_to_verdict,
)

_EDITING_SOFTWARE_TOKENS = (
    "photoshop", "gimp", "lightroom", "canva", "snapseed", "picsart",
    "pixelmator", "paint.net", "photopea", "affinity photo", "corel", "illustrator",
)

_AI_GENERATOR_TOKENS = (
    "stable diffusion", "midjourney", "dall-e", "dalle", "comfyui",
    "automatic1111", "novelai", "invokeai", "adobe firefly", "firefly",
    "flux", "ideogram", "leonardo.ai", "bing image creator", "imagen",
)

_CAMERA_TAGS = {
    "Make", "Model", "DateTimeOriginal", "ExposureTime",
    "FNumber", "ISOSpeedRatings", "FocalLength", "LensModel",
}

_FORMAT_TO_MIME = {
    "JPEG": "image/jpeg",
    "JPG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}

_IMAGE_VERIFIER_PROMPT = """Inspect this uploaded image thoroughly across BOTH dimensions below:

1. INFORMATION & TEXT INSIDE THE IMAGE (OCR + Fact-Check):
   - Read every visible headline, news chyron, caption, tweet, social media screenshot, WhatsApp forward, meme text, or overlaid claim.
   - Fact-check all claims using Google Search grounding.
   - CRITICAL: Even if the image file is NOT Photoshopped or visually edited, if the text/claim displayed inside the image is false, fabricated, or misleading, you MUST assign a low trust_score in the 0-35 range ("Likely Fake").

2. VISUAL AUTHENTICITY & MANIPULATION FORENSICS:
   - Check for AI-generation artifacts (warped/garbled fingers, asymmetrical eyes/teeth, nonsensical background text, plastic skin smoothing, impossible physics/reflections).
   - Check for Photoshop edits, pasted/spliced elements, mismatched lighting/shadows, forged UI screenshots, or inconsistent edge sharpness."""


def _safe_str(val: Any, max_len: int = 160) -> str:
    if isinstance(val, bytes):
        text = val.decode("utf-8", errors="ignore")
    else:
        text = str(val)
    text = text.replace("\x00", "").strip()
    return text[:max_len]


def _extract_metadata(img: Image.Image) -> tuple[dict[str, str], int, list[str]]:
    """Inspect EXIF and PNG/XMP text chunks for camera provenance, editors, or AI signatures."""
    summary: dict[str, str] = {}
    delta = 0
    reasons: list[str] = []

    raw_exif = img.getexif()
    for tag_id, value in raw_exif.items():
        tag_name = ExifTags.TAGS.get(tag_id, str(tag_id))
        summary[tag_name] = _safe_str(value)

    try:
        exif_ifd = raw_exif.get_ifd(0x8769)
        for tag_id, value in exif_ifd.items():
            tag_name = ExifTags.TAGS.get(tag_id, str(tag_id))
            summary[tag_name] = _safe_str(value)
    except Exception:
        pass

    info_blob_parts: list[str] = []
    for k, v in img.info.items():
        if k.lower() in {"icc_profile", "exif"}:
            continue
        str_val = _safe_str(v, max_len=400)
        if str_val:
            summary[f"meta_{k}"] = str_val
            info_blob_parts.append(f"{k}: {str_val}")

    combined_blob = (" ".join(summary.values()) + " " + " ".join(info_blob_parts)).lower()

    ai_matches = [tok for tok in _AI_GENERATOR_TOKENS if tok in combined_blob]
    if ai_matches:
        delta -= 50
        reasons.append(
            f"Metadata contains AI image generation signatures ({', '.join(ai_matches)})."
        )

    editor_matches = [tok for tok in _EDITING_SOFTWARE_TOKENS if tok in combined_blob]
    if editor_matches:
        delta -= 22
        reasons.append(
            f"Metadata indicates post-processing with editing software ({', '.join(editor_matches)})."
        )

    camera_hits = [tag for tag in _CAMERA_TAGS if tag in summary and summary[tag]]
    if len(camera_hits) >= 3:
        delta += 5
    elif not raw_exif and not ai_matches:
        delta -= 6
        reasons.append(
            "No camera EXIF metadata found (stripped, screenshot, or synthetic export)."
        )

    return summary, delta, reasons


def compute_ela_metrics(rgb_array: np.ndarray, quality: int = 90) -> dict[str, Any]:
    """Run Error Level Analysis (ELA) on an RGB uint8 numpy image array.

    Shared by both image_verifier and video_verifier.
    """
    pil_rgb = Image.fromarray(rgb_array, mode="RGB")
    buf = BytesIO()
    pil_rgb.save(buf, format="JPEG", quality=quality)
    buf.seek(0)
    recompressed = np.asarray(Image.open(buf).convert("RGB"), dtype=np.int16)

    orig_i16 = rgb_array.astype(np.int16)
    diff = np.abs(orig_i16 - recompressed).astype(np.float32)
    diff_gray = diff.mean(axis=2)

    mean_err = float(np.mean(diff_gray))
    std_err = float(np.std(diff_gray))
    p99_err = float(np.percentile(diff_gray, 99))

    h, w = diff_gray.shape
    grid_rows, grid_cols = (8, 8) if min(h, w) >= 64 else (4, 4)
    bh, bw = max(1, h // grid_rows), max(1, w // grid_cols)
    block_means: list[float] = []
    for r in range(grid_rows):
        for c in range(grid_cols):
            patch = diff_gray[r * bh : (r + 1) * bh, c * bw : (c + 1) * bw]
            if patch.size > 0:
                block_means.append(float(np.mean(patch)))

    block_arr = np.array(block_means, dtype=np.float32)
    median_block = float(np.median(block_arr))
    max_block = float(np.max(block_arr))
    splice_ratio = max_block / max(median_block, 0.35)
    block_cv = float(np.std(block_arr) / max(float(np.mean(block_arr)), 0.35))

    return {
        "diff_gray": diff_gray,
        "mean_err": mean_err,
        "std_err": std_err,
        "p99_err": p99_err,
        "splice_ratio": splice_ratio,
        "block_cv": block_cv,
    }


def analyze_frame_forensics(rgb_array: np.ndarray) -> dict[str, Any]:
    """Compute ELA + high-frequency noise & sharpness consistency metrics on an RGB frame."""
    ela = compute_ela_metrics(rgb_array)
    gray = cv2.cvtColor(rgb_array, cv2.COLOR_RGB2GRAY).astype(np.float32)

    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    noise_residual = gray - blurred
    global_noise_std = float(np.std(noise_residual))

    h, w = noise_residual.shape
    grid_rows, grid_cols = (6, 6) if min(h, w) >= 48 else (3, 3)
    bh, bw = max(1, h // grid_rows), max(1, w // grid_cols)
    noise_stds: list[float] = []
    for r in range(grid_rows):
        for c in range(grid_cols):
            patch = noise_residual[r * bh : (r + 1) * bh, c * bw : (c + 1) * bw]
            if patch.size > 0:
                noise_stds.append(float(np.std(patch)))

    noise_arr = np.array(noise_stds, dtype=np.float32)
    noise_cv = float(np.std(noise_arr) / max(float(np.mean(noise_arr)), 0.5))
    lap_var = float(cv2.Laplacian(gray, cv2.CV_32F).var())

    return {
        "ela": ela,
        "global_noise_std": global_noise_std,
        "noise_cv": noise_cv,
        "lap_var": lap_var,
    }


def _render_ela_heatmap_data_uri(diff_gray: np.ndarray, p99_err: float) -> str:
    """Enhance ELA map and encode as a dark-cyber Inferno PNG data URI."""
    scale = min(255.0 / max(p99_err, 2.0), 28.0)
    enhanced = np.clip(diff_gray * scale, 0, 255).astype(np.uint8)

    h, w = enhanced.shape
    max_dim = 768
    if max(h, w) > max_dim:
        ratio = max_dim / max(h, w)
        enhanced = cv2.resize(
            enhanced,
            (max(1, int(w * ratio)), max(1, int(h * ratio))),
            interpolation=cv2.INTER_AREA,
        )

    heatmap_bgr = cv2.applyColorMap(enhanced, cv2.COLORMAP_INFERNO)
    ok, png_bytes = cv2.imencode(".png", heatmap_bgr)
    if not ok:
        raise RuntimeError("Failed to encode ELA heatmap PNG.")
    b64 = base64.b64encode(png_bytes.tobytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _prepare_gemini_image_part(pil_img: Image.Image, image_bytes: bytes, orig_format: str) -> types.Part:
    """Return a Gemini Part using native bytes for supported MIME formats, or PNG fallback."""
    mime = _FORMAT_TO_MIME.get(orig_format.upper())
    if mime and len(image_bytes) <= 10 * 1024 * 1024:
        return types.Part.from_bytes(data=image_bytes, mime_type=mime)

    buf = BytesIO()
    pil_img.convert("RGB").save(buf, format="JPEG", quality=90)
    return types.Part.from_bytes(data=buf.getvalue(), mime_type="image/jpeg")


def compute_image_phash(image_bytes: bytes) -> str:
    """Decode image bytes and compute its perceptual hash (pHash)."""
    try:
        pil_img = Image.open(BytesIO(image_bytes))
        pil_img.load()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError(f"Unsupported or corrupted image file: {exc}") from exc

    width, height = pil_img.size
    if width < 16 or height < 16:
        raise ValueError("Image dimensions are too small for forensic analysis (minimum 16x16).")
    return compute_phash(pil_img)


def verify_image(
    image_bytes: bytes,
    filename: str | None = None,
    *,
    phash: str | None = None,
) -> dict[str, Any]:
    """Run EXIF + ELA forensics and Gemini multimodal OCR/visual fact-checking."""
    try:
        pil_img = Image.open(BytesIO(image_bytes))
        pil_img.load()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError(f"Unsupported or corrupted image file: {exc}") from exc

    orig_format = pil_img.format or "UNKNOWN"
    width, height = pil_img.size
    if width < 16 or height < 16:
        raise ValueError("Image dimensions are too small for forensic analysis (minimum 16x16).")

    computed_phash = phash or compute_phash(pil_img)

    # 1. Local EXIF & ELA technical forensics (kept for heatmap & tampering checks)
    forensic_score = 75
    forensic_flags: list[str] = []

    exif_summary, exif_delta, exif_reasons = _extract_metadata(pil_img)
    forensic_score += exif_delta
    forensic_flags.extend(exif_reasons)

    rgb_img = pil_img.convert("RGB")
    rgb_array = np.asarray(rgb_img, dtype=np.uint8)
    forensics = analyze_frame_forensics(rgb_array)
    ela = forensics["ela"]
    splice_ratio = ela["splice_ratio"]
    block_cv = ela["block_cv"]
    mean_err = ela["mean_err"]
    noise_cv = forensics["noise_cv"]
    global_noise_std = forensics["global_noise_std"]

    if splice_ratio >= 4.2 or block_cv >= 1.15:
        forensic_score -= 28
        forensic_flags.append(
            f"ELA anomaly detected (peak-to-median error ratio {splice_ratio:.2f}x, CV {block_cv:.2f}), suggesting localized splicing."
        )
    elif splice_ratio >= 2.6 or block_cv >= 0.78:
        forensic_score -= 14
        forensic_flags.append(
            f"Moderate ELA variance across regions (ratio {splice_ratio:.2f}x), indicating possible retouching or re-encoding."
        )

    if noise_cv >= 1.25:
        forensic_score -= 18
        forensic_flags.append(
            f"High spatial noise-floor inconsistency (CV {noise_cv:.2f}), indicative of compositing."
        )
    elif global_noise_std < 1.15:
        forensic_score -= 15
        forensic_flags.append(
            f"Unusually smooth noise profile (std {global_noise_std:.2f}), common in AI-generated or airbrushed visuals."
        )

    forensic_score = clamp_score(forensic_score)
    ela_data_uri = _render_ela_heatmap_data_uri(ela["diff_gray"], ela["p99_err"])

    # 2. Gemini Multimodal Inspection (OCR fact-check + visual AI/manipulation check)
    image_part = _prepare_gemini_image_part(pil_img, image_bytes, orig_format)
    metadata_note = (
        f"Image technical telemetry (use only as negative tampering clues, never to excuse false text): "
        f"format={orig_format}, dimensions={width}x{height}, "
        f"ELA_splice_ratio={splice_ratio:.2f}, Software={exif_summary.get('Software', 'None')}."
    )
    gemini_result, model_name, sources = run_structured_verification(
        [
            "Perform a strict forensic visual inspection AND read/fact-check all text visible inside this image.\n"
            + metadata_note,
            image_part,
        ],
        prompt_context=_IMAGE_VERIFIER_PROMPT,
        use_google_search=True,
    )

    # 3. Combine scores conservatively: clean EXIF/ELA never overrides low Gemini score
    final_score = combine_ai_and_forensic_scores(gemini_result.trust_score, forensic_score)
    final_verdict = score_to_verdict(final_score)

    combined_reasons = list(gemini_result.reasons)
    for flag in forensic_flags:
        if len(combined_reasons) < 5 and flag not in combined_reasons:
            combined_reasons.append(flag)

    return {
        "trust_score": final_score,
        "verdict": final_verdict,
        "reasons": combined_reasons[:5],
        "sources": sources,
        "ela_image": ela_data_uri,
        "exif_summary": {
            "format": orig_format,
            "dimensions": f"{width}x{height}",
            **{k: v for k, v in list(exif_summary.items())[:12]},
        },
        "metrics": {
            "ela_mean": round(mean_err, 3),
            "ela_splice_ratio": round(splice_ratio, 3),
            "noise_std": round(global_noise_std, 3),
            "noise_cv": round(noise_cv, 3),
            "ai_score": gemini_result.trust_score,
            "forensic_score": forensic_score,
            "model": model_name,
            "phash": computed_phash,
        },
        "phash": computed_phash,
    }
