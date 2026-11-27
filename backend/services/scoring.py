"""Shared scoring helpers, strict verdict calibration, and Pydantic schema."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class VerificationResult(BaseModel):
    """Structured JSON output schema enforced across all Gemini verifiers."""

    trust_score: int = Field(
        ...,
        ge=0,
        le=100,
        description=(
            "Calibrated credibility/authenticity score from 0 (definitely fake) "
            "to 100 (definitely authentic)."
        ),
    )
    verdict: Literal["Likely Authentic", "Suspicious", "Likely Fake"] = Field(
        ...,
        description=(
            "Verdict calibrated to trust_score: 0-35 'Likely Fake', "
            "36-70 'Suspicious', 71-100 'Likely Authentic'."
        ),
    )
    reasons: list[str] = Field(
        ...,
        min_length=3,
        max_length=5,
        description="3 to 5 specific, concrete forensic or factual findings.",
    )


class AudioVerificationResult(VerificationResult):
    """Structured JSON output schema for audio & voice-clone verification."""

    transcript: str = Field(
        ...,
        description=(
            "Verbatim transcription of spoken content in the audio, or "
            "'[No speech detected]' if silent or non-speech."
        ),
    )


def clamp_score(score: float | int) -> int:
    """Clamp a raw score to the integer range [0, 100]."""
    return max(0, min(100, int(round(score))))


def score_to_verdict(trust_score: int) -> Literal["Likely Authentic", "Suspicious", "Likely Fake"]:
    """Map a 0-100 trust score using strict forensic calibration thresholds."""
    if trust_score >= 71:
        return "Likely Authentic"
    if trust_score >= 36:
        return "Suspicious"
    return "Likely Fake"


def combine_ai_and_forensic_scores(ai_score: int, forensic_score: int) -> int:
    """Conservatively combine Gemini AI score with technical ELA/EXIF/OpenCV score.

    Clean metadata or low ELA error never inflates a low AI fact-check/deepfake score,
    while strong technical tampering evidence still pulls down a superficially normal AI score.
    """
    ai_clamped = clamp_score(ai_score)
    forensic_clamped = clamp_score(forensic_score)

    if ai_clamped <= 45 or forensic_clamped <= 45:
        return min(ai_clamped, forensic_clamped)

    blended = int(round(0.8 * ai_clamped + 0.2 * forensic_clamped))
    return clamp_score(min(ai_clamped, blended))
