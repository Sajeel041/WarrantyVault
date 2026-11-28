const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createServer } = require("node:http");
const test = require("node:test");
const { sha256 } = require("ethers");
const { startLocalFixture } = require("./support/local-fixture.cjs");

const bucket = "warrantyvault-evidenc";
const storageKey = "sb_secret_warrantyvault_test";
const claimPath = "/api/evidence?kind=claim&passport=1&claim=1";
const exact = (scope, text) => scope.getByText(text, { exact: true });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const passport = (page) => page.getByRole("article", { name: "Passport #1", exact: true });
const storedPath = (account, bytes) => `files/${account.address.slice(2).toLowerCase()}/${sha256(bytes).slice(2)}`;

function trackEvidenceRequests(page) {
  const requests = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "POST" && url.pathname === "/api/evidence") {
      requests.push({
        action: url.searchParams.get("action"),
        bytes: request.postDataBuffer()?.length ?? 0,
        contentType: request.headers()["content-type"],
      });
    }
  });
  return requests;
}

function assertHostedUploadRequests(requests) {
  const prepare = requests.slice(0, -1);
  const finish = requests.at(-1);
  assert(prepare.length > 0 && prepare.every(({ action }) => action === "prepare"));
  assert.equal(finish?.action, "finish");
  assert.equal(finish.contentType, "application/json");
  assert(requests.every(({ bytes }) => bytes < 16 * 1024));
  return finish.bytes;
}

async function requestBytes(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function startStorageStub(t) {
  const objects = new Map();
  const links = new Map();
  const uploads = [];
  const downloads = [];
  const failures = [];

  async function handle(request, response) {
    const url = new URL(request.url, "http://127.0.0.1");
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "content-type,x-upsert",
      "Access-Control-Allow-Methods": "GET,PUT,OPTIONS",
    };
    const send = (status, body, type = "application/json") =>
      response.writeHead(status, { ...cors, "Content-Type": type, Connection: "close" }).end(body);
    const sendObject = (path) => {
      const object = objects.get(path);
      return object ? send(200, object.bytes, object.type) : send(404, "{}");
    };
    if (request.method === "OPTIONS") return send(204);

    const token = url.searchParams.get("token");
    if (token) {
      const link = links.get(token);
      if (!link || request.method !== link.method || url.pathname !== `/storage/v1${link.path}`) {
        return send(403, "{}");
      }
      assert.equal(request.headers.apikey, undefined);
      assert.equal(request.headers.authorization, undefined);
      assert.equal(request.headers.cookie, undefined);
      if (request.method === "GET") {
        downloads.push(link.object);
        return sendObject(link.object);
      }
      assert.equal(request.headers["x-upsert"], "false");
      if (objects.has(link.object)) return send(409, "{}");
      const bytes = await requestBytes(request);
      objects.set(link.object, { bytes, type: request.headers["content-type"] });
      uploads.push({ path: link.object, bytes: bytes.length });
      return send(200, "{}");
    }

    assert.equal(request.headers.apikey, storageKey);
    const matcher = new RegExp(`^/storage/v1/object/(?:(upload/sign|sign|authenticated)/)?${bucket}(?:/(.+))?$`);
    const [, operation, path] = url.pathname.match(matcher) ?? [];
    if (request.method === "POST" && ["upload/sign", "sign"].includes(operation)) {
      const isUpload = operation === "upload/sign";
      assert.deepEqual(JSON.parse(await requestBytes(request)), isUpload ? {} : { expiresIn: 60 });
      const signedToken = randomUUID();
      const endpoint = `/object/${operation}/${bucket}/${path}`;
      links.set(signedToken, { path: endpoint, object: path, method: isUpload ? "PUT" : "GET" });
      return send(200, JSON.stringify({ [isUpload ? "url" : "signedURL"]: `${endpoint}?token=${signedToken}` }));
    }
    if (request.method === "GET" && operation === "authenticated") return sendObject(path);
    if (request.method === "POST" && path && !operation) {
      assert.equal(request.headers["x-upsert"], "false");
      if (objects.has(path)) return send(409, "{}");
      objects.set(path, { bytes: await requestBytes(request), type: request.headers["content-type"] });
      return send(200, "{}");
    }
    if (request.method === "DELETE" && !operation && !path) {
      const { prefixes } = JSON.parse(await requestBytes(request));
      for (const prefix of prefixes) objects.delete(prefix);
      return send(200, "[]");
    }
    throw new Error(`Unexpected storage request ${request.method} ${url.pathname}`);
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      failures.push(error);
      response.writeHead(500).end();
    });
  });
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await once(server, "close");
    assert.deepEqual(failures, []);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { origin: `http://127.0.0.1:${server.address().port}`, objects, uploads, downloads, links };
}

