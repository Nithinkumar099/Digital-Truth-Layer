// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title TruthLayer
 * @notice Stores tamper-proof verification records for content (text, image, video).
 *         Each record maps a SHA-256 content hash to a trust score, content type,
 *         timestamp, and the address that submitted the verification.
 */
contract TruthLayer {
    // ──────────────────────────── Types ────────────────────────────

    struct VerificationRecord {
        bytes32 contentHash;
        uint8   trustScore;      // 0-100
        string  contentType;     // "text", "image", or "video"
        uint256 timestamp;
        address verifiedBy;
    }

    // ──────────────────────────── State ────────────────────────────

    /// @dev contentHash => VerificationRecord
    mapping(bytes32 => VerificationRecord) private records;

    /// @dev Track which hashes have been stored (to prevent overwrites).
    mapping(bytes32 => bool) private exists;

    // ──────────────────────────── Events ───────────────────────────

    event ContentVerified(
        bytes32 indexed contentHash,
        uint8   trustScore,
        string  contentType,
        uint256 timestamp,
        address indexed verifiedBy
    );

    // ──────────────────────────── Errors ───────────────────────────

    error AlreadyVerified(bytes32 contentHash);
    error InvalidTrustScore(uint8 score);
    error EmptyContentType();

    // ──────────────────────────── Write ────────────────────────────

    /**
     * @notice Store a new verification record on-chain.
     * @param _contentHash  SHA-256 hash of the original content.
     * @param _trustScore   AI-assigned trust score (0-100).
     * @param _contentType  One of "text", "image", "video".
     */
    function storeVerification(
        bytes32 _contentHash,
        uint8   _trustScore,
        string memory _contentType
    ) external {
        if (exists[_contentHash]) {
            revert AlreadyVerified(_contentHash);
        }
        if (_trustScore > 100) {
            revert InvalidTrustScore(_trustScore);
        }
        if (bytes(_contentType).length == 0) {
            revert EmptyContentType();
        }

        VerificationRecord memory record = VerificationRecord({
            contentHash: _contentHash,
            trustScore:  _trustScore,
            contentType: _contentType,
            timestamp:   block.timestamp,
            verifiedBy:  msg.sender
        });

        records[_contentHash] = record;
        exists[_contentHash]  = true;

        emit ContentVerified(
            _contentHash,
            _trustScore,
            _contentType,
            block.timestamp,
            msg.sender
        );
    }

    // ──────────────────────────── Read ─────────────────────────────

    /**
     * @notice Look up a verification record by content hash.
     * @param _contentHash  SHA-256 hash to query.
     * @return found   Whether a record exists for this hash.
     * @return record  The stored VerificationRecord (zeroed if not found).
     */
    function getVerification(bytes32 _contentHash)
        external
        view
        returns (bool found, VerificationRecord memory record)
    {
        found  = exists[_contentHash];
        record = records[_contentHash];
    }
}
