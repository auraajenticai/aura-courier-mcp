import { CourierAdapter } from "./base.js";
import { BalanceResponse, ParcelCreateRequest, ParcelResponse, SupportedCourier, TrackingResponse } from "../types.js";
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
export declare class CarrybeeAdapter implements CourierAdapter {
    courierName: SupportedCourier;
    private clientId;
    private clientSecret;
    private clientContext;
    private storeId;
    private client;
    private enabled;
    constructor(clientId: string, clientSecret: string, clientContext: string, storeId: string, baseUrl: string);
    isConfigured(): boolean;
    private authHeaders;
    private requireConfigured;
    private static upstreamMessage;
    /** Pickup store: the configured one, else the account's first store. No store -> clear, non-retryable error. */
    private resolveStoreId;
    /**
     * Live delivery charge from Carrybee's own public rate engine — the same endpoint carrybee.com/calculator
     * calls (GET api-merchant.carrybee.com/api/v2/orders/landing-price-calculation; verified 2026-12-15:
     * Dhaka→Chattogram 1 kg = ৳125, 5 kg = ৳220, identical to the website). Origin = this account's default
     * pickup store; destination = Carrybee's own address resolver. Returns null (never a guess) on any failure.
     */
    getLiveQuote(recipientAddress: string, weightKg: number): Promise<{
        delivery_fee: number;
        discount: number;
        from: {
            city_id: number;
            zone_id: number;
        };
        to: {
            city_id: number;
            zone_id: number;
        };
    } | null>;
    /** Free-text address -> Carrybee city_id + zone_id (Carrybee's own resolver). */
    resolveAddress(address: string): Promise<{
        city_id: number;
        zone_id: number;
    }>;
    createParcel(req: ParcelCreateRequest): Promise<ParcelResponse>;
    trackParcel(trackingCode: string): Promise<TrackingResponse>;
    /** Carrybee exposes no wallet/balance endpoint (verified: /api/v2/balance is not a route). */
    getBalance(): Promise<BalanceResponse>;
    cancelParcel(consignmentId: string, reason?: string): Promise<{
        success: boolean;
        courier: SupportedCourier;
        consignment_id: string;
        message: string;
        raw_response?: any;
    }>;
}
