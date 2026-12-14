import axios, { AxiosInstance } from "axios";
import { CourierAdapter } from "./base.js";
import { McpToolError } from "../envelope.js";
import {
  BalanceResponse,
  ParcelCreateRequest,
  ParcelResponse,
  SupportedCourier,
  TrackingResponse,
} from "../types.js";

/**
 * Carrybee official merchant API (https://developers.carrybee.com).
 *
 * Auth: three headers on every call — Client-ID, Client-Secret, Client-Context.
 * Behaviour below was verified against the live API on 2026-12-14 (validation-only probes, no order created):
 *  - POST /api/v2/address-details {query}      -> { city_id, zone_id } (free-text address auto-resolve)
 *  - GET  /api/v2/stores                       -> { stores: [...] } (pickup stores; store_id is numeric)
 *  - POST /api/v2/orders                       -> required: store_id, delivery_type (1|2), product_type (1..3),
 *                                                 recipient_name (min 2), recipient_phone, recipient_address,
 *                                                 item_weight (integer GRAMS, 1..25000); optional: city_id, zone_id,
 *                                                 area_id, item_quantity, collectable_amount, merchant_order_id,
 *                                                 special_instruction
 *  - GET  /api/v2/orders/{id}/details          -> order details (404 "order not found")
 *  - POST /api/v2/orders/{id}/cancel           -> cancel (404 "Order not found")
 * Carrybee exposes no balance endpoint and no published rate card, so neither is invented here.
 */
export class CarrybeeAdapter implements CourierAdapter {
  courierName: SupportedCourier = "carrybee";
  private clientId: string;
  private clientSecret: string;
  private clientContext: string;
  private storeId: string;
  private client: AxiosInstance;
  private enabled: boolean;

