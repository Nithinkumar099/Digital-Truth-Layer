"""SQLite-backed perceptual hash (pHash) index mapping pHash -> on-chain SHA-256 hash."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

import imagehash
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BACKEND_DIR / "perceptual_index.db"
DEFAULT_MAX_HAMMING_DISTANCE = 5


def _get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Create the perceptual_hashes table and index if they do not exist."""
    with _get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS perceptual_hashes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                phash TEXT NOT NULL,
                sha256_hash TEXT NOT NULL UNIQUE,
                content_type TEXT NOT NULL,
                created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_perceptual_content_type ON perceptual_hashes(content_type)"
        )
        conn.commit()


def compute_phash(pil_image: Image.Image) -> str:
    """Compute a 64-bit perceptual hash hex string via imagehash.phash()."""
    return str(imagehash.phash(pil_image))


def hamming_distance(phash_a: str, phash_b: str) -> int:
    """Compute Hamming distance between two hex pHash strings."""
    hash_a = imagehash.hex_to_hash(phash_a.strip())
    hash_b = imagehash.hex_to_hash(phash_b.strip())
    return int(hash_a - hash_b)


def save_phash(phash: str, sha256_hash: str, content_type: str) -> None:
    """Persist a verified (phash, sha256_hash, content_type) mapping to SQLite."""
    init_db()
    with _get_connection() as conn:
        conn.execute(
            """
            INSERT INTO perceptual_hashes (phash, sha256_hash, content_type)
            VALUES (?, ?, ?)
            ON CONFLICT(sha256_hash) DO UPDATE SET
                phash = excluded.phash,
                content_type = excluded.content_type
            """,
            (phash.strip().lower(), sha256_hash.strip().lower(), content_type.strip().lower()),
        )
        conn.commit()


def find_similar_matches(
    query_phash: str,
    content_type: str | None = None,
    max_distance: int = DEFAULT_MAX_HAMMING_DISTANCE,
) -> list[dict[str, Any]]:
    """Return candidate stored records within max_distance Hamming distance, sorted closest first."""
    init_db()
    with _get_connection() as conn:
        if content_type:
            rows = conn.execute(
                "SELECT phash, sha256_hash, content_type, created_at FROM perceptual_hashes WHERE content_type = ?",
                (content_type.strip().lower(),),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT phash, sha256_hash, content_type, created_at FROM perceptual_hashes"
            ).fetchall()

    matches: list[dict[str, Any]] = []
    for row in rows:
        try:
            dist = hamming_distance(query_phash, row["phash"])
        except Exception:
            continue
        if dist <= max_distance:
            matches.append(
                {
                    "phash": row["phash"],
                    "sha256_hash": row["sha256_hash"],
                    "content_type": row["content_type"],
                    "distance": dist,
                    "created_at": row["created_at"],
                }
            )

    matches.sort(key=lambda item: (item["distance"], -int(item["created_at"])))
    return matches


# Ensure DB exists at import time
init_db()
