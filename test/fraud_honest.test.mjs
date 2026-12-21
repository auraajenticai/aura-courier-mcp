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
