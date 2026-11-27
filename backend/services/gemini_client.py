"""Shared Google GenAI SDK client and structured verification runner."""

from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any

from dotenv import dotenv_values, load_dotenv
from google import genai
from google.genai import errors, types

from services.scoring import VerificationResult, clamp_score, score_to_verdict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"

# Short cooldown (seconds) after a 429 on Search Grounding so upgraded keys auto-recover
_SEARCH_COOLDOWN_SECONDS = 60.0
_SEARCH_GROUNDING_COOLDOWNS: dict[str, float] = {}

STRICT_SYSTEM_INSTRUCTION = """You are a strict, skeptical forensic fact-checker and digital media investigator for Digital Truth Layer.
Your job is to protect users from misinformation, fabricated news, misleading social media screenshots, AI-generated visuals, and deepfakes.

Apply these STRICT scoring tiers without exception:
- 0 to 35 ("Likely Fake"): Demonstrably false factual claims, hoax/conspiracy content, fabricated quotes, fake celebrity deaths, pseudoscientific claims, edited/spliced screenshots, AI-generated/deepfake visuals, or false/misleading text overlaid on an otherwise unedited image or video.
- 36 to 70 ("Suspicious"): Unverifiable claims, missing credible primary sources, sensationalized or manipulative framing, heavy re-compression/editing, or out-of-context media.
- 71 to 100 ("Likely Authentic"): Factually accurate, verifiable claims with clear credibility and no signs of textual, semantic, or visual manipulation.

Guidelines:
- Never give the benefit of the doubt to sensational, unsourced, or extraordinary claims.
- When evaluating images or videos, always read and fact-check any text/headlines/captions/tickers visible in the frame IN ADDITION to inspecting visual authenticity.
- Provide 3 to 5 concise, specific, concrete findings in `reasons` citing exact claims, entities, artifacts, or inconsistencies observed.
- Ensure `verdict` matches `trust_score` exactly according to the tiers above."""


class GeminiConfigurationError(Exception):
    """Raised when GEMINI_API_KEY is missing, placeholder, or rejected."""


class GeminiServiceError(Exception):
    """Raised when the Gemini API fails to return a valid structured response."""


def _resolve_env_setting(name: str, default: str = "") -> str:
    """Resolve config from process env first, falling back to backend/.env & root .env."""
    load_dotenv(BACKEND_DIR / ".env", override=False)
    load_dotenv(PROJECT_ROOT / ".env", override=False)

    val = os.getenv(name, "").strip()
    if val:
        return val

    for env_path in (BACKEND_DIR / ".env", PROJECT_ROOT / ".env"):
        if env_path.exists():
            file_vals = dotenv_values(env_path)
            candidate = str(file_vals.get(name) or "").strip()
            if candidate:
                return candidate

    return default


def get_gemini_config() -> tuple[str, str]:
    """Return (api_key, model_name), raising GeminiConfigurationError if key is absent."""
    api_key = _resolve_env_setting("GEMINI_API_KEY")
    if not api_key or api_key.lower() in {"your_api_key_here", "changeme", "none"}:
        raise GeminiConfigurationError(
            "GEMINI_API_KEY is not configured. Set a valid Google Gemini API key in backend/.env "
            "(GEMINI_API_KEY=...) and retry."
        )
    model_name = _resolve_env_setting("GEMINI_MODEL", DEFAULT_GEMINI_MODEL) or DEFAULT_GEMINI_MODEL
    return api_key, model_name


def _is_api_key_error(exc: errors.APIError) -> bool:
    code = getattr(exc, "code", None)
    msg = str(exc).lower()
    if code in (401, 403):
        return True
    key_tokens = (
        "api key not valid",
        "api_key_invalid",
        "invalid api key",
        "permission_denied",
        "unauthenticated",
        "api key expired",
    )
    return any(tok in msg for tok in key_tokens)


def _is_quota_or_tool_error(exc: errors.APIError) -> bool:
    code = getattr(exc, "code", None)
    msg = str(exc).lower()
    if code == 429 or "resource_exhausted" in msg:
        return True
    return (
        "application/json" in msg
        or "response_mime_type" in msg
        or "controlled generation" in msg
    ) and ("tool" in msg or "search" in msg or "grounding" in msg)


def _extract_grounding_sources(response: Any) -> list[dict[str, str]]:
    """Extract deduplicated {title, url} citations from Gemini grounding metadata."""
    candidates = getattr(response, "candidates", None) or []
    if not candidates:
        return []

    sources: list[dict[str, str]] = []
    seen_urls: set[str] = set()

    for candidate in candidates:
        grounding_metadata = getattr(candidate, "grounding_metadata", None)
        if not grounding_metadata:
            continue
        chunks = getattr(grounding_metadata, "grounding_chunks", None) or []
        for chunk in chunks:
            web = getattr(chunk, "web", None)
            if not web:
                continue
            url = str(getattr(web, "uri", None) or "").strip()
            if not url or url in seen_urls:
                continue
            title = str(
                getattr(web, "title", None)
                or getattr(web, "domain", None)
                or url
            ).strip()
            seen_urls.add(url)
            sources.append({"title": title, "url": url})

    return sources


