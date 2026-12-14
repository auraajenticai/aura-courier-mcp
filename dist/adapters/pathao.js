import axios from "axios";
import { McpToolError, withGetRetry } from "../envelope.js";
export class PathaoAdapter {
    courierName = "pathao";
    clientId;
    clientSecret;
    username;
    password;
    storeId;
    baseUrl;
    accessToken = null;
    tokenExpiresAt = 0;
    // Process-wide shared token cache + single-flight lock across stateless MCP requests so concurrent
    // Risk Shield scans never hammer /issue-token or invalidate each other's active Pathao bearer token.
    static sharedTokens = new Map();
    static inflightTokens = new Map();
    // In-memory caches for fast sub-second routing
    cityCache = null;
    zoneCache = new Map();
    areaCache = new Map();
    constructor(clientId, clientSecret, username, password, storeId = "", baseUrl = "https://api-hermes.pathao.com") {
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.username = username;
        this.password = password;
        this.storeId = storeId || process.env.PATHAO_STORE_ID || "";
        this.baseUrl = baseUrl || "https://api-hermes.pathao.com";
    }
    isConfigured() {
        return Boolean(this.clientId && this.clientSecret);
    }
    tokenCacheKey() {
        return `${this.baseUrl}|${this.clientId}|${this.username}`;
    }
    invalidateAuthToken() {
        this.accessToken = null;
        this.tokenExpiresAt = 0;
        PathaoAdapter.sharedTokens.delete(this.tokenCacheKey());
    }
    async getAuthToken(forceRefresh = false) {
        const now = Date.now();
        const key = this.tokenCacheKey();
        if (!forceRefresh) {
            if (this.accessToken && this.tokenExpiresAt > now + 60000) {
                return this.accessToken;
            }
            const shared = PathaoAdapter.sharedTokens.get(key);
            if (shared && shared.expiresAt > now + 60000) {
                this.accessToken = shared.token;
                this.tokenExpiresAt = shared.expiresAt;
                return shared.token;
            }
        }
        else {
            this.invalidateAuthToken();
        }
        const existing = PathaoAdapter.inflightTokens.get(key);
        if (existing)
            return existing;
        const reqPromise = (async () => {
            try {
                const response = await axios.post(`${this.baseUrl}/aladdin/api/v1/issue-token`, {
                    client_id: this.clientId,
                    client_secret: this.clientSecret,
                    username: this.username,
                    password: this.password,
                    grant_type: "password",
                }, { timeout: 12000, maxRedirects: 0 });
                const token = String(response.data?.access_token || "");
                if (!token)
                    throw new Error("Pathao issue-token returned empty access_token");
                const expiresAt = Date.now() + Math.max(300, Number(response.data?.expires_in || 3600)) * 1000;
                this.accessToken = token;
                this.tokenExpiresAt = expiresAt;
                PathaoAdapter.sharedTokens.set(key, { token, expiresAt });
                return token;
            }
            finally {
                PathaoAdapter.inflightTokens.delete(key);
            }
        })();
        PathaoAdapter.inflightTokens.set(key, reqPromise);
        return reqPromise;
    }
    async getClient(forceRefresh = false) {
        const token = await this.getAuthToken(forceRefresh);
        return axios.create({
            baseURL: this.baseUrl,
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
            },
            timeout: 12000,
            maxRedirects: 0,
        });
    }
    /**
     * Dynamically resolve merchant store_id from Pathao portal if missing or default
     */
    async resolveStoreId() {
        if (this.storeId && Number(this.storeId) > 1) {
            return Number(this.storeId);
        }
        try {
            const client = await this.getClient();
            const res = await client.get("/aladdin/api/v1/stores");
            const stores = res.data?.data?.data || [];
            const activeStore = stores.find((s) => s.is_active) || stores[0];
            if (activeStore && activeStore.store_id) {
                this.storeId = String(activeStore.store_id);
                return Number(activeStore.store_id);
            }
        }
        catch (err) {
            console.warn("Pathao store resolution notice:", err.message);
        }
        return Number(this.storeId) || 0; // Aura Merchant registered store id
    }
    /**
     * DeepMind Intelligent Spatial Hierarchy Resolver for Pathao
     * Eliminates 422 Unprocessable Entity by matching address tokens against live Pathao geo catalog
     */
    async resolveLocation(address, req) {
        const client = await this.getClient();
        if (req?.delivery_area_id && typeof req.delivery_area_id === "number") {
            return { cityId: 1, zoneId: Number(req.delivery_area_id) };
        }
        const addrLower = (address || "").toLowerCase();
        // 1. Resolve City
        let cityId = 1; // Default Dhaka city ID
        try {
            if (!this.cityCache) {
                const cRes = await client.get("/aladdin/api/v1/countries/1/city-list");
                this.cityCache = cRes.data?.data?.data || [];
            }
            for (const c of this.cityCache || []) {
                const cName = String(c.city_name || "").toLowerCase().trim();
                if (cName && cName !== "dhaka" && addrLower.includes(cName)) {
                    cityId = c.city_id;
                    break;
                }
            }
        }
        catch (err) {
            cityId = 1;
        }
        // 2. Resolve Zone for City
        let zoneId = cityId === 1 ? 62 : 1; // Default 62 (Dhanmondi, Dhaka)
        try {
            if (!this.zoneCache.has(cityId)) {
                const zRes = await client.get(`/aladdin/api/v1/cities/${cityId}/zone-list`);
                const zones = zRes.data?.data?.data || [];
                this.zoneCache.set(cityId, zones);
            }
            const zones = this.zoneCache.get(cityId) || [];
            const sortedZones = [...zones].sort((a, b) => b.zone_name.length - a.zone_name.length);
            const cleanAddrNoCity = addrLower
                .replace(/bangladesh|dhaka/gi, " ")
                .replace(/[,.-]/g, " ")
                .split(/\s+/)
                .filter(Boolean)
                .join(" ");
            let matchedZone = null;
            for (const z of sortedZones) {
                const zName = z.zone_name.toLowerCase().trim();
                if (zName === "dhaka" || zName === "dhaka city")
                    continue;
                if (cleanAddrNoCity.includes(zName)) {
                    matchedZone = z;
                    break;
                }
            }
            if (!matchedZone) {
                for (const z of sortedZones) {
                    const words = z.zone_name
                        .toLowerCase()
                        .split(/\s+/)
                        .filter((w) => w.length >= 4 && !["road", "block", "sector", "area"].includes(w));
                    if (words.some((w) => cleanAddrNoCity.includes(w))) {
                        matchedZone = z;
                        break;
                    }
                }
            }
            if (matchedZone) {
                zoneId = matchedZone.zone_id;
            }
            else if (zones.length > 0) {
                // Safe fallback zone for that city
                zoneId = zones[0].zone_id;
            }
        }
        catch (err) {
            console.warn("Pathao zone resolution notice:", err.message);
        }
        // 3. Resolve Area for Zone
        let areaId = undefined;
        try {
            if (!this.areaCache.has(zoneId)) {
                const aRes = await client.get(`/aladdin/api/v1/zones/${zoneId}/area-list`);
                const areas = aRes.data?.data?.data || [];
                this.areaCache.set(zoneId, areas);
            }
            const areas = this.areaCache.get(zoneId) || [];
            if (areas.length > 0) {
                for (const a of areas) {
                    const aName = a.area_name.toLowerCase().trim();
                    if (aName.length >= 4 && addrLower.includes(aName)) {
                        areaId = a.area_id;
                        break;
                    }
                }
                if (!areaId) {
                    areaId = areas[0].area_id;
                }
            }
        }
        catch (err) {
            // Area is optional in Pathao
        }
        return { cityId, zoneId, areaId };
    }
    async createParcel(req) {
        if (!this.isConfigured()) {
            throw new Error("Pathao credentials are not configured.");
        }
        const client = await this.getClient();
        const resolvedStoreId = await this.resolveStoreId();
        const { cityId, zoneId, areaId } = await this.resolveLocation(req.recipient_address, req);
        const cleanPhone = req.recipient_phone.replace(/\D/g, "");
        const formattedPhone = cleanPhone.length > 11 ? cleanPhone.slice(-11) : cleanPhone;
        const payload = {
            store_id: resolvedStoreId,
            merchant_order_id: req.invoice,
            recipient_name: (req.recipient_name || "Customer").trim().slice(0, 100),
            recipient_phone: formattedPhone,
            recipient_address: (req.recipient_address || "").trim().slice(0, 220),
            delivery_type: 48, // 48 for Normal Delivery, 12 for On Demand Delivery
            item_type: 2, // 1 for Document, 2 for Parcel
            special_instruction: (req.note || "Aura AI automated dispatch").slice(0, 250),
            item_quantity: 1,
            item_weight: Math.max(0.5, Math.min(10, Number(req.item_weight || 0.5))),
            amount_to_collect: Math.round(Number(req.cod_amount || 0)),
            item_description: (req.item_type || "Standard parcel").slice(0, 250),
        };
        // Pathao docs: "do not send a null value. If not included in the request payload,
        // then our system will populate it automatically based on recipient_address"
        if (cityId && zoneId && zoneId > 1) {
            payload.recipient_city = Number(cityId);
            payload.recipient_zone = Number(zoneId);
            if (areaId && areaId > 1) {
                payload.recipient_area = Number(areaId);
            }
        }
        const response = await client.post("/aladdin/api/v1/orders", payload);
        const data = response.data.data;
        return {
            success: true,
            courier: "pathao",
            tracking_code: data.consignment_id,
            consignment_id: data.consignment_id,
            invoice: req.invoice,
            status: data.order_status || "Pending",
            cod_amount: req.cod_amount,
            delivery_fee: data.delivery_fee,
            created_at: new Date().toISOString(),
            raw_response: response.data,
        };
    }
    async trackParcel(trackingCode) {
        if (!this.isConfigured()) {
            throw new McpToolError({
                code: "COURIER_NOT_CONFIGURED",
                message: "Pathao credentials are not configured.",
                courier: "pathao",
            });
        }
        try {
            const client = await this.getClient();
            const response = await withGetRetry(() => client.get(`/aladdin/api/v1/orders/${encodeURIComponent(trackingCode)}/info`));
            const data = response.data?.data || {};
            return {
                success: true,
                courier: "pathao",
                tracking_code: trackingCode,
                status: data.order_status || data.order_status_slug || "unknown",
                updated_at: data.updated_at || new Date().toISOString(),
                raw_response: response.data,
            };
        }
        catch (err) {
            const status = err?.response?.status;
            if (status === 404 || status === 400 || status === 422) {
                throw new McpToolError({
                    code: "CONSIGNMENT_NOT_FOUND",
                    message: `Consignment '${trackingCode}' was not found in Pathao.`,
                    retryable: false,
                    courier: "pathao",
                });
            }
            throw err;
        }
    }
    /**
     * Pathao does not expose a live wallet balance API endpoint (T3).
     * Returns amount_bdt: null, current_balance: null, status: UNSUPPORTED_BY_PROVIDER.
     */
    async getBalance() {
        return {
            success: true,
            courier: "pathao",
            amount_bdt: null,
            pending_bdt: null,
            current_balance: null,
            status: "UNSUPPORTED_BY_PROVIDER",
            hint: "Use Pathao merchant portal",
        };
    }
    /**
     * 100% Real Live Pathao Nationwide Customer Delivery Success API
     * Endpoint: POST /aladdin/api/v1/user/success
     */
    async fraudCheck(phone) {
        if (!this.isConfigured()) {
            throw new McpToolError({
                code: "COURIER_NOT_CONFIGURED",
                message: "Pathao credentials are not configured.",
                courier: "pathao",
            });
        }
        const cleanPhone = phone.replace(/\D/g, "").replace(/^88/, "");
        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const client = await this.getClient(attempt > 0);
                const response = await client.post("/aladdin/api/v1/user/success", { phone: cleanPhone });
                return response.data;
            }
            catch (err) {
                lastErr = err;
                const status = Number(err?.response?.status || 0);
                const isAuth = status === 401 || status === 403;
                const isTransient = isAuth || status === 429 || status >= 500 || !status;
                if (isAuth)
                    this.invalidateAuthToken();
                if (attempt === 0 && isTransient) {
                    await new Promise((r) => setTimeout(r, isAuth ? 150 : 450));
                    continue;
                }
                throw err;
            }
        }
        throw lastErr;
    }
    async getLocations(cityName) {
        const client = await this.getClient();
        const response = await client.get("/aladdin/api/v1/cities");
        const cities = response.data.data.data || [];
        return {
            success: true,
            courier: "pathao",
            locations: cities.map((c) => ({
                city_id: c.city_id,
                city_name: c.city_name,
            })),
        };
    }
    /**
     * Authentic Upstream Pathao Cancellation
     * Endpoint: POST /aladdin/api/v1/orders/{consignment_id}/cancel
     */
    async cancelParcel(consignmentId, reason) {
        if (!this.isConfigured()) {
            throw new McpToolError({
                code: "COURIER_NOT_CONFIGURED",
                message: "Pathao credentials are not configured.",
                courier: "pathao",
            });
        }
        try {
            const client = await this.getClient();
            const response = await client.post(`/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/cancel`, { reason: reason || "Cancelled by merchant via Aura Courier MCP" });
            return {
                success: true,
                courier: "pathao",
                consignment_id: consignmentId,
                message: response.data?.message || "Parcel successfully cancelled in Pathao Courier.",
                raw_response: response.data,
            };
        }
        catch (err) {
            const msg = err.response?.data?.message || err.message;
            throw new McpToolError({
                code: "COURIER_UPSTREAM_ERROR",
                message: `Pathao cancellation failed: ${msg}`,
                courier: "pathao",
                retryable: false,
            });
        }
    }
}
