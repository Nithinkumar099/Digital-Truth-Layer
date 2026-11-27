"""Blockchain integration and SHA-256 hashing utilities for TruthLayer."""

from __future__ import annotations

import hashlib
import inspect
import json
import os
import re
from pathlib import Path
from typing import Any

from dotenv import dotenv_values, load_dotenv
from web3 import Web3
from web3.exceptions import ContractLogicError

# Load backend/.env first, falling back to project root .env if present
BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
load_dotenv(BACKEND_DIR / ".env")
load_dotenv(PROJECT_ROOT / ".env")

DEFAULT_CONTRACT_CONFIG_PATH = BACKEND_DIR / "contract_config.json"
HEX_HASH_RE = re.compile(r"^(0x)?[0-9a-fA-F]{64}$")
VALID_CONTENT_TYPES = {"text", "image", "video", "audio"}


class BlockchainError(Exception):
    """Base error for blockchain operations."""


class BlockchainConnectionError(BlockchainError):
    """Raised when the RPC node or contract configuration is unavailable."""


class InvalidHashError(ValueError):
    """Raised when a supplied SHA-256 hash string is malformed."""


class AlreadyVerifiedError(BlockchainError):
    """Raised when attempting to overwrite an already-verified content hash."""


def ensure_0x(hex_str: str) -> str:
    """Ensure a hex string starts with a lowercase '0x' prefix."""
    cleaned = hex_str.strip()
    if cleaned.startswith(("0x", "0X")):
        return "0x" + cleaned[2:].lower()
    return "0x" + cleaned.lower()


def compute_sha256(data: bytes) -> str:
    """Compute the SHA-256 digest of bytes as a 0x-prefixed 32-byte hex string."""
    return "0x" + hashlib.sha256(data).hexdigest()


def normalize_content_hash(content_hash: str) -> tuple[str, bytes]:
    """Validate a 32-byte SHA-256 hex string and return (0x_hex, raw_32_bytes)."""
    candidate = content_hash.strip()
    if not HEX_HASH_RE.match(candidate):
        raise InvalidHashError(
            "Invalid SHA-256 hash: expected 64 hexadecimal characters (with optional 0x prefix)."
        )
    hex_str = ensure_0x(candidate)
    return hex_str, bytes.fromhex(hex_str[2:])


def _load_contract_config(config_path: Path = DEFAULT_CONTRACT_CONFIG_PATH) -> dict[str, Any]:
    """Load ABI and contract address exported by Hardhat deploy.js."""
    if not config_path.exists():
        raise BlockchainConnectionError(
            f"Contract config not found at {config_path}. "
            "Start a Hardhat node and run `npx hardhat run scripts/deploy.js --network localhost`."
        )
    try:
        data = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise BlockchainConnectionError(f"Failed to read contract config: {exc}") from exc

    if not data.get("abi"):
        raise BlockchainConnectionError("Contract ABI missing in contract_config.json.")
    return data


def _get_web3_and_contract() -> tuple[Web3, Any, str]:
    """Create a connected Web3 instance and TruthLayer contract object."""
    load_dotenv(BACKEND_DIR / ".env", override=False)
    env_file = dotenv_values(BACKEND_DIR / ".env") if (BACKEND_DIR / ".env").exists() else {}

    rpc_url = os.getenv("RPC_URL", str(env_file.get("RPC_URL") or "http://127.0.0.1:8545")).strip()
    config = _load_contract_config()

    if "CONTRACT_ADDRESS" in env_file:
        env_address = str(env_file.get("CONTRACT_ADDRESS") or "").strip()
    else:
        env_address = os.getenv("CONTRACT_ADDRESS", "").strip()
    contract_address = env_address or str(config.get("contractAddress", "")).strip()
    if not contract_address or not Web3.is_address(contract_address):
        raise BlockchainConnectionError(
            "TruthLayer contract address is missing or invalid. Deploy the contract first."
        )

    w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 15}))
    try:
        connected = w3.is_connected()
    except Exception as exc:
        raise BlockchainConnectionError(
            f"Unable to reach blockchain RPC at {rpc_url}: {exc}"
        ) from exc

    if not connected:
        raise BlockchainConnectionError(
            f"Blockchain RPC node at {rpc_url} is unreachable. "
            "Ensure `npx hardhat node` is running."
        )

    checksum_address = Web3.to_checksum_address(contract_address)
    contract = w3.eth.contract(address=checksum_address, abi=config["abi"])
    return w3, contract, checksum_address


