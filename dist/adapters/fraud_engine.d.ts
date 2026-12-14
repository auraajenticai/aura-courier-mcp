import { FraudRiskScoreResponse } from "../types.js";
import { SteadfastAdapter } from "./steadfast.js";
import { PathaoAdapter } from "./pathao.js";
import { CourierConfig } from "../config.js";
export declare class FraudRiskEngine {
    private static checkSteadfastWeb;
    private static checkRedxNationwide;
    private static checkPaperflySmartCheck;
    /**
     * Carrybee customer history — the same endpoint the Carrybee merchant panel uses
     * (POST api-merchant.carrybee.com/api/v2/login {phone:"+88…", password} -> data.accessToken;
     *  GET  api-merchant.carrybee.com/api/v2/businesses/{business_id}/fraud-check/{phone} -> data.total_order, data.cancelled_order).
     * Needs the merchant-panel login (CARRYBEE_MERCHANT_PHONE / CARRYBEE_MERCHANT_PASSWORD); business_id comes from
     * CARRYBEE_BUSINESS_ID or the account's own /api/v2/stores. Returns null on any failure — never a guess.
     */
    private static checkCarrybeeNationwide;
    /**
     * Real-Time Official 5-Courier Fraud & Delivery Risk Evaluation (v2.7.7)
     * Executes parallel live lookups across Aura Courier MCP's 5 official carriers:
     * Steadfast, Pathao, RedX, Paperfly and Carrybee (plus verified PostgreSQL consignment history).
     * Strictly Zero Mock Data: non-queried or zero-record carrier APIs return `null` counts with clean SaaS status.
     */
    static evaluateRisk(phoneNumber: string, steadfastAdapter?: SteadfastAdapter, pathaoAdapter?: PathaoAdapter, config?: CourierConfig, dbPool?: any): Promise<FraudRiskScoreResponse>;
}
