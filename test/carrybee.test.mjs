// Carrybee adapter contract tests (no network: the axios client is stubbed).
import test from "node:test";
import assert from "node:assert/strict";

const { CarrybeeAdapter } = await import("../dist/adapters/carrybee.js");
const { McpToolError } = await import("../dist/envelope.js");

function stubbed(routes, storeId = "") {
  const a = new CarrybeeAdapter("id-1", "secret-1", "ctx-1", storeId, "https://developers.carrybee.com");
  const calls = [];
  const handle = (method) => async (url, body, opts) => {
    const cfg = method === "get" ? body : opts;
    calls.push({ method, url, body: method === "get" ? undefined : body, headers: cfg?.headers });
    const r = routes[`${method.toUpperCase()} ${url}`];
    if (!r) return { status: 400, data: "Invalid path" };
    return typeof r === "function" ? r(body) : r;
  };
  a.client = { get: handle("get"), post: handle("post") };
  return { a, calls };
}

const req = {
  invoice: "INV-1",
  recipient_name: "Rahim Uddin",
  recipient_phone: "01700000000",
  recipient_address: "House 5, Road 3, Mirpur 10, Dhaka",
  cod_amount: 1250.4,
  item_weight: 0.75,
  note: "call first",
};

test("carrybee: not configured without all three keys", () => {
  assert.equal(new CarrybeeAdapter("a", "b", "", "", "https://developers.carrybee.com").isConfigured(), false);
  assert.equal(new CarrybeeAdapter("a", "b", "c", "", "https://developers.carrybee.com").isConfigured(), true);
});

test("carrybee: books with auto-resolved city/zone, grams and rounded COD", async () => {
  const { a, calls } = stubbed({
    "GET /api/v2/stores": { status: 200, data: { error: false, data: { stores: [{ id: 42, name: "Main" }] } } },
    "POST /api/v2/address-details": { status: 200, data: { error: false, data: { city_id: 14, zone_id: 18 } } },
    "POST /api/v2/orders": { status: 200, data: { error: false, data: { order: { consignment_id: "CB123", delivery_fee: 60 } } } },
  });
  const res = await a.createParcel(req);
  assert.equal(res.tracking_code, "CB123");
  assert.equal(res.delivery_fee, 60);
  const order = calls.find((c) => c.url === "/api/v2/orders").body;
  assert.equal(order.store_id, 42);
  assert.equal(order.city_id, 14);
  assert.equal(order.zone_id, 18);
  assert.equal(order.item_weight, 750);
  assert.equal(order.collectable_amount, 1250);
  assert.equal(order.merchant_order_id, "INV-1");
  assert.equal(order.special_instruction, "call first");
  const h = calls[0].headers;
  assert.equal(h["Client-ID"], "id-1");
  assert.equal(h["Client-Secret"], "secret-1");
  assert.equal(h["Client-Context"], "ctx-1");
});

test("carrybee: weight is clamped to Carrybee's 1..25000 g", async () => {
  const { a, calls } = stubbed({
    "POST /api/v2/address-details": { status: 200, data: { error: false, data: { city_id: 1, zone_id: 2 } } },
    "POST /api/v2/orders": { status: 200, data: { error: false, data: { consignment_id: "X" } } },
  }, "7");
  await a.createParcel({ ...req, item_weight: 40 });
  assert.equal(calls.find((c) => c.url === "/api/v2/orders").body.item_weight, 25000);
});

test("carrybee: no pickup store fails BEFORE any order is sent (pre_booking)", async () => {
  const { a, calls } = stubbed({
    "GET /api/v2/stores": { status: 200, data: { error: false, data: { stores: [] } } },
  });
  await assert.rejects(a.createParcel(req), (err) => {
    assert.ok(err instanceof McpToolError);
    assert.equal(err.extraFields?.pre_booking, true);
    assert.match(err.message, /no pickup store/);
    return true;
  });
  assert.equal(calls.some((c) => c.url === "/api/v2/orders"), false);
});

test("carrybee: unresolvable address is INVALID_INPUT and sends no order", async () => {
  const { a, calls } = stubbed({
    "POST /api/v2/address-details": { status: 200, data: { error: false, data: {} } },
  }, "7");
  await assert.rejects(a.createParcel(req), (err) => err instanceof McpToolError && err.code === "INVALID_INPUT");
  assert.equal(calls.some((c) => c.url === "/api/v2/orders"), false);
});

test("carrybee: track/cancel unknown consignment -> CONSIGNMENT_NOT_FOUND", async () => {
  const { a } = stubbed({
    "GET /api/v2/orders/NOPE/details": { status: 404, data: { error: true, message: "order not found" } },
    "POST /api/v2/orders/NOPE/cancel": { status: 404, data: { error: true, message: "Order not found" } },
  });
  await assert.rejects(a.trackParcel("NOPE"), (err) => err.code === "CONSIGNMENT_NOT_FOUND");
  await assert.rejects(a.cancelParcel("NOPE"), (err) => err.code === "CONSIGNMENT_NOT_FOUND");
});

test("carrybee: balance is honestly unsupported", async () => {
  const { a } = stubbed({});
  const b = await a.getBalance();
  assert.equal(b.status, "UNSUPPORTED_BY_PROVIDER");
  assert.equal(b.amount_bdt, null);
});
