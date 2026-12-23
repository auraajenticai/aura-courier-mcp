import axios from "axios";
// Session / token caches (45m TTL) to avoid upstream auth rate limits
const steadfastWebCookieCache = new Map();
const redxWebTokenCache = new Map();
const paperflyWebTokenCache = new Map();
function pct(delivered, total) {
    if (total <= 0)
        return null;
    return Math.round((delivered / total) * 1000) / 10;
}
// A courier lookup that failed right now (search limit, timeout, auth) is shown as unavailable with the
// real reason. It is never shown as "no record", and Aura's own parcel ledger is never relabelled as that
// courier's nationwide data (the ledger is reported separately by the caller, so that double-counted).
function lookupFailureNote(courierName, err) {
    if (err instanceof LoginRefused)
        return `${err.message} — not counted`;
    const status = Number(err?.response?.status ?? err?.status ?? err?.details?.status ?? 0);
    const body = err?.response?.data;
    const upstreamMsg = String((body && (body.error || body.message)) || err?.message || "").slice(0, 120);
    // The courier's own words, when it sent some (not axios' generic "Request failed with status code N").
    const ownWords = body && (body.error || body.message) ? String(body.error || body.message).trim().slice(0, 90) : "";
    // A fixed search quota on the merchant account (Steadfast: "maximum allowed searches", limit 22).
    if (/maximum allowed searches|quota/i.test(upstreamMsg)) {
        const used = body && body.current != null && body.limit != null ? ` (${body.current}/${body.limit})` : "";
        return `${courierName} account's search quota is used up${used} — not counted`;
    }
    // A short-window rate limit (Pathao: 429 "Too Many Requests"); no daily cap, it clears within minutes.
    if (status === 429 || /rate limit|too many/i.test(upstreamMsg)) {
        return `${courierName} got too many requests at once — not counted, try again in a minute`;
    }
    if (/timeout|ETIMEDOUT|ECONNABORTED|aborted/i.test(upstreamMsg))
        return `${courierName} did not answer in time — not counted`;
    if (status === 401 || status === 403) {
        return ownWords
            ? `${courierName} refused the check (HTTP ${status}): "${ownWords}" — not counted`
            : `${courierName} refused the check (HTTP ${status}) — not counted`;
    }
    return `${courierName} lookup failed just now${status ? ` (HTTP ${status})` : ""} — not counted`;
}
/** The merchant panel refused the saved login: say so, so the shop knows what to fix. */
class LoginRefused extends Error {
    constructor(courierName) {
        super(`${courierName} login refused — check the saved ${courierName} username/phone and password`);
    }
}
/** 01XXXXXXXXX from any way a Bangladeshi number is typed: +88, 88, 0088, spaces, Bangla digits, or without the first 0. */
export function toLocalPhone(input) {
    const digits = String(input ?? "")
        .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
        .replace(/\D/g, "")
        .replace(/^00/, "");
    if (/^8801\d{9}$/.test(digits))
        return digits.slice(2);
    if (/^1[3-9]\d{8}$/.test(digits))
        return `0${digits}`;
    return digits;
}
function unavailableRow(courier, courierName, note) {
    return { courier, courier_name: courierName, status: "UPSTREAM_UNAVAILABLE", total_parcels: null, total_delivered: null, total_cancelled: null, success_rate: null, note };
}
export class FraudRiskEngine {
    static async checkSteadfastWeb(cleanPhone, email, password) {
        const cacheKey = email.trim().toLowerCase();
        const now = Date.now();
        let cookieHeader = steadfastWebCookieCache.get(cacheKey)?.expiresAt && steadfastWebCookieCache.get(cacheKey).expiresAt > now
            ? steadfastWebCookieCache.get(cacheKey).cookieHeader
            : "";
        if (!cookieHeader) {
            const loginGet = await axios.get("https://steadfast.com.bd/login", {
                timeout: 6000,
                maxRedirects: 0,
                validateStatus: () => true,
                headers: { "User-Agent": "Mozilla/5.0" },
            });
            const html = String(loginGet.data || "");
            const m = html.match(/name="_token"\s+value="([^"]+)"/);
            if (!m)
                return null;
            const initCookies = (loginGet.headers["set-cookie"] || []).map((c) => c.split(";")[0]).join("; ");
            const body = new URLSearchParams({ _token: m[1], email: email.trim(), password }).toString();
            const loginPost = await axios.post("https://steadfast.com.bd/login", body, {
                timeout: 6000,
                maxRedirects: 0,
                validateStatus: () => true,
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                    Cookie: initCookies,
                    "User-Agent": "Mozilla/5.0",
                },
            });
            if (loginPost.status !== 302 && loginPost.status !== 200)
                return null;
            const postCookies = (loginPost.headers["set-cookie"] || []).map((c) => c.split(";")[0]);
            if (!postCookies.length)
                return null;
            cookieHeader = postCookies.join("; ");
            steadfastWebCookieCache.set(cacheKey, { cookieHeader, expiresAt: now + 45 * 60 * 1000 });
        }
        const checkRes = await axios.get(`https://steadfast.com.bd/user/frauds/check/${encodeURIComponent(cleanPhone)}`, {
            timeout: 6000,
            maxRedirects: 0,
            validateStatus: () => true,
            headers: {
                Cookie: cookieHeader,
                Accept: "application/json",
                "User-Agent": "Mozilla/5.0",
            },
        });
        if (checkRes.status !== 200 || typeof checkRes.data !== "object" || checkRes.data === null) {
            steadfastWebCookieCache.delete(cacheKey);
            return null;
        }
        const delivered = Number(checkRes.data.total_delivered ?? 0);
        const cancelled = Number(checkRes.data.total_cancelled ?? 0);
        const total = Number(checkRes.data.total_parcels ?? delivered + cancelled);
        return { total, delivered, cancelled };
    }
    static async checkRedxNationwide(cleanPhone, loginPhone, password) {
        const normLogin = loginPhone.replace(/\D/g, "").replace(/^88/, "");
        if (!/^01[3-9]\d{8}$/.test(normLogin) || !password)
            return null;
        const cacheKey = normLogin;
        const now = Date.now();
        let accessToken = redxWebTokenCache.get(cacheKey)?.expiresAt && redxWebTokenCache.get(cacheKey).expiresAt > now
            ? redxWebTokenCache.get(cacheKey).token
            : "";
        if (!accessToken) {
            const loginRes = await axios.post("https://api.redx.com.bd/v4/auth/login", { phone: `88${normLogin}`, password }, {
                timeout: 6000,
                maxRedirects: 0,
                validateStatus: () => true,
                headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
            });
            accessToken = String(loginRes.data?.data?.accessToken || "").trim();
            if (loginRes.status === 401 || loginRes.status === 403)
                throw new LoginRefused("RedX");
            if (loginRes.status !== 200 || !accessToken)
                return null;
            redxWebTokenCache.set(cacheKey, { token: accessToken, expiresAt: now + 45 * 60 * 1000 });
        }
        // CRITICAL ZERO-MOCK INVARIANT: Only accept HTTP 200 (HTTP 400 returns RedX's static demo object)
        const statsRes = await axios.get(`https://redx.com.bd/api/redx_se/admin/parcel/customer-success-return-rate?phoneNumber=88${encodeURIComponent(cleanPhone)}`, {
            timeout: 6000,
            maxRedirects: 0,
            validateStatus: () => true,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: "application/json",
                "User-Agent": "Mozilla/5.0",
            },
        });
        if (statsRes.status === 401) {
            redxWebTokenCache.delete(cacheKey);
            return null;
        }
        if (statsRes.status !== 200 || !statsRes.data?.data)
            return null;
        const total = Number(statsRes.data.data.totalParcels ?? 0);
        const delivered = Number(statsRes.data.data.deliveredParcels ?? 0);
        const cancelled = Math.max(0, total - delivered);
        return { total, delivered, cancelled };
    }
    static async checkPaperflySmartCheck(cleanPhone, username, password) {
        const now = Date.now();
        const cacheKey = username.trim();
        let token = paperflyWebTokenCache.get(cacheKey)?.expiresAt && paperflyWebTokenCache.get(cacheKey).expiresAt > now
            ? paperflyWebTokenCache.get(cacheKey).token
            : "";
        if (!token) {
            const loginRes = await axios.post("https://go-app.paperfly.com.bd/merchant/api/react/authentication/login_using_password.php", { username: username.trim(), password }, { timeout: 6000, maxRedirects: 0, validateStatus: () => true });
            token = String(loginRes.data?.token || "").trim();
            if (/wrong username or password/i.test(JSON.stringify(loginRes.data ?? ""))) {
                return { status: "UPSTREAM_UNAVAILABLE", total: null, delivered: null, cancelled: null, note: new LoginRefused("Paperfly").message };
            }
            if (loginRes.status !== 200 || !token) {
                return { status: "UPSTREAM_UNAVAILABLE", total: null, delivered: null, cancelled: null, note: "Paperfly auth unavailable" };
            }
            paperflyWebTokenCache.set(cacheKey, { token, expiresAt: now + 45 * 60 * 1000 });
        }
        const res = await axios.post("https://go-app.paperfly.com.bd/merchant/api/react/smart-check/list.php", { search_text: cleanPhone, limit: 50, page: 1 }, {
            timeout: 6000,
            maxRedirects: 0,
            validateStatus: () => true,
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        });
        if (res.status !== 200 || typeof res.data !== "object" || res.data === null) {
            return { status: "UPSTREAM_UNAVAILABLE", total: null, delivered: null, cancelled: null, note: `Paperfly Smart-Check server HTTP ${res.status}` };
        }
        const records = Array.isArray(res.data.records) ? res.data.records : [];
        const total = Number(res.data.totalRecords ?? records.length);
        let delivered = 0;
        let cancelled = 0;
        for (const r of records) {
            const st = String(r?.status || "").toLowerCase();
            if (st.includes("deliver") || st.includes("success"))
                delivered++;
            else if (st.includes("return") || st.includes("cancel") || st.includes("fail") || st.includes("close"))
                cancelled++;
        }
        return { status: "LIVE", total, delivered, cancelled };
    }
    /**
     * Carrybee nationwide fraud-report count — the same lookup the Carrybee merchant panel's
     * "Fraud Checker" uses: POST api-merchant.carrybee.com/api/v2/login {phone:"+88…", password} -> data.accessToken,
     * then GET api-merchant.carrybee.com/api/v2/fraud-check/{phone} -> data.count (how many merchants reported this number).
     * Carrybee does NOT expose delivered/cancelled totals here, so this never feeds the parcel totals.
     * Needs CARRYBEE_MERCHANT_PHONE / CARRYBEE_MERCHANT_PASSWORD. Returns null on any failure — never a guess.
     */
    static async checkCarrybeeFraudReports(cleanPhone, loginPhone, password) {
        const normLogin = loginPhone.replace(/\D/g, "").replace(/^88/, "");
        if (!/^01[3-9]\d{8}$/.test(normLogin) || !password)
            return null;
        const cacheKey = "cb:" + normLogin;
        const now = Date.now();
        const cached = redxWebTokenCache.get(cacheKey);
        let accessToken = cached && cached.expiresAt > now ? cached.token : "";
        if (!accessToken) {
            const loginRes = await axios.post("https://api-merchant.carrybee.com/api/v2/login", { phone: `+88${normLogin}`, password }, { timeout: 8000, maxRedirects: 0, validateStatus: () => true, headers: { Accept: "application/json", "Content-Type": "application/json" } });
            accessToken = String(loginRes.data?.data?.accessToken || "").trim();
            if (loginRes.status !== 200 || !accessToken)
                return null;
            redxWebTokenCache.set(cacheKey, { token: accessToken, expiresAt: now + 45 * 60 * 1000 });
        }
        const res = await axios.get(`https://api-merchant.carrybee.com/api/v2/fraud-check/${encodeURIComponent(cleanPhone)}`, { timeout: 8000, maxRedirects: 0, validateStatus: () => true, headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } });
        if (res.status === 401) {
            redxWebTokenCache.delete(cacheKey);
            return null;
        }
        const count = Number(res.data?.data?.count);
        if (res.status !== 200 || res.data?.error || !Number.isFinite(count))
            return null;
        return { reports: Math.max(0, Math.floor(count)) };
    }
    /**
     * Real-Time Official 5-Courier Fraud & Delivery Risk Evaluation (v2.7.7)
     * Executes parallel live lookups across Aura Courier MCP's 5 official carriers:
     * Steadfast, Pathao, RedX, Paperfly and Carrybee (plus verified PostgreSQL consignment history).
     * Strictly Zero Mock Data: non-queried or zero-record carrier APIs return `null` counts with clean SaaS status.
     */
    static async evaluateRisk(phoneNumber, steadfastAdapter, pathaoAdapter, config, dbPool) {
        const res = await FraudRiskEngine.evaluateRiskCore(phoneNumber, steadfastAdapter, pathaoAdapter, config, dbPool);
        return FraudRiskEngine.applyCarrybeeFraudReports(res);
    }
    /** Carrybee fraud reports are a separate signal (merchant reports, not parcel totals): escalate + warn, never fake totals. */
    static applyCarrybeeFraudReports(res) {
        const cb = (res.courier_breakdown || []).find((b) => b.courier === "carrybee" && b.status === "LIVE");
        const n = Number(cb?.fraud_reports || 0);
        if (!cb || n <= 0 || res.risk_level === "INVALID_NUMBER")
            return res;
        const order = ["NO_HISTORY", "NEW_BUYER", "LOW", "MEDIUM", "MODERATE", "HIGH", "CRITICAL"];
        const floor = n >= 3 ? "HIGH" : "MEDIUM";
        const risk_level = order.indexOf(res.risk_level) < order.indexOf(floor) ? floor : res.risk_level;
        const warn = `⚠️ Carrybee-তে ${n} জন মার্চেন্ট এই নম্বরকে ফ্রড হিসেবে রিপোর্ট করেছে — অগ্রিম/ফোন কনফার্ম ছাড়া COD পাঠাবেন না। | ⚠️ ${n} merchant fraud report(s) on Carrybee — take advance payment or confirm by call before COD. `;
        return { ...res, risk_level, recommendation: warn + res.recommendation, data_sources: [...(res.data_sources || []), "carrybee_fraud_reports"] };
    }
    static async evaluateRiskCore(phoneNumber, steadfastAdapter, pathaoAdapter, config, dbPool) {
        // Every courier gets the number in the form it wants: Pathao, Steadfast, Paperfly and Carrybee take 01…,
        // the RedX lookup adds 88 itself. So +88 or no +88, all couriers are asked together.
        const cleanPhone = toLocalPhone(phoneNumber);
        const isValidBDOperator = /^01[3-9]\d{8}$/.test(cleanPhone);
        if (!isValidBDOperator) {
            return {
                phone: phoneNumber,
                risk_level: "INVALID_NUMBER",
                delivery_success_rate: null,
                total_parcels: 0,
                total_delivered: 0,
                total_cancelled: 0,
                cancellation_rate: null,
                is_verified_buyer: false,
                recommendation: "🇧🇩 ভুল বা অকার্যকর বাংলাদেশি মোবাইল নম্বর। ম্যানুয়াল ভেরিফিকেশন ছাড়া পার্সেল বুক করবেন না। | 🇬🇧 Invalid Bangladesh mobile number (11 digits starting with 013–019 required). Do not dispatch without manual verification.",
                carrier_source: "prefix_validator",
                carrier_verified: false,
                data_sources: ["prefix_validator"],
                sample_size: 0,
                courier_breakdown: [],
                coverage_note: "Validated against BTRC 11-digit mobile operator prefix rules (013–019).",
            };
        }
        const breakdown = [];
        const dataSources = [];
        let verifiedByCarrier = false;
        let customerRating;
        // Aura's own parcel ledger (courier_parcels) is NOT mixed into a courier's row any more: callers report it
        // separately (CRM "Aura Merchant Network"), and relabelling it as e.g. Pathao double-counted the same parcel.
        void dbPool;
        // Run Aura Courier MCP's 5 Official Bangladesh Couriers in parallel (Steadfast, Pathao, RedX, Paperfly, Carrybee)
        const [ptTask, sfTask, rxTask, pfTask, cbTask] = await Promise.allSettled([
            // 1. Pathao Courier (Nationwide Aladdin / Merchant user/success DB)
            (async () => {
                if (pathaoAdapter && pathaoAdapter.isConfigured()) {
                    try {
                        const ptRes = await pathaoAdapter.fraudCheck(cleanPhone);
                        const ptData = ptRes?.data || ptRes || {};
                        const cust = ptData.customer || {};
                        const ptTotal = Number(cust.total_delivery ?? ptData.total_parcels ?? 0);
                        const ptDelivered = Number(cust.successful_delivery ?? ptData.total_delivered ?? 0);
                        const ptCancelled = Number(ptData.total_cancelled ?? Math.max(0, ptTotal - ptDelivered));
                        if (ptData.customer_rating) {
                            customerRating = String(ptData.customer_rating);
                        }
                        return {
                            courier: "pathao",
                            courier_name: "Pathao Courier",
                            status: "LIVE",
                            total_parcels: ptTotal,
                            total_delivered: ptDelivered,
                            total_cancelled: ptCancelled,
                            success_rate: pct(ptDelivered, ptTotal),
                            note: ptData.customer_rating ? `Rating: ${ptData.customer_rating}` : undefined,
                        };
                    }
                    catch (err) {
                        return unavailableRow("pathao", "Pathao Courier", lookupFailureNote("Pathao", err));
                    }
                }
                return {
                    courier: "pathao",
                    courier_name: "Pathao Courier",
                    status: "NOT_CONNECTED",
                    total_parcels: null,
                    total_delivered: null,
                    total_cancelled: null,
                    success_rate: null,
                    note: "Not configured",
                };
            })(),
            // 2. Steadfast Courier (Packzy API -> optional Web fallback -> verified DB ledger)
            (async () => {
                if (steadfastAdapter && steadfastAdapter.isConfigured()) {
                    try {
                        const sfData = await steadfastAdapter.fraudCheck(cleanPhone);
                        if (sfData && sfData.source === "score") {
                            // Steadfast now gives ratios + a volume band, not counts. The band's lower bound
                            // ("10+" -> 10) is the parcel count we can stand behind; delivered/cancelled are that
                            // count times Steadfast's own ratios (rounded) and the note says so.
                            const vol = parseInt(String(sfData.volume_range ?? "").replace(/[^0-9]/g, ""), 10);
                            const dr = Number(sfData.delivery_ratio);
                            const cr = Number(sfData.cancellation_ratio);
                            if (!Number.isFinite(vol) || vol <= 0 || !Number.isFinite(dr)) {
                                return {
                                    courier: "steadfast",
                                    courier_name: "Steadfast Courier",
                                    status: "LIVE",
                                    total_parcels: 0,
                                    total_delivered: 0,
                                    total_cancelled: 0,
                                    success_rate: null,
                                    note: "No prior Steadfast record (score API)",
                                };
                            }
                            const estDelivered = Math.round((vol * dr) / 100);
                            const estCancelled = Number.isFinite(cr) ? Math.round((vol * cr) / 100) : Math.max(0, vol - estDelivered);
                            const reports = Number(sfData.total_reports || 0);
                            return {
                                courier: "steadfast",
                                courier_name: "Steadfast Courier",
                                status: "LIVE",
                                total_parcels: vol,
                                total_delivered: estDelivered,
                                total_cancelled: estCancelled,
                                success_rate: Math.round(dr),
                                note: `Steadfast score API: delivered ${dr}%, cancelled ${Number.isFinite(cr) ? cr : "?"}%, volume ${sfData.volume_range}` +
                                    (reports > 0 ? `, ${reports} merchant fraud report(s)` : "") +
                                    " — counts estimated from the volume band",
                            };
                        }
                        const sfTotal = Number(sfData?.total_parcels ?? sfData?.data?.total_parcels ?? 0);
                        const sfDelivered = Number(sfData?.total_delivered ?? sfData?.data?.total_delivered ?? 0);
                        const sfCancelled = Number(sfData?.total_cancelled ?? sfData?.data?.total_cancelled ?? 0);
                        return {
                            courier: "steadfast",
                            courier_name: "Steadfast Courier",
                            status: "LIVE",
                            total_parcels: sfTotal,
                            total_delivered: sfDelivered,
                            total_cancelled: sfCancelled,
                            success_rate: pct(sfDelivered, sfTotal),
                        };
                    }
                    catch (sfErr) {
                        const sfEmail = config?.steadfast?.email || "";
                        const sfPass = config?.steadfast?.password || "";
                        if (sfEmail && sfPass) {
                            const webRes = await FraudRiskEngine.checkSteadfastWeb(cleanPhone, sfEmail, sfPass).catch(() => null);
                            if (webRes) {
                                return {
                                    courier: "steadfast",
                                    courier_name: "Steadfast Courier",
                                    status: "LIVE",
                                    total_parcels: webRes.total,
                                    total_delivered: webRes.delivered,
                                    total_cancelled: webRes.cancelled,
                                    success_rate: pct(webRes.delivered, webRes.total),
                                };
                            }
                        }
                        return unavailableRow("steadfast", "Steadfast Courier", lookupFailureNote("Steadfast", sfErr));
                    }
                }
                return {
                    courier: "steadfast",
                    courier_name: "Steadfast Courier",
                    status: "NOT_CONNECTED",
                    total_parcels: null,
                    total_delivered: null,
                    total_cancelled: null,
                    success_rate: null,
                    note: "Not configured",
                };
            })(),
            // 3. RedX Delivery (OpenAPI + verified consignment history)
            (async () => {
                const rxPhone = config?.redx?.phone || "";
                const rxPass = config?.redx?.password || "";
                if (rxPhone && rxPass) {
                    let rxErr = null;
                    const rxRes = await FraudRiskEngine.checkRedxNationwide(cleanPhone, rxPhone, rxPass).catch((e) => { rxErr = e; return null; });
                    if (rxRes) {
                        return {
                            courier: "redx",
                            courier_name: "RedX Delivery",
                            status: "LIVE",
                            total_parcels: rxRes.total,
                            total_delivered: rxRes.delivered,
                            total_cancelled: rxRes.cancelled,
                            success_rate: pct(rxRes.delivered, rxRes.total),
                        };
                    }
                    // logins given but no answer (login refused / HTTP error / timeout) -> unavailable, never "no record"
                    return unavailableRow("redx", "RedX Delivery", rxErr ? lookupFailureNote("RedX", rxErr) : "RedX lookup failed just now — not counted");
                }
                if (config?.redx?.enabled) {
                    return {
                        courier: "redx",
                        courier_name: "RedX Delivery",
                        status: "API_CONNECTED",
                        total_parcels: null,
                        total_delivered: null,
                        total_cancelled: null,
                        success_rate: null,
                        note: "RedX history lookup not set up (no RedX login) — not queried",
                    };
                }
                return {
                    courier: "redx",
                    courier_name: "RedX Delivery",
                    status: "NOT_CONNECTED",
                    total_parcels: null,
                    total_delivered: null,
                    total_cancelled: null,
                    success_rate: null,
                    note: "Not configured",
                };
            })(),
            // 4. Paperfly Go (Merchant API + Smart-Check + verified consignment history)
            (async () => {
                const pfUser = config?.paperfly?.username || "";
                const pfPass = config?.paperfly?.password || "";
                if (pfUser && pfPass) {
                    const pfRes = await FraudRiskEngine.checkPaperflySmartCheck(cleanPhone, pfUser, pfPass).catch(() => null);
                    if (pfRes && pfRes.status === "LIVE" && pfRes.total !== null) {
                        return {
                            courier: "paperfly",
                            courier_name: "Paperfly Go",
                            status: "LIVE",
                            total_parcels: pfRes.total,
                            total_delivered: pfRes.delivered,
                            total_cancelled: pfRes.cancelled,
                            success_rate: pfRes.delivered != null ? pct(pfRes.delivered, pfRes.total) : null,
                        };
                    }
                    if (!pfRes || pfRes.status === "UPSTREAM_UNAVAILABLE") {
                        return unavailableRow("paperfly", "Paperfly Go", `${(pfRes && pfRes.note) || "Paperfly lookup failed just now"} — not counted`);
                    }
                }
                if (config?.paperfly?.enabled) {
                    return {
                        courier: "paperfly",
                        courier_name: "Paperfly Go",
                        status: "API_CONNECTED",
                        total_parcels: null,
                        total_delivered: null,
                        total_cancelled: null,
                        success_rate: null,
                        note: "Paperfly history lookup not set up (no Paperfly login) — not queried",
                    };
                }
                return {
                    courier: "paperfly",
                    courier_name: "Paperfly Go",
                    status: "NOT_CONNECTED",
                    total_parcels: null,
                    total_delivered: null,
                    total_cancelled: null,
                    success_rate: null,
                    note: "Not configured",
                };
            })(),
            // 5. Carrybee Express (merchant-panel nationwide fraud-report count)
            (async () => {
                const cbPhone = config?.carrybee?.merchantPhone || "";
                const cbPass = config?.carrybee?.merchantPassword || "";
                if (cbPhone && cbPass) {
                    let cbErr = null;
                    const cbRes = await FraudRiskEngine.checkCarrybeeFraudReports(cleanPhone, cbPhone, cbPass).catch((e) => { cbErr = e; return null; });
                    if (cbRes) {
                        return {
                            courier: "carrybee",
                            courier_name: "Carrybee Express",
                            status: "LIVE",
                            total_parcels: null,
                            total_delivered: null,
                            total_cancelled: null,
                            success_rate: null,
                            fraud_reports: cbRes.reports,
                            note: cbRes.reports > 0
                                ? `${cbRes.reports} merchant fraud report(s) on Carrybee (Carrybee shares report counts, not parcel totals)`
                                : "No merchant fraud reports on Carrybee (Carrybee shares report counts, not parcel totals)",
                        };
                    }
                    return unavailableRow("carrybee", "Carrybee Express", cbErr ? lookupFailureNote("Carrybee", cbErr) : "Carrybee fraud lookup failed just now — not counted");
                }
                if (config?.carrybee?.enabled) {
                    return {
                        courier: "carrybee",
                        courier_name: "Carrybee Express",
                        status: "API_CONNECTED",
                        total_parcels: null,
                        total_delivered: null,
                        total_cancelled: null,
                        success_rate: null,
                        note: "Carrybee fraud lookup not set up (no Carrybee merchant login) — not queried",
                    };
                }
                return {
                    courier: "carrybee",
                    courier_name: "Carrybee Express",
                    status: "NOT_CONNECTED",
                    total_parcels: null,
                    total_delivered: null,
                    total_cancelled: null,
                    success_rate: null,
                    note: "Not configured",
                };
            })(),
        ]);
        for (const settled of [ptTask, sfTask, rxTask, pfTask, cbTask]) {
            if (settled.status === "fulfilled" && settled.value) {
                breakdown.push(settled.value);
            }
        }
        let total = 0;
        let delivered = 0;
        let cancelled = 0;
        for (const item of breakdown) {
            if (item.status === "LIVE" && item.total_parcels !== null) {
                verifiedByCarrier = true;
                dataSources.push(`${item.courier}_nationwide`);
                total += item.total_parcels;
                delivered += item.total_delivered || 0;
                cancelled += item.total_cancelled || 0;
            }
        }
        dataSources.push("prefix_validator");
        const sourceLabel = dataSources.join("+");
        if (verifiedByCarrier) {
            if (total === 0) {
                return {
                    phone: cleanPhone,
                    risk_level: "NO_HISTORY",
                    delivery_success_rate: null,
                    total_parcels: 0,
                    total_delivered: 0,
                    total_cancelled: 0,
                    cancellation_rate: null,
                    is_verified_buyer: true,
                    recommendation: "🇧🇩 কুরিয়ার ডেটাবেজে পূর্বে কোনো অর্ডার বা রিটার্ন রেকর্ড নেই (নতুন ক্রেতা)। ফোনে ঠিকানা কনফার্ম করে পাঠানো যেতে পারে। | 🇬🇧 No prior delivery or return history found in queried courier databases. Confirm via phone call before COD dispatch.",
                    carrier_source: sourceLabel,
                    carrier_verified: true,
                    data_sources: dataSources,
                    sample_size: 0,
                    courier_breakdown: breakdown,
                    coverage_note: `Queried ${dataSources.filter((s) => s !== "prefix_validator").join(", ")} live databases; 0 prior consignments recorded.`,
                };
            }
            const successRatio = (delivered / total) * 100;
            const cancelRatio = (cancelled / total) * 100;
            const successRateStr = `${successRatio.toFixed(1)}%`;
            const cancelRateStr = `${cancelRatio.toFixed(1)}%`;
            const ratingNote = customerRating ? ` [Carrier Rating: ${customerRating}]` : "";
            let riskLevel = "LOW";
            let rec = "";
            if (successRatio >= 80) {
                riskLevel = "LOW";
                rec = `🇧🇩 কাস্টমার অত্যন্ত নির্ভরযোগ্য (সফল ডেলিভারি: ${delivered}/${total}টি, সাকসেস রেট: ${successRateStr})। নির্দ্বিধায় ক্যাশ অন ডেলিভারি (COD) পাঠান। | 🇬🇧 Highly reliable buyer (${delivered}/${total} delivered, ${successRateStr} success rate)${ratingNote}. Safe for immediate COD dispatch.`;
            }
            else if (successRatio >= 55) {
                riskLevel = "MEDIUM";
                rec = `🇧🇩 মাঝারি ঝুঁকি (সফল: ${delivered}টি, ক্যানসেল/রিটার্ন: ${cancelled}টি, ক্যানসেলেশন রেট: ${cancelRateStr})। পার্সেল পাঠানোর আগে কাস্টমারকে ফোন দিয়ে অর্ডার কনফার্ম করুন। | 🇬🇧 Medium risk (${delivered} delivered, ${cancelled} returned, ${cancelRateStr} return rate)${ratingNote}. Confirm order via phone call before dispatch.`;
            }
            else if (successRatio >= 25) {
                riskLevel = "HIGH";
                rec = `🇧🇩 উচ্চ ঝুঁকির ক্রেতা! পূর্ববর্তী অর্ডারের ${cancelRateStr} ক্যানসেল/রিটার্ন করেছেন (${cancelled}/${total}টি রিটার্ন)। ডেলিভারি চার্জ অগ্রিম নেওয়ার সুপারিশ করা হচ্ছে। | 🇬🇧 High fraud risk! Buyer cancelled/returned ${cancelRateStr} of past orders (${cancelled}/${total} returned)${ratingNote}. Collect advance delivery charge before shipping.`;
            }
            else {
                riskLevel = "CRITICAL";
                rec = `🇧🇩 মারাত্মক ঝুঁকির ক্রেতা! পূর্ববর্তী অর্ডারের ${cancelRateStr} রিটার্ন করেছেন (${cancelled}/${total}টি রিটার্ন)। অগ্রিম পেমেন্ট ছাড়া পার্সেল পাঠাবেন না। | 🇬🇧 Critical return risk! Buyer returned ${cancelRateStr} of past orders (${cancelled}/${total} returned)${ratingNote}. Require advance payment before dispatch.`;
            }
            // v2.7.6 safety escalations (only ever RAISE risk, never lower it):
            // (a) the carrier's own rating says fraud/risky -> trust the carrier over the raw ratio;
            // (b) placeholder numbers (01700000000, 01811111111...) are shared by thousands of fake orders;
            // (c) a very high volume means a shop/shared number, not one verifiable buyer.
            const baseLevel = riskLevel;
            const RANK = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };
            const raiseTo = (lvl) => { if (RANK[lvl] > RANK[riskLevel])
                riskLevel = lvl; };
            const ratingKey = String(customerRating || "").toLowerCase();
            const isPlaceholder = /(\d)\1{6,}$/.test(cleanPhone.slice(3));
            const warnings = [];
            if (ratingKey.includes("fraud")) {
                raiseTo("HIGH");
                warnings.push(`🇧🇩 কুরিয়ার নিজেই এই নম্বরকে "ফ্রড কাস্টমার" হিসেবে চিহ্নিত করেছে — অগ্রিম ডেলিভারি চার্জ ছাড়া পাঠাবেন না। | 🇬🇧 The carrier itself rates this number "${customerRating}" — collect advance delivery charge before dispatch.`);
            }
            else if (ratingKey.includes("risky")) {
                raiseTo("MEDIUM");
                warnings.push(`🇧🇩 কুরিয়ারের রেটিং ঝুঁকিপূর্ণ — ফোনে অর্ডার কনফার্ম করুন। | 🇬🇧 Carrier rating "${customerRating}" — confirm the order by phone.`);
            }
            if (isPlaceholder) {
                raiseTo("HIGH");
                warnings.push(`🇧🇩 এটি ডামি/প্লেসহোল্ডার নম্বরের মতো (একই সংখ্যা বারবার) — আসল নম্বর নিন। | 🇬🇧 Looks like a placeholder number (repeated digits) shared across many fake orders — ask for the real number.`);
            }
            else if (total > 1000) {
                raiseTo("MEDIUM");
                warnings.push(`🇧🇩 এই নম্বরে ${total}টি পার্সেল — সম্ভবত দোকান/শেয়ার্ড নম্বর। ফোনে কনফার্ম করুন। | 🇬🇧 ${total} parcels on one number — likely a shop/shared number, not a single buyer. Confirm by phone.`);
            }
            if (warnings.length) {
                // never keep the "safe for immediate COD" wording once a warning fired
                rec = baseLevel === "LOW"
                    ? `${warnings.join(" ")} (${delivered}/${total} delivered, ${successRateStr})${ratingNote}`
                    : `${warnings.join(" ")} ${rec}`;
            }
            return {
                phone: cleanPhone,
                risk_level: riskLevel,
                delivery_success_rate: successRateStr,
                total_parcels: total,
                total_delivered: delivered,
                total_cancelled: cancelled,
                cancellation_rate: cancelRateStr,
                is_verified_buyer: riskLevel === "LOW" || riskLevel === "MEDIUM",
                recommendation: rec,
                carrier_source: sourceLabel,
                carrier_verified: true,
                data_sources: dataSources,
                sample_size: total,
                courier_breakdown: breakdown,
                coverage_note: `Aggregated ${total} historical consignments from ${dataSources.filter((s) => s !== "prefix_validator").join(", ")}.`,
            };
        }
        return {
            phone: cleanPhone,
            risk_level: "NO_HISTORY",
            delivery_success_rate: null,
            total_parcels: 0,
            total_delivered: 0,
            total_cancelled: 0,
            cancellation_rate: null,
            is_verified_buyer: false,
            recommendation: "🇧🇩 সঠিক বাংলাদেশি মোবাইল নম্বর, তবে কুরিয়ার হিস্ট্রি পাওয়া যায়নি। ফোনে নিশ্চিত হয়ে ডিসপ্যাচ করুন। | 🇬🇧 Valid BD mobile number, but no live carrier history was returned. Verify via phone call before dispatch.",
            carrier_source: "prefix_validator",
            carrier_verified: false,
            data_sources: ["prefix_validator"],
            sample_size: 0,
            courier_breakdown: breakdown,
            coverage_note: "Validated format via BTRC prefix rules only; no upstream carrier history available.",
        };
    }
}
