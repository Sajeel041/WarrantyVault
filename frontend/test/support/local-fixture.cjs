const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } = require("node:fs/promises");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const { basename, dirname, join, resolve } = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const { ContractFactory, JsonRpcProvider, getCreateAddress, keccak256, parseUnits, toQuantity } = require("ethers");
const { chromium } = require("playwright-core");
const deployment = require("../../contracts/31337.json");
const diagnosisAbi = require("../../contracts/WarrantyVault.abi.json");

const frontend = resolve(__dirname, "..", "..");
const blockchain = resolve(frontend, "..", "blockchain");
const host = "127.0.0.1";
const chainId = toQuantity(deployment.chainId);
const roles = ["admin", "seller", "buyerA", "primary", "fallback", "buyerB", "treasury"];

async function availablePort() {
  const listener = createServer();
  listener.listen(0, host);
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function startService(services, name, cwd, args, isReady, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ["ignore", "ignore", "pipe"],
  });
  services.push(child);
  let diagnostic = "";
  let failed = false;
  child.once("error", (error) => { failed = true; diagnostic = error.message; });
  child.stderr.setEncoding("utf8").on("data", (message) => { diagnostic = (diagnostic + message).slice(-1600); });
  const deadline = Date.now() + 25_000;
  while (!failed && child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
    if (await isReady().catch(() => false)) return;
    await pause(150);
  }
  throw new Error(`${name} did not start on its isolated port. ${diagnostic.trim()}`);
}

async function stopService(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill();
  await exited;
}