def _query_content_verified_logs(
    contract: Any,
    argument_filters: dict[str, Any] | None = None,
) -> list[Any]:
    """Query ContentVerified event logs across web3.py v6/v7/v8 parameter conventions."""
    event_cls = contract.events.ContentVerified()
    sig = inspect.signature(event_cls.get_logs)
    kwargs: dict[str, Any] = {}
    if argument_filters:
        kwargs["argument_filters"] = argument_filters

    if "from_block" in sig.parameters:
        kwargs["from_block"] = 0
        if "to_block" in sig.parameters:
            kwargs["to_block"] = "latest"
    else:
        kwargs["fromBlock"] = 0
        if "toBlock" in sig.parameters:
            kwargs["toBlock"] = "latest"

    return list(event_cls.get_logs(**kwargs))


def _lookup_event_tx_hash(contract: Any, hash_bytes: bytes) -> str | None:
    """Best-effort lookup of the ContentVerified transaction hash from event logs."""
    try:
        logs = _query_content_verified_logs(
            contract, argument_filters={"contentHash": hash_bytes}
        )
        if logs:
            tx_bytes = logs[-1].get("transactionHash")
            if tx_bytes is not None:
                return ensure_0x(tx_bytes.hex())
    except Exception:
        # Some public RPCs restrict historical log scans; gracefully omit tx_hash
        return None
    return None


def get_verification_history(limit: int = 200) -> dict[str, Any]:
    """Fetch past ContentVerified events from block 0 to latest, newest-first, with KPI stats."""
    w3, contract, contract_address = _get_web3_and_contract()

    try:
        code = w3.eth.get_code(contract_address)
    except Exception as exc:
        raise BlockchainConnectionError(
            f"Failed to probe TruthLayer contract at {contract_address}: {exc}"
        ) from exc

    if len(code) == 0:
        raise BlockchainConnectionError(
            f"TruthLayer contract is not deployed at {contract_address}. Run deploy.js first."
        )

    try:
        logs = _query_content_verified_logs(contract)
    except Exception as exc:
        raise BlockchainConnectionError(
            f"Failed to query ContentVerified events from {contract_address}: {exc}"
        ) from exc

    parsed_rows: list[dict[str, Any]] = []
    for entry in logs:
        args = entry.get("args") or {}
        raw_hash = args.get("contentHash")
        if raw_hash is None:
            continue
        content_hash = ensure_0x(raw_hash.hex() if hasattr(raw_hash, "hex") else str(raw_hash))
        tx_bytes = entry.get("transactionHash")
        tx_hash = ensure_0x(tx_bytes.hex()) if tx_bytes is not None else None
        parsed_rows.append(
            {
                "content_hash": content_hash,
                "trust_score": int(args.get("trustScore", 0)),
                "content_type": str(args.get("contentType", "unknown")),
                "timestamp": int(args.get("timestamp", 0)),
                "tx_hash": tx_hash,
                "_block": int(entry.get("blockNumber", 0)),
                "_log_index": int(entry.get("logIndex", 0)),
            }
        )

    # Sort newest-first
    parsed_rows.sort(
        key=lambda r: (r["timestamp"], r["_block"], r["_log_index"]),
        reverse=True,
    )

    total_verified = len(parsed_rows)
    authentic_count = sum(1 for r in parsed_rows if r["trust_score"] >= 71)
    suspicious_count = sum(1 for r in parsed_rows if 36 <= r["trust_score"] <= 70)
    fake_count = sum(1 for r in parsed_rows if r["trust_score"] <= 35)
    avg_score = (
        round(sum(r["trust_score"] for r in parsed_rows) / total_verified, 1)
        if total_verified > 0
        else 0.0
    )

    records = [
        {
            "content_hash": r["content_hash"],
            "trust_score": r["trust_score"],
            "content_type": r["content_type"],
            "timestamp": r["timestamp"],
            "tx_hash": r["tx_hash"],
        }
        for r in parsed_rows[: max(1, limit)]
    ]

    return {
        "stats": {
            "total_verified": total_verified,
            "authentic_count": authentic_count,
            "suspicious_count": suspicious_count,
            "fake_count": fake_count,
            "average_trust_score": avg_score,
        },
        "records": records,
        "contract_address": contract_address,
        "chain_id": int(w3.eth.chain_id),
    }


