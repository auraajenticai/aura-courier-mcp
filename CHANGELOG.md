# Changelog

## [2.7.11] - 2026-12-26
- Live public `/fraud-checker` telemetry (`POST /api/public/fraud-demo` & `POST /api/public/fraud-event`) recorded in Postgres `public.public_fraud_events` for CEO Cockpit live funnel analytics.
- `/fraud-checker` Bangla risk-level confirmation message templates with 1-click Copy, 7-day trial (`?source=fraud-checker`), Real Sandbox, and `/bn/guides/reduce-cod-returns` links.
- Cross-tenant courier webhook isolation, updated `axios`/`express`/MCP SDK baselines, public server card (`/.well-known/mcp/server-card.json`), and honest error messages on `check_fraud_risk` & `update_parcel`.
- Fraud check: a number typed with +88, 88, 0088, spaces or Bangla digits reaches every courier in the same form.
- Fraud check: a refused RedX or Paperfly login is named, instead of "lookup failed".
- Carrybee integration guide page (/carrybee-api); static pages show the running version.

### Carrybee Merchant API (shipped 2026-12-14)
- **Carrybee courier adapter (official merchant API, developers.carrybee.com)**: `create_parcel`, `track_parcel`, `cancel_parcel` and `get_balance` accept `carrybee`. Auth = `Client-ID` / `Client-Secret` / `Client-Context` (BYOK headers `x-carrybee-client-id`, `x-carrybee-client-secret`, `x-carrybee-client-context`, optional `x-carrybee-store-id`). The delivery address is auto-resolved to Carrybee city/zone through `/api/v2/address-details`; weight is sent in grams (1..25000). Carrybee is explicit-only (not in the auto cascades) and has no invented tariff: it publishes no rate card, so quotes say "rate not published" and balance is `UNSUPPORTED_BY_PROVIDER`. Failures before any order is sent (no pickup store, store lookup, unresolvable address) are marked `pre_booking`, so they never park the invoice in UNKNOWN_PENDING_RECONCILIATION.

## [2.7.10] - 2026-12-15
- MCP Registry entry now has icons (SVG app icon + brand logo).
- Releases also publish to the official MCP Registry from GitHub Actions (GitHub OIDC, no stored token).

## [2.7.9] - 2026-12-15
- **Release plumbing only, no behavior change:** npm package is published from GitHub Actions through npm Trusted Publishing (OIDC, provenance), and the official MCP Registry entry now points to the matching npm version (2.7.8 had been listed with an old npm pin).

## [2.7.8] - 2026-12-15
- **Carrybee fraud check is live:** uses the Carrybee merchant panel's own Fraud Checker (`/api/v2/fraud-check/{phone}`), which returns how many merchants reported the number. It is shown as `fraud_reports` on the Carrybee row (never as fake parcel totals); 1–2 reports raise risk to at least MEDIUM, 3+ to HIGH, with a BN/EN warning.
- 67/67 tests.