def _parse_response(
    response: Any, schema_cls: type[VerificationResult] = VerificationResult
) -> VerificationResult:
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, schema_cls):
        result = parsed
    elif parsed is not None:
        result = schema_cls.model_validate(parsed)
    else:
        raw_text = (getattr(response, "text", None) or "").strip()
        if not raw_text:
            raise GeminiServiceError("Gemini returned an empty response payload.")
        result = schema_cls.model_validate_json(raw_text)

    clamped = clamp_score(result.trust_score)
    cleaned_reasons = [r.strip() for r in result.reasons if r and r.strip()]
    if not cleaned_reasons:
        raise GeminiServiceError("Gemini returned no verification reasons.")

    return result.model_copy(
        update={
            "trust_score": clamped,
            "verdict": score_to_verdict(clamped),
            "reasons": cleaned_reasons[:5],
        }
    )


def run_structured_verification(
    contents: Any,
    *,
    prompt_context: str | None = None,
    use_google_search: bool = False,
    response_schema: type[VerificationResult] = VerificationResult,
) -> tuple[Any, str, list[dict[str, str]]]:
    """Execute Gemini verification and return (validated_result, model_name, sources)."""
    api_key, model_name = get_gemini_config()
    client = genai.Client(api_key=api_key)

    system_instr = STRICT_SYSTEM_INSTRUCTION
    if prompt_context:
        system_instr = f"{STRICT_SYSTEM_INSTRUCTION}\n\n{prompt_context}"

    cooldown_until = _SEARCH_GROUNDING_COOLDOWNS.get(api_key, 0.0)
    enable_search = use_google_search and (time.monotonic() >= cooldown_until)
    tools: list[Any] | None = [{"google_search": {}}] if enable_search else None
    config = types.GenerateContentConfig(
        system_instruction=system_instr,
        temperature=0.1,
        tools=tools,
        response_mime_type="application/json",
        response_schema=response_schema,
    )

    try:
        response = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=config,
        )
        return (
            _parse_response(response, response_schema),
            model_name,
            _extract_grounding_sources(response),
        )
    except errors.APIError as exc:
        if _is_api_key_error(exc):
            raise GeminiConfigurationError(
                f"GEMINI_API_KEY was rejected by the Gemini API ({exc}). "
                "Verify your key in backend/.env."
            ) from exc

        if enable_search and _is_quota_or_tool_error(exc):
            if getattr(exc, "code", None) == 429 or "resource_exhausted" in str(exc).lower():
                _SEARCH_GROUNDING_COOLDOWNS[api_key] = time.monotonic() + _SEARCH_COOLDOWN_SECONDS
                return (
                    _run_without_search(
                        client, model_name, contents, system_instr, response_schema
                    ),
                    model_name,
                    [],
                )
            result, sources = _run_two_step_grounded(
                client, model_name, contents, system_instr, response_schema
            )
            return result, model_name, sources

        raise GeminiServiceError(f"Gemini API error: {exc}") from exc
    except GeminiConfigurationError:
        raise
    except Exception as exc:
        raise GeminiServiceError(f"Failed to parse or execute Gemini verification: {exc}") from exc


def _run_without_search(
    client: genai.Client,
    model_name: str,
    contents: Any,
    system_instr: str,
    response_schema: type[VerificationResult] = VerificationResult,
) -> VerificationResult:
    """Retry structured Gemini verification without Google Search tool when search quota is 0."""
    try:
        resp = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_instr,
                temperature=0.1,
                response_mime_type="application/json",
                response_schema=response_schema,
            ),
        )
        return _parse_response(resp, response_schema)
    except errors.APIError as exc:
        if _is_api_key_error(exc):
            raise GeminiConfigurationError(
                f"GEMINI_API_KEY was rejected by the Gemini API ({exc}). "
                "Verify your key in backend/.env."
            ) from exc
        raise GeminiServiceError(f"Gemini API error: {exc}") from exc


def _run_two_step_grounded(
    client: genai.Client,
    model_name: str,
    contents: Any,
    system_instr: str,
    response_schema: type[VerificationResult] = VerificationResult,
) -> tuple[VerificationResult, list[dict[str, str]]]:
    """Two-step fallback: Step 1 grounds with Google Search; Step 2 enforces JSON schema."""
    try:
        grounded_resp = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_instr,
                temperature=0.1,
                tools=[{"google_search": {}}],
            ),
        )
        grounded_text = (getattr(grounded_resp, "text", None) or "").strip()
        if not grounded_text:
            raise GeminiServiceError("Grounded Gemini search returned an empty analysis.")

        sources = _extract_grounding_sources(grounded_resp)

        structured_resp = client.models.generate_content(
            model=model_name,
            contents=(
                "Convert the following fact-check and forensic assessment strictly into the "
                "requested JSON schema.\n\n"
                f"Assessment:\n{grounded_text}"
            ),
            config=types.GenerateContentConfig(
                system_instruction=system_instr,
                temperature=0.0,
                response_mime_type="application/json",
                response_schema=response_schema,
            ),
        )
        return _parse_response(structured_resp, response_schema), sources
    except errors.APIError as exc:
        if _is_api_key_error(exc):
            raise GeminiConfigurationError(
                f"GEMINI_API_KEY was rejected by the Gemini API ({exc}). "
                "Verify your key in backend/.env."
            ) from exc
        if _is_quota_or_tool_error(exc):
            return (
                _run_without_search(
                    client, model_name, contents, system_instr, response_schema
                ),
                [],
            )
        raise GeminiServiceError(f"Gemini grounded verification failed: {exc}") from exc
