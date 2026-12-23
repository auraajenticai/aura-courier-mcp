import { FraudRiskScoreResponse } from "../types.js";
import { SteadfastAdapter } from "./steadfast.js";
import { PathaoAdapter } from "./pathao.js";
import { CourierConfig } from "../config.js";
/** 01XXXXXXXXX from any way a Bangladeshi number is typed: +88, 88, 0088, spaces, Bangla digits, or without the first 0. */
export declare function toLocalPhone(input: unknown): string;
export declare class FraudRiskEngine {
    private static checkSteadfastWeb;
    private static checkRedxNationwide;
    private static checkPaperflySmartCheck;
    /**
     * Carrybee nationwide fraud-report count — the same lookup the Carrybee merchant panel's
     * "Fraud Checker" uses: POST api-merchant.carrybee.com/api/v2/login {phone:"+88…", password} -> data.accessToken,
     * then GET api-merchant.carrybee.com/api/v2/fraud-check/{phone} -> data.count (how many merchants reported this number).
     * Carrybee does NOT expose delivered/cancelled totals here, so this never feeds the parcel totals.
     * Needs CARRYBEE_MERCHANT_PHONE / CARRYBEE_MERCHANT_PASSWORD. Returns null on any failure — never a guess.
     */
    private static checkCarrybeeFraudReports;
    /**
     * Real-Time Official 5-Courier Fraud & Delivery Risk Evaluation (v2.7.7)
     * Executes parallel live lookups across Aura Courier MCP's 5 official carriers:
     * Steadfast, Pathao, RedX, Paperfly and Carrybee (plus verified PostgreSQL consignment history).
     * Strictly Zero Mock Data: non-queried or zero-record carrier APIs return `null` counts with clean SaaS status.
     */
    static evaluateRisk(phoneNumber: string, steadfastAdapter?: SteadfastAdapter, pathaoAdapter?: PathaoAdapter, config?: CourierConfig, dbPool?: any): Promise<FraudRiskScoreResponse>;
    /** Carrybee fraud reports are a separate signal (merchant reports, not parcel totals): escalate + warn, never fake totals. */
    private static applyCarrybeeFraudReports;
    private static evaluateRiskCore;
}