## [2.7.7] - 2026-12-15
- **Carrybee is now a full 5th courier everywhere:**
  - **Live rate quote** in `compare_courier_rates`: priced by Carrybee's own rate engine (the endpoint behind carrybee.com/calculator), origin = the merchant's default pickup store, destination resolved by Carrybee's address API. Verified: Dhaka→Chattogram 1 kg ৳135 from our store zone, 5 kg ৳220.
  - **Fraud / customer history** in `check_fraud_risk`: Carrybee merchant-panel customer history (login + `/businesses/{id}/fraud-check/{phone}`). Needs `CARRYBEE_MERCHANT_PHONE`, `CARRYBEE_MERCHANT_PASSWORD`, `CARRYBEE_BUSINESS_ID`; until then the row honestly says "not set up".
  - **Webhook** `POST /webhooks/carrybee`: verifies `X-CB-Webhook-Integration-Header` against `CARRYBEE_WEBHOOK_SECRET`, echoes it back and answers 202 (Carrybee's contract); events recorded with replay protection.
- 66/66 tests (4 new).

## [2.7.6] - 2026-12-15
- **Geocoding: the thana written in the address wins** over Google's nearest-area guess (e.g. Bosila/Mohammadpur no longer resolves to Hazaribag); district/division normalised to English; `thana_input` filled from the text; a warning notes when Google suggested a different thana. Response shape unchanged.
- Security headers (HSTS, X-Frame-Options, Permissions-Policy), RFC 9116 security.txt, Carrybee tracking links, MCP gateway burst cap 600/min (shipped since 2.7.5 tag).
- Note: npm package stays at 2.7.5 until the next npm publish.

## [2.7.5] - 2026-11-28
- **Official 4-Courier Live Fraud Engine & Complete Registry Parity (2.7.5)**: Parallel real-time fraud & return-rate lookup across Pathao, Steadfast, RedX, Paperfly, and Aura Merchant Network (Zero Mock Data, clean API Connected SaaS telemetry), synchronized across courier.auraajenticai.cloud, client.auraajenticai.cloud, 
pmjs.org, GitHub Release, and Glama Auto-Release.

## [2.7.4] - 2026-11-27
- **Multi-Network Fraud Engine & 13-Tool Client Dashboard Integration**: Added parallel BD carrier fraud telemetry and complete 13-tool MCP parity across #view-courier, #view-risk, and #view-inbox.
## [2.7.3] - 2026-11-27

### Security, Reliability & Parity Hardening
- **PostgreSQL Schema Alignment & Tenant SQL Isolation (`src/registry.ts`, `src/server.ts`, `src/http.ts`)**: Aligned `update_parcel`, `cancel_parcel`, and the 90-day PII retention sweep with live `courier_parcels` columns (`customer_name`, `phone`, `address`, `raw->>'consignment_id'`) and enforced `AND tenant = $...` isolation across updates, cancellations, and synthetic cancellation webhook events.
- **Spoof-Resistant Rate Limiter & OAuth Throttling (`src/middleware/rate_limit.ts`, `src/middleware/oauth.ts`)**: Eliminated `X-Forwarded-For` / `CF-Connecting-IP` private-IP bypasses, validated `CF-Connecting-IP` only with `CF-Ray` + public IP checks, and added dedicated rate limiting on `POST /oauth/register`, `POST /oauth/authorize`, and `POST /oauth/token`.
- **Safe Zero-Token Public Fraud Demo & Explorer (`src/http.ts`, `index.html`, `mcp_explorer.html`)**: Replaced legacy browser demo tokens with a strictly rate-limited server-side `POST /api/public/fraud-demo` endpoint (`10 req/min/IP`, zero token exposure in HTML) and updated `/mcp` browser explorer for clean `tools/list` discovery and optional user-supplied Bearer tokens.
- **Defense-in-Depth `GET /mcp` Auth & Query-Token Scrubbing (`src/http.ts`, `src/middleware/auth.ts`)**: Enforced `req.auraAuth.authenticated` on `GET /mcp` SSE stream resumption, restricted query-string tokens strictly to `/mcp` & `/sse` with immediate URL redaction and `Referrer-Policy: no-referrer`.
- **Multi-Stage Non-Root Docker Runtime & Full `2.7.3` npm/Manifest Parity (`Dockerfile`, `.github/workflows/ci.yml`)**: Converted `Dockerfile` to a deterministic 2-stage `npm ci --omit=dev` non-root (`USER node`) runtime, added `git diff --exit-code dist/` in CI, cleaned repository metadata clutter, and synchronized `package.json`, `server.json`, `plugin.json`, HTML docs, and `npmjs.org` to `v2.7.3`.

## [2.7.2] - 2026-11-27

### Critical Security & Idempotency Remediation
- **Fail-Closed Secret Validation (`P0-01`)**: Removed all fallback default keys; enforced strong minimum-entropy secrets on startup.
- **Webhook Signature & Replay Defense (`P0-02`)**: Removed path-token bypass and secret header echo; added timing-safe secret validation, `±10m` timestamp check, and `HTTP 409` duplicate event replay guard.
- **Auth-First BYOK & Anti-SSRF Carrier Host Allowlist (`P0-03`, `P1-01`)**: Enforced authentication before BYOK evaluation, complete per-carrier credential bundles, `/sse` auth, official `https:` carrier host allowlist, and `maxRedirects: 0`.
- **Public Tracking Redaction & Durable Idempotency (`P1-02`, `P1-03`, `P1-04`, `P1-05`)**: Sanitized public `/track/:code` DTOs, added concurrent in-flight + PostgreSQL durable `invoice` idempotency, halted auto-cascade on ambiguous `5xx`/malformed upstream responses, and upgraded dependencies (`0` npm vulnerabilities).

## [2.7.1] - 2026-11-24

### Added & Improved (Global AI Partner Directory Readiness)
- **MCP 2025-03-26 Tool Annotations (`src/server.ts`)**: Added accurate `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint` annotations across all 13 tools (required by Anthropic Claude Connectors Directory, OpenAI ChatGPT Apps/Connectors Directory, and Google Antigravity Marketplace).
- **Expanded Global AI Partner OAuth Redirect Allowlist (`src/middleware/oauth.ts`)**: Added `claude.com` (alongside `claude.ai`), `cursor.com`, `cursor.sh`, `windsurf.com`, `codeium.com`, `perplexity.ai`, `mistral.ai`, `poe.com`, `huggingface.co`, `github.com`, `vscode.dev`, `raycast.com`, `zapier.com`, `make.com`, `n8n.io`, `n8n.cloud`, `pipedream.com`, and `activepieces.com`.
- **Official Antigravity Marketplace & MCP Registry Schema Parity**: Added `"$schema": "https://antigravity.google/schemas/v1/plugin.json"`, `privacyPolicyUrl`, and `termsOfServiceUrl` to `plugin.json`; aligned `mcp_config.json` to official Antigravity `"serverUrl"` format; updated `skills/courier-ops/SKILL.md` to all 13 live tools; added hosted `"remotes"` Streamable HTTP declaration to `server.json`.
- **Terms of Service (`terms.html` / `GET /terms`)**: Added official Terms of Service page linked from OAuth Consent UI and `plugin.json`.

## [2.7.0] - 2026-11-24

### Added
- **Standard MCP OAuth 2.1 + PKCE (`S256`) Authorization Server (`src/middleware/oauth.ts`)**:
  - **RFC 9728 Protected Resource Metadata**: `GET /.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp` + `WWW-Authenticate` challenge on all `401 Unauthorized` `/mcp` responses (`POST`, `GET`, `DELETE`) with CORS exposure (`Access-Control-Expose-Headers: mcp-session-id, WWW-Authenticate`).
  - **RFC 8414 Authorization Server Metadata**: `GET /.well-known/oauth-authorization-server` and `/.well-known/openid-configuration` advertising PKCE `S256`, `authorization_code`, and `refresh_token` grants.
  - **RFC 7591 Dynamic Client Registration (`POST /oauth/register`)**: Restart-proof HMAC-signed client IDs supporting Google Gemini (`*.googleusercontent.com`), Claude, ChatGPT, Antigravity, Cursor, VS Code, and RFC 8252 loopback redirects while strictly rejecting untrusted redirect hosts.
  - **Silicon Valley Global Consent & Aura Cloud SSO (`GET/POST /oauth/authorize`)**: Instant 1-click consent for signed-in Aura Cloud accounts (`aura_access` cookie), native **Continue with Google** & Work Email sign-in via `auth.auraajenticai.cloud`, Developer/Merchant API Key tab, 1-click Read-Only Sandbox for evaluators, and crisp inline vector SVG branding.
  - **Gemini-Safe Non-Rotating Refresh & Dual-Auth (`POST /oauth/token`, `POST /oauth/revoke`, `src/middleware/auth.ts`)**: `application/x-www-form-urlencoded` + JSON token exchange with PKCE `S256`, 180-day non-rotating refresh tokens (preventing Google Gemini unlinking), and full Dual-Auth compatibility preserving static Bearer API Keys, PostgreSQL dynamic keys (`aura_courier_runtime`), and BYOK carrier headers.
- **Automated OAuth 2.1 Acceptance Suite (`test/oauth21.test.mjs`)**: Full end-to-end verification of discovery, DCR, SSO cookie consent, Read-Only Sandbox, PKCE `S256`, non-rotating refresh, Dual-Auth, and RFC 7009 revocation alongside all 25 existing tests.

## [2.6.1] - 2026-11-13

### Fixed & Changed
- **Single-Source-of-Truth Release Parity (`src/version.ts`)**: Added `APP_VERSION` reading `package.json` dynamically so `src/http.ts`, `src/server.ts`, and `src/index.ts` remain 100% synchronized with `package.json`, `server.json`, `plugin.json`, Glama Releases, GitHub Releases, and the live web UI (`v2.6.1`).
- **Glama `pnpm` Docker Build Compatibility**: Explicit `Express` type export in `src/http.ts` eliminating `TS2742` under strict `.pnpm/` resolution.
- **Silicon Valley Iconography & Live Portal Polish**: Replaced legacy glyph badges with crisp inline SVGs, upgraded RedX to its custom `RX` monogram badge, prevented header nav wrap, and restored live `#hubmap` canvas network animation.
- **Config Identifier Parity**: Aligned all client snippets in `configs/*` and embedded portal drawers to `aura-courier-mcp@2.6.1` matching `package.json` and `server.json`.

## [2.6.0] - 2026-11-10

### Added
- **Global Response Envelope (`src/envelope.ts`)**: All 12 MCP tools now return a normalized `{ ok, data, error, meta: { request_id, source, as_of } }` envelope alongside existing top-level backward-compatible fields. Raw Axios error strings (`"Request failed with status code ..."`) are strictly sanitized and replaced with typed `EnvelopeErrorCode` entries (`UNAUTHORIZED`, `INVALID_INPUT`, `CONSIGNMENT_NOT_FOUND`, `COURIER_NOT_CONFIGURED`, `COURIER_UPSTREAM_ERROR`, `UNSUPPORTED_BY_PROVIDER`, `DUPLICATE_INVOICE`).
- **Task T1 — Authentication, Scopes, Per-Key Rate Limits & Webhook Verification (`src/middleware/auth.ts`)**:
  - `POST /mcp` now strictly requires `Authorization: Bearer <key>` (`HTTP 401` + `UNAUTHORIZED` envelope when missing/invalid).
  - Supports `read` (`aura_ro_*`) and `write` (`aura_rw_*` / master) scopes, per-key sliding-window rate limits, tenant credential isolation (`keysFromRequest`), and privacy-safe audit logs (`maskPhone` as `017****1234`, `[REDACTED_ADDRESS]`).
  - `/webhooks/{steadfast,pathao,redx,paperfly}` verify inbound webhook signatures/tokens (`HTTP 401` on unsigned requests).
- **Task T2 — Verified Draft-Only `resolve_ndr_issue`**: Verifies `consignment_id` via `track_parcel` first (returning `CONSIGNMENT_NOT_FOUND` on bogus IDs), and returns `status: "DRAFT_GENERATED"`, `actions_executed: []`, `requires_manual_execution: true`, and conditional Bengali copy prefixed with `"প্রস্তাবিত মেসেজ:"`.
- **Task T3 — Honest `get_balance` Semantics**: `Steadfast` returns live `amount_bdt` and `status: "OK"`; `Pathao`, `RedX`, and `Paperfly` return `amount_bdt: null, pending_bdt: null, status: "UNSUPPORTED_BY_PROVIDER"` with merchant portal hints (never a misleading numeric `0`).
- **Task T4 — Single Tariff Source of Truth (`src/tariffs.ts`)**: Unified `ZONE_DEFINITIONS` and `CARRIER_TARIFF_TABLE` (`meta.source: "static_tariff"`) across `calculate_delivery_zone_and_fee` and `compare_courier_rates` with structured `sla_hours: { min, max }` and route-specific `coverage_notes`.
- **Task T5 — Geocoding Accuracy & Thana Verification (`src/adapters/google_maps.ts`)**: `validate_and_geocode_address` derives `thana_resolved` strictly from geocoder components (never echoing `thana_input`), caps `confidence_score` at `60` when `location_type !== "ROOFTOP"`, and returns `match_quality: { road, house, area }`, `needs_review`, and `warnings[]`.
- **Task T6 — Honest `check_fraud_risk` Taxonomy (`src/adapters/fraud_engine.ts`)**: Returns `risk_level: "INVALID_NUMBER"` with `delivery_success_rate: null` for invalid prefixes (`01000000000`), `risk_level: "NO_HISTORY"` with `null` rates when `sample_size === 0`, and `data_sources`, `sample_size`, and `coverage_note`.
- **Task T7 — Multi-Courier `track_parcel` & Bounded GET Retry**: Auto-detects prefix, checks all configured couriers (`couriers_checked`), retries transient `429/5xx/timeout` GETs via `withGetRetry`, and returns `CONSIGNMENT_NOT_FOUND` without raw Axios strings.
- **Task T8 — `create_parcel` Dry-Run, Invoice Idempotency & 3 New Tools (12 Total Tools)**:
  - `create_parcel` supports `dry_run: true` (zero upstream calls, returns `would_book_with` and `estimated_cost_bdt`) and per-tenant `invoice` idempotency (`idempotent_replay: true/false`).
  - Added `cancel_parcel(courier, consignment_id)`, `bulk_create_parcels(items[], dry_run?)`, and `get_webhook_events(consignment_id?, since?)`.
- **Task T9 — Hardened `/health` Endpoint**: Unauthenticated `GET /health` returns `{ ok: true, version: "2.6.0" }` only; full telemetry requires an admin Bearer token.
- **Automated CI Acceptance Suite (`test/v260.test.mjs`)**: Added 12 mocked unit & acceptance tests covering all `AGENTS.md` criteria (`npm test`).

## [2.5.5] - 2026-11-10

### Added
- **Live 4-Courier Balance, Settlement & Store Verification (`get_balance`)**: Upgraded `get_balance` to support `steadfast`, `pathao`, `redx`, `paperfly`, and `all` simultaneously—querying live Packzy wallet balances (`Steadfast`), live OAuth 2.0 order/COD settlement ledgers & active stores (`Pathao`), live OpenAPI pickup stores (`RedX`), and live Basic Auth + `paperflykey` merchant status (`Paperfly`).
- **Dual-Carrier Nationwide Fraud Shield (`check_fraud_risk`)**: Integrated Pathao's live `/aladdin/api/v1/user/success` nationwide customer delivery history API alongside Steadfast's `/fraud_check/{phone}` API for 100% live `total_parcels`, `total_delivered`, `total_cancelled`, and `delivery_success_rate` telemetry.
- **Stateless + Stateful Dual-Mode `POST /mcp` Gateway**: Added direct single-request JSON-RPC 2.0 execution for `tools/call` and `tools/list` on `POST /mcp` without requiring a prior `mcp-session-id` handshake, while preserving full stateful `StreamableHTTPServerTransport` sessions for MCP clients.
- **Dual Subscription & Per-Message Pricing Architecture (`/guide#pricing`)**: Structured two distinct Google Cloud Startup–aligned subscription tracks: **Track A (`Aura Courier MCP Only` — Free Trial `$0`, Starter `$9 / ৳499`, Pro `$19 / ৳999`)** and **Track B (`Aura Main Omnichannel AI + WhatsApp/Messenger + Per-Message Quota` — Starter `$19 / ৳1,999`, Growth `$49 / ৳4,999`, Enterprise `$149 / ৳14,999` + Meta WABA Per-Message Rate Card)**.

## [2.5.4] - 2026-11-10

### Added
- **Standalone Courier MCP vs. Full Aura Client Dashboard Architecture Guide (`/guide#architecture`)**: Added a comprehensive bilingual comparison and module breakdown explaining how merchants can use **Aura Courier MCP Standalone** inside WooCommerce/Shopify/Custom stores or upgrade to the full **Aura Client Dashboard Suite** (`client.auraajenticai.cloud`) with 6-Pillar WhatsApp/Messenger AI Bots, 3-Column Omnichannel Inbox (`#view-inbox`), and Logistics Profit Guard (`#view-risk`).
- **4-Platform Interactive Simulator (`/guide#simulator`)**: Upgraded the live simulator with a 4th interactive tab (**🌐 Aura Client Dashboard**) and dynamic **Delivery Zone Switcher** (`Inside Dhaka`, `Sub-Dhaka`, `Outside Dhaka`).
- **Bangladesh (`৳ BDT`) & Global (`$ USD`) Pricing Structure + 15-Day Free Trial (`/guide#pricing`)**: Bound transparent 4-tier pricing (**15-Day Free Trial `৳0`**, **Courier MCP Starter `৳499/mo`**, **Courier MCP Pro `৳999/mo`**, and **Aura Ecosystem Suite `৳2,499/mo`**) with interactive BDT/USD and Monthly/Yearly toggles.
- **Clean Single-Line Navigation UI**: Removed cluttering diagonal arrows (`↗`) across the landing page and guide navigation bars.

## [2.5.3] - 2026-11-10

### Added
- **Interactive In-Dashboard Store Simulator (`/guide`)**: Added a full interactive store admin simulator directly inside `https://courier.auraajenticai.cloud/guide` allowing merchants to switch between **WooCommerce (WP Admin)**, **Shopify Admin**, and **Custom Website (Supabase)**, toggle **Safe vs. High-Risk Fraud Customer** telemetry, select any of the **4 Couriers (Steadfast, Pathao, RedX, Paperfly)**, book parcels with 1 click, and preview **4x6 Thermal Barcode Shipping Labels**.
- **Official High-Res Brand Icon (`/assets/courier-logo.jpg`)**: Integrated the official Aura Courier MCP brand icon across `/guide` and static assets.
- **GitHub Linguist Configuration (`.gitattributes`)**: Marked static HTML documentation pages as `linguist-documentation` so GitHub and Glama AI classify the repository language accurately as `TypeScript`.

All notable changes to **Aura Courier MCP** are documented in this file.

## [2.5.2] - 2026-11-10
### Added
- **Bilingual User Guide & Business Benefits Hub (`GET /guide`)**: Interactive Bengali & English guide (`https://courier.auraajenticai.cloud/guide`) covering 3-in-1 WooCommerce/Shopify integration, 6-Pillar WhatsApp/Messenger AI Bot harmony, Multi-Tenant Isolation, and MCP AI Agent setup.
- **Bilingual Real-Time Fraud Risk Output (`🇧🇩 বাংলা | 🇬🇧 English`)**: Upgraded `FraudRiskEngine.evaluateRisk` and In-Dashboard Quick-Ship widget (`/api/courier/quick-ship`) with bilingual recommendations and 1-click language switching.
- **Repository Governance & Security Documentation**: Added `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## [2.5.1] - 2026-11-10
### Added
- **Zero-Knowledge AES-256 Cryptographic Vault Policy (`/privacy`)**: Documented strict Zero Admin Visibility guarantee for client courier API keys.
- **3-in-1 Store Connection & In-Dashboard Quick-Ship Bridge**: Added support for 1-Click WooCommerce Auto-Connect, Pre-Connected `.zip` Plugin, and Shopify/Custom Store widgets.

## [2.5.0] - 2026-11-09
### Changed
- **Glama TDQS 5.0 Compliance**: Enhanced all 9 MCP tool descriptions with explicit side-effect declarations, disambiguation rules, and parameter constraints.
- **Credential Isolation**: Removed all fallback merchant credentials from source files in favor of runtime environment and header injection.
