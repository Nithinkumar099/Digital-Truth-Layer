"""Multimodal Gemini audio & voice-clone verifier."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from google.genai import types

from services.gemini_client import run_structured_verification
from services.scoring import AudioVerificationResult

_EXT_TO_MIME = {
    ".mp3": "audio/mp3",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
}

_AUDIO_VERIFIER_PROMPT = """Analyze this uploaded audio recording thoroughly across all three dimensions below:

1. TRANSCRIPTION:
   - Transcribe all spoken dialogue, narration, or statements verbatim into the `transcript` field.
   - If the audio contains no intelligible speech (e.g., silence, tones, or music only), set `transcript` to "[No speech detected]".

2. FACT-CHECK SPOKEN CLAIMS:
   - Evaluate every factual assertion, quote, event, medical/scientific claim, or news report spoken in the audio.
   - If the speaker states demonstrably false claims, hoaxes, or fabricated news, assign a score in 0-35 ("Likely Fake").

3. SYNTHETIC SPEECH & VOICE-CLONING FORENSICS:
   - Inspect for signs of AI voice cloning, text-to-speech synthesis, or audio splicing:
     * Robotic/flat prosody, unnatural breath patterns or missing micro-pauses
     * Metallic vocoder shimmer, phase artifacts, or abrupt background noise-floor cuts between words/sentences
     * Disjointed sentence splicing or unnatural acoustic room transitions

Scoring rule:
- AI voice clones, audio splices, or spoken misinformation/hoaxes MUST score 0-35 ("Likely Fake").
- Unverified spoken rumors, missing context, or suspicious audio compression artifacts MUST score 36-70 ("Suspicious").
- Natural human speech containing accurate, verifiable statements with consistent room acoustics scores 71-100 ("Likely Authentic")."""


def _detect_audio_mime(audio_bytes: bytes, filename: str | None) -> str:
    ext = Path(filename or "").suffix.lower()
    if ext in _EXT_TO_MIME:
        return _EXT_TO_MIME[ext]

    # Magic-byte fallback
    if audio_bytes.startswith(b"RIFF") and audio_bytes[8:12] == b"WAVE":
        return "audio/wav"
    if audio_bytes.startswith(b"ID3") or audio_bytes[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "audio/mp3"
    if len(audio_bytes) > 8 and audio_bytes[4:8] == b"ftyp":
        return "audio/mp4"

    raise ValueError("Unsupported audio format. Allowed formats: .mp3, .wav, .m4a.")


def verify_audio(audio_bytes: bytes, filename: str | None = None) -> dict[str, Any]:
    """Transcribe audio, fact-check spoken claims, and detect AI voice cloning via Gemini."""
    if not audio_bytes:
        raise ValueError("Uploaded audio file is empty.")

    mime_type = _detect_audio_mime(audio_bytes, filename)
    audio_part = types.Part.from_bytes(data=audio_bytes, mime_type=mime_type)

    result, model_name, sources = run_structured_verification(
        [
            "Transcribe this audio recording verbatim, fact-check any spoken claims, and inspect "
            "closely for AI voice cloning, synthetic speech, or audio splicing.",
            audio_part,
        ],
        prompt_context=_AUDIO_VERIFIER_PROMPT,
        use_google_search=True,
        response_schema=AudioVerificationResult,
    )

    return {
        "trust_score": result.trust_score,
        "verdict": result.verdict,
        "reasons": result.reasons,
        "transcript": result.transcript.strip() or "[No speech detected]",
        "sources": sources,
        "mime_type": mime_type,
        "size_bytes": len(audio_bytes),
        "model": model_name,
    }