async function deployFixtureContract(name, signer, provider, args) {
  let artifact;
  try {
    artifact = JSON.parse(await readFile(join(blockchain, "artifacts", "contracts", `${name}.sol`, `${name}.json`), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("Compile the contracts in blockchain/ before running the browser test.");
    throw error;
  }
  if (name === "WarrantyVault") assert.deepEqual(diagnosisAbi, artifact.abi, "Regenerate the ABI after compiling WarrantyVault.");
  const expected = deployment.contracts[name];
  const nextNonce = Number(await provider.send("eth_getTransactionCount", [signer.address, "latest"]));
  let nonce = nextNonce;
  while (nonce < expected.blockNumber && getCreateAddress({ from: signer.address, nonce }) !== expected.address) nonce += 1;
  assert(nonce < expected.blockNumber, `${name} in the frontend bundle must use the local deployment wallet.`);

  // Recreate the bundle's deployment coordinates on the fresh test chain.
  if (nonce > nextNonce) await provider.send("hardhat_setNonce", [signer.address, toQuantity(nonce)]);
  const currentBlock = Number(await provider.send("eth_blockNumber", []));
  const emptyBlocks = expected.blockNumber - currentBlock - 1;
  assert(emptyBlocks >= 0, `${name} has a deployment block earlier than the fixture can reproduce.`);
  if (emptyBlocks > 0) await provider.send("hardhat_mine", [toQuantity(emptyBlocks)]);
  const contract = await new ContractFactory(artifact.abi, artifact.bytecode, signer).deploy(...args);
  const receipt = await contract.deploymentTransaction().wait();
  assert.equal(receipt.status, 1);
  assert.equal(receipt.blockNumber, expected.blockNumber);
  assert.equal(await contract.getAddress(), expected.address);
  return contract;
}

async function buildFixtureApp(scratch, rpcUrl, services, codeHashes, env) {
  const appDir = join(scratch, "frontend");
  await mkdir(join(appDir, "contracts"), { recursive: true });
  await Promise.all([
    ...["app", "components", "lib", "public", "next.config.ts", "postcss.config.mjs", "package.json", "tsconfig.json"]
      .map((entry) => cp(join(frontend, entry), join(appDir, entry), { recursive: true })),
    symlink(join(frontend, "node_modules"), join(appDir, "node_modules"), process.platform === "win32" ? "junction" : "dir"),
    cp(join(frontend, "contracts", "43113.json"), join(appDir, "contracts", "43113.json")),
    writeFile(join(appDir, "contracts", "31337.json"), JSON.stringify({
      ...deployment, rpcUrl,
      contracts: {
        MockUSDC: { ...deployment.contracts.MockUSDC, codeHash: codeHashes.MockUSDC },
        WarrantyVault: { ...deployment.contracts.WarrantyVault, codeHash: codeHashes.WarrantyVault, abi: diagnosisAbi },
      },
    })),
  ]);
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "build", "--webpack"], {
    cwd: appDir, env: { ...process.env, ...env }, windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  services.push(child);
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (chunk) => { log = (log + chunk).slice(-6_000); });
  const [code] = await once(child, "close");
  assert.equal(code, 0, `Isolated production build failed.\n${log}`);
  return appDir;
}

async function startLocalFixture(t, { appEnv = {} } = {}) {
  const temp = await realpath(tmpdir());
  const scratch = await mkdtemp(join(temp, "warrantyvault-e2e-"));
  const services = [];
  let browser;
  let provider;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      provider?.destroy();
      for (const child of services.reverse()) await stopService(child);
      const target = await realpath(scratch);
      assert.equal(dirname(target), temp);
      assert.equal(basename(target), basename(scratch));
      await unlink(join(target, "frontend", "node_modules")).catch((error) => { if (error.code !== "ENOENT") throw error; });
      await rm(target, { recursive: true, force: true });
    }
  });

  const rpcPort = await availablePort();
  const testRpc = `http://${host}:${rpcPort}/`;
  const hardhat = join(blockchain, "node_modules", "hardhat", "internal", "cli", "bootstrap.js");
  await startService(services, "Hardhat", blockchain, [hardhat, "node", "--hostname", host, "--port", String(rpcPort)], async () => {
    const response = await fetch(testRpc, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(500),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
    });
    return response.ok && (await response.json()).result === chainId;
  });
  provider = new JsonRpcProvider(testRpc, deployment.chainId, { staticNetwork: true });
  assert.equal(await provider.send("eth_blockNumber", []), "0x0");
  const accounts = Object.fromEntries(await Promise.all(roles.map(async (role, index) => [role, await provider.getSigner(index)])));
  const { admin, treasury } = accounts;
  const token = await deployFixtureContract("MockUSDC", admin, provider, []);
  const tokenAddress = await token.getAddress();
  const vault = await deployFixtureContract("WarrantyVault", admin, provider, [admin.address, tokenAddress, treasury.address, parseUnits("2", 6)]);

  const appPort = await availablePort();
  const app = `http://${host}:${appPort}`;
  const [tokenCode, vaultCode] = await Promise.all([provider.getCode(tokenAddress), provider.getCode(await vault.getAddress())]);
  const evidenceDir = join(scratch, "evidence");
  const fixtureEnv = {
    WARRANTYVAULT_DATABASE_URL: "",
    WARRANTYVAULT_SUPABASE_URL: "",
    WARRANTYVAULT_SUPABASE_SECRET_KEY: "",
    WARRANTYVAULT_SUPABASE_BUCKET: "",
    WARRANTYVAULT_IMEI_KEY: "",
    ...appEnv,
    WARRANTYVAULT_RPC_URL: testRpc,
    WARRANTYVAULT_DATA_DIR: evidenceDir,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_WARRANTYVAULT_NETWORK: "localhost",
  };
  const appDir = await buildFixtureApp(scratch, testRpc, services, {
    MockUSDC: keccak256(tokenCode), WarrantyVault: keccak256(vaultCode),
  }, fixtureEnv);
  await startService(services, "WarrantyVault", appDir,
    [require.resolve("next/dist/bin/next"), "start", "--hostname", host, "--port", String(appPort)],
    async () => (await fetch(`${app}/verify`, { signal: AbortSignal.timeout(500) })).ok, fixtureEnv);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const pageErrors = [];

  async function openPage(path, account, connectLabel) {
    const context = await browser.newContext({ baseURL: app, viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.on("pageerror", (error) => pageErrors.push(`${path}: ${error.message}`));
    await page.route(testRpc, async (route) => {
      const headers = {
        "Content-Type": "application/json", "Access-Control-Allow-Origin": app,
        "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const response = await fetch(testRpc, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: route.request().postData(),
      });
      await route.fulfill({ status: response.status, headers, body: await response.text() });
    });
    if (account) await page.addInitScript(installWallet, {
      address: account.address, chainId, rpc: testRpc,
      destinations: [tokenAddress.toLowerCase(), (await vault.getAddress()).toLowerCase()],
    });
    const response = await page.goto(`${app}${path}`, { waitUntil: "domcontentloaded" });
    assert.equal(response.status(), 200, path);
    if (connectLabel) await page.getByRole("button", { name: connectLabel, exact: true }).click();
    return page;
  }

  return { accounts, token, vault, provider, openPage, pageErrors, evidenceDir };
}

function installWallet({ address, chainId, rpc, destinations }) {
  let connected = false;
  let id = 0;
  const listeners = new Map();
  window.warrantyVaultTest = { submittedTransactions: 0 };
  window.ethereum = {
    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(callback);
    },
    removeListener(event, callback) { listeners.get(event)?.delete(callback); },
    async request({ method, params = [] }) {
      if (method === "eth_chainId") return chainId;
      if (method === "eth_accounts") return connected ? [address] : [];
      if (method === "eth_requestAccounts") {
        connected = true;
        listeners.get("accountsChanged")?.forEach((callback) => callback([address]));
        return [address];
      }
      if (method === "personal_sign" && (!connected || params[1]?.toLowerCase() !== address.toLowerCase())) {
        throw new Error("The test wallet received a signature request for another account.");
      }
      if (method === "eth_sendTransaction") {
        const transaction = params[0];
        if (!connected || transaction.from?.toLowerCase() !== address.toLowerCase() || !destinations.includes(transaction.to?.toLowerCase())) {
          throw new Error("The test wallet received an unexpected transaction.");
        }
      }
      const response = await fetch(rpc, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      });
      const { result, error } = await response.json();
      if (error) throw Object.assign(new Error(error.message), { code: error.code, data: error.data });
      if (method === "eth_sendTransaction") window.warrantyVaultTest.submittedTransactions += 1;
      return result;
    },
  };
}

module.exports = { startLocalFixture };