  constructor(clientId: string, clientSecret: string, clientContext: string, storeId: string, baseUrl: string) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.clientContext = clientContext;
    this.storeId = storeId;
    this.enabled = Boolean(clientId && clientSecret && clientContext);
    this.client = axios.create({
      baseURL: baseUrl,
      timeout: 15000,
      maxRedirects: 0,
      validateStatus: () => true,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
    });
  }

  isConfigured(): boolean {
    return this.enabled;
  }

  private authHeaders(): Record<string, string> {
    return {
      "Client-ID": this.clientId,
      "Client-Secret": this.clientSecret,
      "Client-Context": this.clientContext,
    };
  }

  private requireConfigured(): void {
    if (!this.enabled) {
      throw new McpToolError({
        code: "COURIER_NOT_CONFIGURED",
        message: "Carrybee credentials (Client ID, Client Secret, Client Context) are not configured.",
        courier: "carrybee",
        extraFields: { pre_booking: true },
      });
    }
  }

  private static upstreamMessage(data: any, status: number): string {
    if (data && typeof data === "object") {
      const causes = data.causes && typeof data.causes === "object" ? ` ${JSON.stringify(data.causes)}` : "";
      return `${data.message || `HTTP ${status}`}${causes}`;
    }
    return `HTTP ${status}`;
  }

  /** Pickup store: the configured one, else the account's first store. No store -> clear, non-retryable error. */
  private async resolveStoreId(explicit?: number | string): Promise<number> {
    const chosen = String(explicit ?? this.storeId ?? "").trim();
    if (chosen) {
      const n = Number(chosen);
      if (!Number.isInteger(n) || n <= 0) {
        throw new McpToolError({ code: "INVALID_INPUT", message: `Carrybee store_id must be a positive number (got '${chosen}').`, courier: "carrybee" });
      }
      return n;
    }
    const res = await this.client.get("/api/v2/stores", { headers: this.authHeaders() });
    if (res.status !== 200 || res.data?.error) {
      throw new McpToolError({
        code: "COURIER_UPSTREAM_ERROR",
        message: `Carrybee store lookup failed (no order was sent): ${CarrybeeAdapter.upstreamMessage(res.data, res.status)}`,
        courier: "carrybee",
        retryable: res.status >= 500,
        extraFields: { pre_booking: true },
      });
    }
    const stores: any[] = Array.isArray(res.data?.data?.stores) ? res.data.data.stores : [];
    const first = stores.find((s) => s && (s.id ?? s.store_id) != null);
    if (!first) {
      throw new McpToolError({
        code: "COURIER_NOT_CONFIGURED",
        message: "This Carrybee account has no pickup store yet (no order was sent). Create one in the Carrybee merchant panel, then book again.",
        courier: "carrybee",
        retryable: false,
        extraFields: { pre_booking: true },
      });
    }
    return Number(first.id ?? first.store_id);
  }

  /**
   * Live delivery charge from Carrybee's own public rate engine — the same endpoint carrybee.com/calculator
   * calls (GET api-merchant.carrybee.com/api/v2/orders/landing-price-calculation; verified 2026-12-15:
   * Dhaka→Chattogram 1 kg = ৳125, 5 kg = ৳220, identical to the website). Origin = this account's default
   * pickup store; destination = Carrybee's own address resolver. Returns null (never a guess) on any failure.
   */
  async getLiveQuote(recipientAddress: string, weightKg: number): Promise<{ delivery_fee: number; discount: number; from: { city_id: number; zone_id: number }; to: { city_id: number; zone_id: number } } | null> {
    if (!this.isConfigured()) return null;
    try {
      const storesRes = await this.client.get("/api/v2/stores", { headers: this.authHeaders() });
      const stores: any[] = Array.isArray(storesRes.data?.data?.stores) ? storesRes.data.data.stores : [];
      const wanted = String(this.storeId || "").trim();
      const store =
        stores.find((s) => wanted && String(s?.id) === wanted) ||
        stores.find((s) => s?.is_default_pickup_store) ||
        stores[0];
      const fromCity = Number(store?.city_id);
      const fromZone = Number(store?.zone_id);
      if (!(fromCity > 0) || !(fromZone > 0)) return null;
      const to = await this.resolveAddress(recipientAddress);
      const grams = Math.min(25000, Math.max(1, Math.round(Number(weightKg || 0.5) * 1000)));
      const res = await axios.get("https://api-merchant.carrybee.com/api/v2/orders/landing-price-calculation", {
        params: { delivery_type: 1, item_type: 1, weight: grams, from_city_id: fromCity, city_id: to.city_id, from_zone_id: fromZone, zone_id: to.zone_id },
        timeout: 10000,
        validateStatus: () => true,
        headers: { Accept: "application/json" },
      });
      const fee = Number(res.data?.data?.delivery_fee);
      if (res.status !== 200 || res.data?.error || !(fee > 0)) return null;
      return { delivery_fee: fee, discount: Number(res.data?.data?.discount || 0), from: { city_id: fromCity, zone_id: fromZone }, to };
    } catch {
      return null;
    }
  }

  /** Free-text address -> Carrybee city_id + zone_id (Carrybee's own resolver). */
  async resolveAddress(address: string): Promise<{ city_id: number; zone_id: number }> {
    this.requireConfigured();
    const res = await this.client.post("/api/v2/address-details", { query: address }, { headers: this.authHeaders() });
    const d = res.data?.data;
    const cityId = Number(d?.city_id);
    const zoneId = Number(d?.zone_id);
    if (res.status !== 200 || res.data?.error || !(cityId > 0) || !(zoneId > 0)) {
      throw new McpToolError({
        code: "INVALID_INPUT",
        message: `Carrybee could not resolve the delivery address '${address}': ${CarrybeeAdapter.upstreamMessage(res.data, res.status)}`,
        courier: "carrybee",
        retryable: false,
      });
    }
    return { city_id: cityId, zone_id: zoneId };
  }

  async createParcel(req: ParcelCreateRequest): Promise<ParcelResponse> {
    this.requireConfigured();
    const storeId = await this.resolveStoreId(req.pickup_store_id);
    const { city_id, zone_id } = await this.resolveAddress(req.recipient_address);
    // MCP weights are KG; Carrybee wants integer grams within 1..25000.
    const grams = Math.min(25000, Math.max(1, Math.round(Number(req.item_weight ?? 0.5) * 1000)));
    const payload: Record<string, unknown> = {
      store_id: storeId,
      merchant_order_id: req.invoice,
      delivery_type: 1,
      product_type: 1,
      recipient_name: req.recipient_name,
      recipient_phone: req.recipient_phone,
      recipient_address: req.recipient_address,
      city_id,
      zone_id,
      item_weight: grams,
      item_quantity: 1,
      collectable_amount: Math.max(0, Math.round(Number(req.cod_amount || 0))),
    };
    if (req.note) payload.special_instruction = String(req.note).slice(0, 250);

    const res = await this.client.post("/api/v2/orders", payload, { headers: this.authHeaders() });
    const body = res.data;
    if (res.status < 200 || res.status >= 300 || body?.error) {
      throw new McpToolError({
        code: res.status === 422 || res.status === 400 ? "INVALID_INPUT" : "COURIER_UPSTREAM_ERROR",
        message: `Carrybee order creation failed: ${CarrybeeAdapter.upstreamMessage(body, res.status)}`,
        courier: "carrybee",
        retryable: res.status >= 500,
      });
    }
    const order = body?.data?.order ?? body?.data ?? {};
    const consignmentId = order.consignment_id ?? order.consignmentId ?? order.id ?? order.order_id;
    if (!consignmentId) {
      throw new McpToolError({
        code: "COURIER_UPSTREAM_ERROR",
        message: `Carrybee returned success without a consignment id: ${JSON.stringify(body).slice(0, 300)}`,
        courier: "carrybee",
        retryable: false,
      });
    }
    const deliveryFee = Number(order.delivery_fee ?? order.delivery_charge);
    return {
      success: true,
      courier: "carrybee",
      tracking_code: String(consignmentId),
      consignment_id: String(consignmentId),
      invoice: req.invoice,
      status: String(order.status || order.transfer_status || body?.message || "created"),
      ...(Number.isFinite(deliveryFee) ? { delivery_fee: deliveryFee } : {}),
      cod_amount: req.cod_amount,
      created_at: new Date().toISOString(),
      raw_response: body,
    };
  }

  async trackParcel(trackingCode: string): Promise<TrackingResponse> {
    this.requireConfigured();
    const code = encodeURIComponent(String(trackingCode).trim());
    const res = await this.client.get(`/api/v2/orders/${code}/details`, { headers: this.authHeaders() });
    const body = res.data;
    if (res.status === 404 || /not found/i.test(String(body?.message || ""))) {
      throw new McpToolError({
        code: "CONSIGNMENT_NOT_FOUND",
        message: `Consignment '${trackingCode}' was not found in Carrybee.`,
        retryable: false,
        courier: "carrybee",
      });
    }
    if (res.status !== 200 || body?.error) {
      throw new McpToolError({
        code: "COURIER_UPSTREAM_ERROR",
        message: `Carrybee tracking failed: ${CarrybeeAdapter.upstreamMessage(body, res.status)}`,
        courier: "carrybee",
        retryable: res.status >= 500,
      });
    }
    const d = body?.data?.order ?? body?.data ?? {};
    const status = d.transfer_status ?? d.status ?? d.order_status ?? d.delivery_status ?? "unknown";
    return {
      success: true,
      courier: "carrybee",
      tracking_code: String(trackingCode),
      status: String(status),
      updated_at: String(d.updated_at || new Date().toISOString()),
      raw_response: body,
    };
  }

  /** Carrybee exposes no wallet/balance endpoint (verified: /api/v2/balance is not a route). */
  async getBalance(): Promise<BalanceResponse> {
    return {
      success: true,
      courier: "carrybee",
      amount_bdt: null,
      pending_bdt: null,
      current_balance: null,
      status: "UNSUPPORTED_BY_PROVIDER",
      hint: "Use the Carrybee merchant panel",
    };
  }

  async cancelParcel(consignmentId: string, reason?: string): Promise<{ success: boolean; courier: SupportedCourier; consignment_id: string; message: string; raw_response?: any }> {
    this.requireConfigured();
    const code = encodeURIComponent(String(consignmentId).trim());
    const res = await this.client.post(
      `/api/v2/orders/${code}/cancel`,
      { cancellation_reason: reason || "Cancelled by merchant via Aura Courier MCP" },
      { headers: this.authHeaders() }
    );
    const body = res.data;
    if (res.status === 404 || /not found/i.test(String(body?.message || ""))) {
      throw new McpToolError({
        code: "CONSIGNMENT_NOT_FOUND",
        message: `Consignment '${consignmentId}' was not found in Carrybee.`,
        retryable: false,
        courier: "carrybee",
      });
    }
    if (res.status < 200 || res.status >= 300 || body?.error) {
      throw new McpToolError({
        code: "COURIER_UPSTREAM_ERROR",
        message: `Carrybee cancellation failed: ${CarrybeeAdapter.upstreamMessage(body, res.status)}`,
        courier: "carrybee",
        retryable: false,
      });
    }
    return {
      success: true,
      courier: "carrybee",
      consignment_id: String(consignmentId),
      message: String(body?.message || "Parcel cancelled in Carrybee."),
      raw_response: body,
    };
  }
}