def check_on_chain(content_hash: str) -> dict[str, Any]:
    """Query TruthLayer.getVerification() for an existing record."""
    hex_hash, hash_bytes = normalize_content_hash(content_hash)
    _, contract, contract_address = _get_web3_and_contract()

    try:
        found, record = contract.functions.getVerification(hash_bytes).call()
    except Exception as exc:
        raise BlockchainConnectionError(
            f"Failed to query TruthLayer contract at {contract_address}: {exc}"
        ) from exc

    if not found:
        return {
            "found": False,
            "content_hash": hex_hash,
            "contract_address": contract_address,
        }

    tx_hash = _lookup_event_tx_hash(contract, hash_bytes)
    return {
        "found": True,
        "content_hash": hex_hash,
        "trust_score": int(record[1]),
        "content_type": str(record[2]),
        "timestamp": int(record[3]),
        "verified_by": Web3.to_checksum_address(record[4]),
        "tx_hash": tx_hash,
        "contract_address": contract_address,
    }


def anchor_on_chain(
    content_hash: str, trust_score: int, content_type: str
) -> dict[str, Any]:
    """Sign and broadcast TruthLayer.storeVerification(), returning tx metadata."""
    hex_hash, hash_bytes = normalize_content_hash(content_hash)

    if content_type not in VALID_CONTENT_TYPES:
        raise ValueError(f"Unsupported content_type '{content_type}'.")
    if not (0 <= int(trust_score) <= 100):
        raise ValueError("trust_score must be between 0 and 100.")

    private_key = os.getenv("DEPLOYER_PRIVATE_KEY", "").strip()
    if not private_key:
        raise BlockchainConnectionError(
            "DEPLOYER_PRIVATE_KEY is not configured in backend/.env."
        )

    w3, contract, contract_address = _get_web3_and_contract()
    account = w3.eth.account.from_key(private_key)

    try:
        nonce = w3.eth.get_transaction_count(account.address, "pending")
        gas_price = w3.eth.gas_price
        fn = contract.functions.storeVerification(
            hash_bytes, int(trust_score), content_type
        )
        estimated_gas = fn.estimate_gas({"from": account.address})
        tx = fn.build_transaction(
            {
                "from": account.address,
                "nonce": nonce,
                "chainId": w3.eth.chain_id,
                "gas": int(estimated_gas * 1.25),
                "gasPrice": gas_price,
            }
        )
        signed_tx = w3.eth.account.sign_transaction(tx, private_key=private_key)
        raw_tx = getattr(signed_tx, "raw_transaction", None) or getattr(
            signed_tx, "rawTransaction"
        )
        tx_hash_bytes = w3.eth.send_raw_transaction(raw_tx)
        receipt = w3.eth.wait_for_transaction_receipt(tx_hash_bytes, timeout=60)
    except ContractLogicError as exc:
        if "AlreadyVerified" in str(exc):
            raise AlreadyVerifiedError(
                f"Hash {hex_hash} is already anchored on-chain."
            ) from exc
        raise BlockchainError(f"Smart contract reverted: {exc}") from exc
    except Exception as exc:
        raise BlockchainConnectionError(
            f"Failed to anchor verification transaction on-chain: {exc}"
        ) from exc

    if int(receipt.get("status", 0)) != 1:
        raise BlockchainError("Transaction failed during execution (status != 1).")

    # Extract exact on-chain timestamp emitted in ContentVerified event
    timestamp: int | None = None
    try:
        events = contract.events.ContentVerified().process_receipt(receipt)
        if events:
            timestamp = int(events[0]["args"]["timestamp"])
    except Exception:
        timestamp = None

    if timestamp is None:
        block = w3.eth.get_block(receipt["blockNumber"])
        timestamp = int(block["timestamp"])

    return {
        "tx_hash": ensure_0x(tx_hash_bytes.hex()),
        "content_hash": hex_hash,
        "timestamp": timestamp,
        "verified_by": account.address,
        "block_number": int(receipt["blockNumber"]),
        "contract_address": contract_address,
    }


def get_blockchain_health() -> dict[str, Any]:
    """Return non-raising blockchain connectivity status for /api/health."""
    rpc_url = os.getenv("RPC_URL", "http://127.0.0.1:8545").strip()
    try:
        w3, contract, contract_address = _get_web3_and_contract()
        # Probe contract bytecode presence to verify it's actually deployed on current node
        code = w3.eth.get_code(contract_address)
        has_bytecode = len(code) > 0
        return {
            "connected": True,
            "rpc_url": rpc_url,
            "chain_id": w3.eth.chain_id,
            "block_number": w3.eth.block_number,
            "contract_address": contract_address,
            "contract_deployed": has_bytecode,
        }
    except Exception as exc:
        return {
            "connected": False,
            "rpc_url": rpc_url,
            "contract_deployed": False,
            "error": str(exc),
        }
