"""Multimodal Gemini-powered credibility & factual text verifier."""

from __future__ import annotations

import re
from typing import Any

from services.gemini_client import run_structured_verification

_TEXT_VERIFIER_PROMPT = """Analyze the following submitted text as a strict forensic fact-checker.

Check ALL of the following using Google Search grounding:
1. Factual Accuracy: Verify names, dates, statistics, quotes, scientific/medical claims, and news events against reliable sources.
2. Misinformation & Hoax Detection: Identify fabricated news, fake celebrity deaths, pseudoscience, conspiracy theories, or debunked claims.
3. Source Credibility & Logic: Check for missing primary attributions, internal contradictions, sensationalism, or manipulative clickbait urgency.

Scoring rule:
- Blatantly false claims (fake celebrity deaths, false scientific facts, fabricated news/quotes) MUST score below 25 (verdict: "Likely Fake").
- Unverified rumors, anonymous claims, or misleading/sensationalized framing MUST score between 36 and 70 (verdict: "Suspicious").
- Verifiably true, accurate claims with no manipulation score between 71 and 100 (verdict: "Likely Authentic")."""


def verify_text(text: str) -> dict[str, Any]:
    """Fact-check and score submitted text via Gemini with Google Search grounding."""
    cleaned = text.strip()
    if not cleaned:
        raise ValueError("Text input cannot be empty.")

    words = cleaned.split()
    sentences = [s for s in re.split(r"(?<=[.!?])\s+|\n+", cleaned) if s.strip()]

    prompt = (
        f"Evaluate the factual accuracy and authenticity of this text:\n\n"
        f"\"\"\"\n{cleaned}\n\"\"\""
    )

    result, model_name, sources = run_structured_verification(
        prompt,
        prompt_context=_TEXT_VERIFIER_PROMPT,
        use_google_search=True,
    )

    return {
        "trust_score": result.trust_score,
        "verdict": result.verdict,
        "reasons": result.reasons,
        "sources": sources,
        "word_count": len(words),
        "sentence_count": max(1, len(sentences)),
        "model": model_name,
    }
