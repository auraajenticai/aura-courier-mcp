// Publishes server.json to the official MCP Registry from GitHub Actions.
// Auth: GitHub Actions OIDC -> registry token (namespace io.github.<repo owner>/*). No stored secret.
// Same calls as the official mcp-publisher (`login github-oidc` + `publish`), without downloading a binary.
import { readFileSync } from 'node:fs';

const REGISTRY = 'https://registry.modelcontextprotocol.io';
const server = JSON.parse(readFileSync('server.json', 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

if (server.version !== pkg.version) throw new Error(`server.json ${server.version} != package.json ${pkg.version}`);
for (const p of server.packages || []) {
  if (p.registryType === 'npm' && p.version !== pkg.version) throw new Error(`npm pin ${p.version} != ${pkg.version}`);
}

// The registry checks the npm package (mcpName), so wait until npm serves this version.
const npmUrl = `https://registry.npmjs.org/${pkg.name}/${pkg.version}`;
let onNpm = false;
for (let i = 0; i < 30 && !onNpm; i++) {
  const r = await fetch(npmUrl);
  onNpm = r.ok;
  if (!onNpm) await new Promise((res) => setTimeout(res, 10000));
}
if (!onNpm) throw new Error(`${pkg.name}@${pkg.version} not on npm after 5 min`);

const { ACTIONS_ID_TOKEN_REQUEST_URL: reqUrl, ACTIONS_ID_TOKEN_REQUEST_TOKEN: reqTok } = process.env;
if (!reqUrl || !reqTok) throw new Error('No GitHub OIDC env (needs permissions: id-token: write)');
const oidc = await fetch(`${reqUrl}&audience=${encodeURIComponent(REGISTRY)}`, {
  headers: { Authorization: `Bearer ${reqTok}`, Accept: 'application/json' },
  redirect: 'error',
});
if (!oidc.ok) throw new Error(`GitHub OIDC request failed: HTTP ${oidc.status}`);
const { value: oidcToken } = await oidc.json();

const ex = await fetch(`${REGISTRY}/v0/auth/github-oidc`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  body: JSON.stringify({ oidc_token: oidcToken }),
});
const exBody = await ex.json().catch(() => ({}));
if (!ex.ok || !exBody.registry_token) throw new Error(`Registry login failed: HTTP ${ex.status} ${JSON.stringify(exBody).slice(0, 300)}`);

const pub = await fetch(`${REGISTRY}/v0/publish`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${exBody.registry_token}` },
  body: JSON.stringify(server),
});
const text = await pub.text();
if (!pub.ok) throw new Error(`Registry publish failed: HTTP ${pub.status} ${text.slice(0, 500)}`);
console.log(`Published ${server.name}@${server.version} to the MCP Registry`);
