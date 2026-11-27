const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("TruthLayer", function () {
  let truthLayer;
  let owner;
  let addr1;

  // A deterministic fake SHA-256 hash for testing
  const sampleHash = ethers.encodeBytes32String("sample-hash");
  const sampleHash2 = ethers.encodeBytes32String("another-hash");

  beforeEach(async function () {
    [owner, addr1] = await ethers.getSigners();
    const TruthLayer = await ethers.getContractFactory("TruthLayer");
    truthLayer = await TruthLayer.deploy();
    await truthLayer.waitForDeployment();
  });

  // ─────────────── Deployment ───────────────

  describe("Deployment", function () {
    it("should deploy successfully and have an address", async function () {
      const address = await truthLayer.getAddress();
      expect(address).to.be.properAddress;
    });
  });

  // ─────────────── storeVerification ───────────────

  describe("storeVerification", function () {
    it("should store a text verification record", async function () {
      const tx = await truthLayer.storeVerification(sampleHash, 85, "text");
      await tx.wait();

      const [found, record] = await truthLayer.getVerification(sampleHash);
      expect(found).to.be.true;
      expect(record.contentHash).to.equal(sampleHash);
      expect(record.trustScore).to.equal(85n);
      expect(record.contentType).to.equal("text");
      expect(record.verifiedBy).to.equal(owner.address);
      expect(record.timestamp).to.be.greaterThan(0n);
    });

    it("should store an image verification record", async function () {
      const tx = await truthLayer.storeVerification(sampleHash, 42, "image");
      await tx.wait();

      const [found, record] = await truthLayer.getVerification(sampleHash);
      expect(found).to.be.true;
      expect(record.trustScore).to.equal(42n);
      expect(record.contentType).to.equal("image");
    });

    it("should store a video verification record", async function () {
      const tx = await truthLayer.storeVerification(sampleHash, 10, "video");
      await tx.wait();

      const [found, record] = await truthLayer.getVerification(sampleHash);
      expect(found).to.be.true;
      expect(record.trustScore).to.equal(10n);
      expect(record.contentType).to.equal("video");
    });

    it("should emit a ContentVerified event with correct args", async function () {
      await expect(truthLayer.storeVerification(sampleHash, 75, "text"))
        .to.emit(truthLayer, "ContentVerified");
    });

    it("should allow different signers to store different hashes", async function () {
      await truthLayer.storeVerification(sampleHash, 90, "text");
      await truthLayer
        .connect(addr1)
        .storeVerification(sampleHash2, 60, "image");

      const [found1, record1] = await truthLayer.getVerification(sampleHash);
      const [found2, record2] = await truthLayer.getVerification(sampleHash2);

      expect(found1).to.be.true;
      expect(record1.verifiedBy).to.equal(owner.address);
      expect(found2).to.be.true;
      expect(record2.verifiedBy).to.equal(addr1.address);
    });

    it("should store boundary trust score of 0", async function () {
      await truthLayer.storeVerification(sampleHash, 0, "text");
      const [, record] = await truthLayer.getVerification(sampleHash);
      expect(record.trustScore).to.equal(0n);
    });

    it("should store boundary trust score of 100", async function () {
      await truthLayer.storeVerification(sampleHash, 100, "text");
      const [, record] = await truthLayer.getVerification(sampleHash);
      expect(record.trustScore).to.equal(100n);
    });
  });

  // ─────────────── Revert Conditions ───────────────

  describe("Revert conditions", function () {
    it("should revert when storing the same hash twice (AlreadyVerified)", async function () {
      await truthLayer.storeVerification(sampleHash, 80, "text");
      await expect(
        truthLayer.storeVerification(sampleHash, 90, "image")
      ).to.be.revertedWithCustomError(truthLayer, "AlreadyVerified");
    });

    it("should revert with InvalidTrustScore when score > 100", async function () {
      await expect(
        truthLayer.storeVerification(sampleHash, 101, "text")
      ).to.be.revertedWithCustomError(truthLayer, "InvalidTrustScore");
    });

    it("should revert with EmptyContentType when contentType is empty", async function () {
      await expect(
        truthLayer.storeVerification(sampleHash, 50, "")
      ).to.be.revertedWithCustomError(truthLayer, "EmptyContentType");
    });
  });

  // ─────────────── getVerification ───────────────

  describe("getVerification", function () {
    it("should return found=false for a hash that was never stored", async function () {
      const unknownHash = ethers.encodeBytes32String("unknown");
      const [found, record] = await truthLayer.getVerification(unknownHash);
      expect(found).to.be.false;
      expect(record.trustScore).to.equal(0n);
      expect(record.contentType).to.equal("");
    });

    it("should return the correct record after storage", async function () {
      await truthLayer.storeVerification(sampleHash, 55, "video");
      const [found, record] = await truthLayer.getVerification(sampleHash);
      expect(found).to.be.true;
      expect(record.trustScore).to.equal(55n);
      expect(record.contentType).to.equal("video");
    });
  });
});