test("uploads private evidence directly and checks stored content before signing downloads", { timeout: 300_000 }, async (t) => {
  const storage = await startStorageStub(t);
  const { accounts, token, vault, openPage, pageErrors } = await startLocalFixture(t, {
    appEnv: {
      WARRANTYVAULT_SUPABASE_URL: storage.origin,
      WARRANTYVAULT_SUPABASE_SECRET_KEY: storageKey,
      WARRANTYVAULT_SUPABASE_BUCKET: bucket,
      WARRANTYVAULT_IMEI_KEY: "07".repeat(32),
    },
  });
  const { admin, seller, buyerA, primary, fallback } = accounts;
  await (await vault.connect(admin).setSeller(seller.address, true)).wait();
  await (await vault.connect(admin).setArbiter(primary.address, true)).wait();
  await (await vault.connect(admin).setArbiter(fallback.address, true)).wait();
  await (await token.connect(seller).faucet()).wait();

  const inspection = Buffer.alloc(4.75 * 1024 * 1024, "x");
  inspection.write("%PDF-1.7\n");
  const evidence = Buffer.from("Fictional documentation of a failing battery.");
  const description = "手机拔下充电线后立即关机，已重复测试。".repeat(90);
  const terms = "The device has 90 days of repair coverage.";
  const sellerPage = await openPage("/seller", seller, "Connect seller wallet");
  const registrationRequests = trackEvidenceRequests(sellerPage);
  await sellerPage.getByLabel("Device model").fill("Demo phone");
  await sellerPage.getByLabel("Condition grade").selectOption("2");
  await sellerPage.getByLabel("Device IMEI", { exact: true }).fill("11122-23334 44555");
  await sellerPage.getByLabel("Inspection document", { exact: true }).setInputFiles({
    name: "inspection.pdf", mimeType: "application/pdf", buffer: inspection,
  });
  await sellerPage.getByLabel("Warranty terms", { exact: true }).fill(terms);
  await sellerPage.getByLabel("Repair reserve (mUSDC)", { exact: true }).fill("20");
  await sellerPage.getByLabel("Warranty duration (days)", { exact: true }).fill("90");
  await sellerPage.getByLabel("Primary arbiter").selectOption(primary.address);
  await sellerPage.getByLabel("Fallback arbiter").selectOption(fallback.address);
  await button(sellerPage, "Register device").click();
  const sellerCard = passport(sellerPage);
  await exact(sellerCard, "Funded").waitFor();
  const [registered] = await vault.getPassport(1n);
  assert.equal(registered.inspectionHash, sha256(inspection));
  assert.deepEqual(storage.objects.get(storedPath(seller, inspection))?.bytes, inspection);
  assert(storage.uploads.some(({ path, bytes }) => path.endsWith("/inspection") && bytes === inspection.length));
  assertHostedUploadRequests(registrationRequests);

  await sellerCard.getByLabel("Buyer wallet", { exact: true }).fill(buyerA.address);
  await button(sellerCard, "Start warranty").click();
  await exact(sellerCard, "Active").waitFor();
  const buyerPage = await openPage("/owner", buyerA, "Connect buyer wallet");
  const claimRequests = trackEvidenceRequests(buyerPage);
  const buyerCard = passport(buyerPage);
  await buyerCard.getByLabel("Fault category", { exact: true }).selectOption("battery");
  await buyerCard.getByLabel("Problem description", { exact: true }).fill(description);
  await buyerCard.getByLabel("Claim evidence", { exact: true }).setInputFiles({
    name: "claim.txt", mimeType: "text/plain", buffer: evidence,
  });
  await button(buyerCard, "Submit claim").click();
  await exact(buyerCard, "Pending claim").waitFor();
  assert(assertHostedUploadRequests(claimRequests) > 4096);
  const [claim] = await vault.getClaims(1n);
  assert.equal(claim.evidenceHash, sha256(evidence));
  const claimObject = storedPath(buyerA, evidence);
  assert.deepEqual(storage.objects.get(claimObject)?.bytes, evidence);
  assert.deepEqual([...storage.objects.keys()].filter((path) => path.startsWith("staging/")), []);

  const publicPage = await openPage("/verify");
  const linksBeforeReview = storage.links.size;
  assert.equal((await publicPage.request.get(claimPath)).status(), 401);
  assert.equal(storage.links.size, linksBeforeReview);

  const arbiterPage = await openPage("/arbiter", primary, "Connect arbiter wallet");
  const arbiterCard = passport(arbiterPage);
  await button(arbiterCard, "Review claim details").click();
  await exact(arbiterCard, description).waitFor();
  await exact(arbiterCard, "Review supporting documents").click();
  await arbiterCard.getByLabel("Document type", { exact: true }).selectOption("claim-1");
  await button(arbiterCard, "Open stored document").click();
  await exact(arbiterCard.locator("pre"), evidence.toString()).waitFor();
  assert.deepEqual(storage.downloads, [claimObject]);

  storage.objects.get(claimObject).bytes = Buffer.from("Corrupted stored evidence.");
  const linksBeforeCorruption = storage.links.size;
  const rejected = await arbiterPage.request.get(claimPath, { headers: { "x-warrantyvault-wallet": primary.address } });
  assert.equal(rejected.status(), 409);
  assert.equal(storage.links.size, linksBeforeCorruption);
  assert.deepEqual(pageErrors, []);
});
