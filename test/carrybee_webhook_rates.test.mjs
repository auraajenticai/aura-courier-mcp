import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.NODE_ENV = "test";
process.env.AURA_API_KEY = "aura_cb_master_key_9f8e7d6c5b4a3210fedcba987654";
process.env.AURA_ADMIN_KEY = "aura_cb_admin_key_1234567890abcdef1234567890ab";
process.env.AURA_READONLY_KEY = "aura_cb_ro_key_abcdef1234567890";
process.env.AURA_WEBHOOK_SECRET = "aura_cb_webhook_key_0123456789abcdef0123456789";
process.env.AURA_OAUTH_SECRET = "aura_cb_oauth_root_fedcba9876543210fedcba987654";
process.env.CARRYBEE_WEBHOOK_SECRET = "cb_test_webhook_secret_abc123";

const { app, clearWebhookReplayCache } = await import("../dist/http.js");
const { FraudRiskEngine } = await import("../dist/adapters/fraud_engine.js");

let server, baseUrl;
test.before(async () => {
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server && server.close());

const post = (path, body, headers = {}) =>
  fetch(`${baseUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

test("Carrybee webhook: wrong/missing secret is 401", async () => {
  const r1 = await post("/webhooks/carrybee", { event: "order.delivered", consignment_id: "CB1" });
  assert.equal(r1.status, 401);
  const r2 = await post("/webhooks/carrybee", { event: "order.delivered", consignment_id: "CB1" }, { "X-CB-Webhook-Integration-Header": "nope" });
  assert.equal(r2.status, 401);
});

test("Carrybee webhook: integration event -> 202 with the secret echoed", async () => {
  const r = await post("/webhooks/carrybee", { event: "webhook.integration" }, { "X-CB-Webhook-Integration-Header": "cb_test_webhook_secret_abc123" });
  assert.equal(r.status, 202);
  assert.equal(r.headers.get("x-cb-webhook-integration-header"), "cb_test_webhook_secret_abc123");
});

test("Carrybee webhook: real status event is recorded (202) and a replay is 409", async () => {
  clearWebhookReplayCache?.();
  const body = { event: "order.delivered", consignment_id: "CB-TEST-777", merchant_order_id: "INV-9", timestamptz: "2026-12-15T10:00:00+06:00" };
  const h = { "X-CB-Webhook-Integration-Header": "cb_test_webhook_secret_abc123" };
  const r = await post("/webhooks/carrybee", body, h);
  assert.equal(r.status, 202);
  const j = await r.json();
  assert.equal(j.data?.consignment_id ?? j.consignment_id, "CB-TEST-777");
  const again = await post("/webhooks/carrybee", body, h);
  assert.equal(again.status, 409);
});

test("Fraud engine: Carrybee row is present and honest when no merchant login is set", async () => {
  const res = await FraudRiskEngine.evaluateRisk("01911877091", undefined, undefined, {
    carrybee: { clientId: "x", clientSecret: "y", clientContext: "z", storeId: "", baseUrl: "https://developers.carrybee.com", enabled: true },
  });
  const cb = res.courier_breakdown.find((b) => b.courier === "carrybee");
  assert.ok(cb, "carrybee row exists");
  assert.equal(cb.status, "API_CONNECTED");
  assert.equal(cb.total_parcels, null);
});

test("Fraud engine: Carrybee merchant fraud reports escalate risk and warn (never fake parcel totals)", async () => {
  const F = FraudRiskEngine;
  const base = { risk_level: "LOW", recommendation: "ok", data_sources: [], total_parcels: 5, courier_breakdown: [{ courier: "carrybee", status: "LIVE", total_parcels: null, fraud_reports: 1 }] };
  const one = F.applyCarrybeeFraudReports(base);
  assert.equal(one.risk_level, "MEDIUM");
  assert.match(one.recommendation, /Carrybee/);
  assert.equal(one.total_parcels, 5);
  const many = F.applyCarrybeeFraudReports({ ...base, courier_breakdown: [{ courier: "carrybee", status: "LIVE", fraud_reports: 3 }] });
  assert.equal(many.risk_level, "HIGH");
  const none = F.applyCarrybeeFraudReports({ ...base, courier_breakdown: [{ courier: "carrybee", status: "LIVE", fraud_reports: 0 }] });
  assert.equal(none.risk_level, "LOW");
});
