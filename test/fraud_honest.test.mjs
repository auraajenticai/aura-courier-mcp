// A courier lookup that fails right now must show as unavailable with the real reason, never as
// "no record", and Aura's own parcel ledger must never be relabelled as that courier's data.
import test from "node:test";
import assert from "node:assert/strict";

const { FraudRiskEngine } = await import("../dist/adapters/fraud_engine.js");

const fakeAdapter = (impl) => ({ isConfigured: () => true, fraudCheck: impl });
const ledgerPool = { query: async () => ({ rows: [{ courier: "pathao", delivered: 0, cancelled: 1 }, { courier: "steadfast", delivered: 0, cancelled: 1 }] }) };

test("Steadfast search limit (429) and a Pathao failure are 'unavailable', not counted, ledger not relabelled", async () => {
  const sf = fakeAdapter(async () => { const e = new Error("Request failed with status code 429"); e.response = { status: 429, data: { error: "Rate limit exceeded. You have reached your maximum allowed searches.", limit: 30, current: 30 } }; throw e; });
  const pt = fakeAdapter(async () => { throw new Error("timeout of 8000ms exceeded"); });
  const r = await FraudRiskEngine.evaluateRisk("01911877091", sf, pt, {}, ledgerPool);
  const row = (c) => r.courier_breakdown.find((x) => x.courier === c);
  assert.equal(row("steadfast").status, "UPSTREAM_UNAVAILABLE");
  assert.match(row("steadfast").note, /search quota is used up \(30\/30\)/);
  assert.equal(row("pathao").status, "UPSTREAM_UNAVAILABLE");
  assert.match(row("pathao").note, /did not answer in time/);
  assert.equal(row("pathao").total_parcels, null);
  assert.ok(!(r.total_parcels > 0), "failed lookups must not add parcels");
});

test("a working Pathao answer is still LIVE and counted", async () => {
  const pt = fakeAdapter(async () => ({ data: { customer: { total_delivery: 4, successful_delivery: 4 }, customer_rating: "new_customer" } }));
  const r = await FraudRiskEngine.evaluateRisk("01911877091", undefined, pt, {}, ledgerPool);
  const p = r.courier_breakdown.find((x) => x.courier === "pathao");
  assert.deepEqual([p.status, p.total_parcels, p.total_delivered], ["LIVE", 4, 4]);
  assert.equal(r.total_parcels, 4);
});

test("the courier's own reason is shown: 403 'account inactive' and a Pathao 429 burst", async () => {
  const sf = fakeAdapter(async () => { const e = new Error("Request failed with status code 403"); e.response = { status: 403, data: { status: 403, message: "Your account is inactive. Please contact support." } }; throw e; });
  const pt = fakeAdapter(async () => { const e = new Error("Request failed with status code 429"); e.response = { status: 429, data: { message: "Too Many Requests", type: "error", error: { source: "rate-limit", description: "too many request" } } }; throw e; });
  const r = await FraudRiskEngine.evaluateRisk("01911877091", sf, pt, {}, ledgerPool);
  const row = (c) => r.courier_breakdown.find((x) => x.courier === c);
  assert.match(row("steadfast").note, /refused the check \(HTTP 403\): "Your account is inactive\. Please contact support\."/);
  assert.match(row("pathao").note, /too many requests at once/);
  assert.doesNotMatch(row("pathao").note, /limit/);
});

test("+88 or no +88, every way of typing a number asks every courier with the same 01 number", async () => {
  const { toLocalPhone } = await import("../dist/adapters/fraud_engine.js");
  for (const typed of ["01911877091", "8801911877091", "+8801911877091", "+88 01911-877091", "008801911877091", "1911877091", "+৮৮০১৯১১৮৭৭০৯১"]) {
    assert.equal(toLocalPhone(typed), "01911877091", typed);
    const asked = [];
    const spy = (name) => fakeAdapter(async (p) => { asked.push([name, p]); throw new Error("timeout"); });
    await FraudRiskEngine.evaluateRisk(typed, spy("steadfast"), spy("pathao"), {}, undefined);
    assert.deepEqual(asked.sort(), [["pathao", "01911877091"], ["steadfast", "01911877091"]], typed);
  }
  assert.equal((await FraudRiskEngine.evaluateRisk("12345", undefined, undefined, {}, undefined)).risk_level, "INVALID_NUMBER");
});

test("a refused RedX or Paperfly login is named, so the shop knows which password to fix", async () => {
  const { default: axios } = await import("axios");
  const real = axios.post;
  axios.post = async (url) => /redx/.test(url)
    ? { status: 403, data: { error: { message: "Invalid login credentials!" } } }
    : { status: 404, data: { non_field_errors: ["Wrong username or password"] } };
  try {
    const cfg = { redx: { phone: "01911877091", password: "x", enabled: true }, paperfly: { username: "u", password: "x", enabled: true } };
    const r = await FraudRiskEngine.evaluateRisk("01911877091", undefined, undefined, cfg, undefined);
    for (const [c, n] of [["redx", "RedX"], ["paperfly", "Paperfly"]]) {
      const row = r.courier_breakdown.find((x) => x.courier === c);
      assert.equal(row.status, "UPSTREAM_UNAVAILABLE");
      assert.match(row.note, new RegExp(n + " login refused"));
    }
  } finally { axios.post = real; }
});

test("pages name the running version and all five couriers have a guide that the image contains", async () => {
  const fs = await import("node:fs");
  const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
  const version = JSON.parse(read("package.json")).version;
  for (const f of ["index.html", "guide.html", "simulator.html", "privacy.html", "mcp_explorer.html"]) {
    for (const v of read(f).match(/\bv\d+\.\d+\.\d+\b/g) || []) assert.equal(v, "v" + version, f);
  }
  for (const c of ["steadfast", "pathao", "redx", "paperfly", "carrybee"]) {
    assert.match(read(c + "-api.html"), /Aura Courier/);
    assert.ok(read("Dockerfile").includes(c + "-api.html") && read("index.html").includes("/" + c + "-api"), c);
  }
});

test("the server card is public and names the running version and every tool", async () => {
  process.env.NODE_ENV = "test";
  const { app } = await import("../dist/http.js");
  const { TOOLS } = await import("../dist/server.js");
  const { APP_VERSION } = await import("../dist/version.js");
  const srv = app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/.well-known/mcp/server-card.json`);
    const card = await r.json();
    assert.equal(r.status, 200);
    assert.equal(card.serverInfo.version, APP_VERSION);
    assert.deepEqual(card.tools.map((x) => x.name), TOOLS.map((x) => x.name));
  } finally { srv.close(); }
});

test("another shop's courier events are never passed on to our own store", async () => {
  const { ownStoreForwardUrl } = await import("../dist/http.js");
  const old = process.env.SNEHALATA_WEBHOOK_URL;
  try {
    process.env.SNEHALATA_WEBHOOK_URL = "https://store.example/hook";
    assert.equal(ownStoreForwardUrl("pathao_hmac"), "https://store.example/hook");
    for (const m of ["merchant_token", "api_key", "", undefined]) assert.equal(ownStoreForwardUrl(m), "", String(m));
    delete process.env.SNEHALATA_WEBHOOK_URL;
    assert.equal(ownStoreForwardUrl("pathao_hmac"), "");
  } finally { if (old === undefined) delete process.env.SNEHALATA_WEBHOOK_URL; else process.env.SNEHALATA_WEBHOOK_URL = old; }
});
