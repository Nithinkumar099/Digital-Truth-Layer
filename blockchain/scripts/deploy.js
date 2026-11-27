/**
 * Deployment script for TruthLayer.sol
 *
 * After deployment it writes the contract address and ABI to:
 *   - ../backend/contract_config.json
 *   - ../frontend/src/contract_config.json
 *
 * Usage:
 *   npx hardhat run scripts/deploy.js --network localhost
 */

const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  console.log("🚀  Deploying TruthLayer contract …");

  const TruthLayer = await hre.ethers.getContractFactory("TruthLayer");
  const truthLayer = await TruthLayer.deploy();
  await truthLayer.waitForDeployment();

  const contractAddress = await truthLayer.getAddress();
  const networkInfo = await hre.ethers.provider.getNetwork();
  console.log(
    `✅  TruthLayer deployed to: ${contractAddress} (network: ${hre.network.name}, chainId: ${networkInfo.chainId})`
  );

  // ── Read the compiled ABI ──
  const artifactPath = path.join(
    __dirname,
    "..",
    "artifacts",
    "contracts",
    "TruthLayer.sol",
    "TruthLayer.json"
  );
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

  const exportPayload = {
    contractAddress,
    abi: artifact.abi,
    network: hre.network.name,
    chainId: Number(networkInfo.chainId),
    deployedAt: new Date().toISOString(),
  };

  // ── Export to backend ──
  const backendDir = path.join(__dirname, "..", "..", "backend");
  if (!fs.existsSync(backendDir)) fs.mkdirSync(backendDir, { recursive: true });
  const backendConfigPath = path.join(backendDir, "contract_config.json");
  fs.writeFileSync(backendConfigPath, JSON.stringify(exportPayload, null, 2));
  console.log(`📦  Config exported → ${backendConfigPath}`);

  // ── Export to frontend ──
  const frontendSrcDir = path.join(__dirname, "..", "..", "frontend", "src");
  if (!fs.existsSync(frontendSrcDir))
    fs.mkdirSync(frontendSrcDir, { recursive: true });
  const frontendConfigPath = path.join(frontendSrcDir, "contract_config.json");
  fs.writeFileSync(frontendConfigPath, JSON.stringify(exportPayload, null, 2));
  console.log(`📦  Config exported → ${frontendConfigPath}`);

  console.log("\n🎉  Deployment complete!");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
