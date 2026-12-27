// Webhook delivery for the notification dispatcher.
//
// Each event is a JSON POST signed with the endpoint's secret: header `BackhaulLoop-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`.
// A receiver should recompute it, compare in constant time, and reject timestamps older than a few minutes (replay protection).
//
// Safety: the URL must be https, the host name is resolved here and every address must be public (never loopback, private, link-local, the cloud
// metadata address or a reserved range), and the connection is then pinned to the address that was checked so a name that changes its answer
// between the check and the connect cannot reach an internal host. Redirects are never followed, the response body is ignored beyond a size cap,
// and the request times out after 5 seconds. Logs carry no URLs or bodies.

import { createHmac } from "node:crypto";
import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";

export const TIMEOUT_MS = 5000;
export const MAX_RESPONSE_BYTES = 64 * 1024;

/** IPv4 and IPv6 ranges a public webhook must never resolve to. */
export function isBlockedAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (family === 6) {
    const lower = address.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isBlockedAddress(mapped[1]);
    const first = parseInt(lower.split(":")[0] || "0", 16);
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
  }
  return true;
}

export const signWebhook = (secret, timestamp, body) => createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

/** The event envelope. Payloads hold only zone labels, weights, roles and timings: never addresses, notes or contact details. */
export function webhookEvent(notification) {
  return JSON.stringify({
    id: notification.id, type: notification.kind, created_at: notification.created_at,
    data: { request_id: notification.request_id ?? null, ...(notification.payload ?? {}) },
  });
}

const fail = (message, permanent = false) => Object.assign(new Error(message), { permanent });

/** Resolves and vets the host; returns the single address to connect to. */
export async function vetHost(url, lookup = dns.lookup) {
  let parsed;
  try { parsed = new URL(url); } catch { throw fail("webhook URL is invalid", true); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) throw fail("webhook URL is not allowed", true);
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) throw fail("webhook host must be a name, not an IP address", true);
  let addresses;
  try { addresses = await lookup(host, { all: true }); } catch { throw fail("webhook host did not resolve"); }
  if (!addresses?.length) throw fail("webhook host did not resolve");
  if (addresses.some((a) => isBlockedAddress(a.address))) throw fail("webhook host resolves to a non-public address", true);
  return { parsed, address: addresses[0].address, family: addresses[0].family };
}

/**
 * A DNS lookup that always answers with the one vetted address. Node 20+ connects with autoSelectFamily and calls lookup with {all: true},
 * which expects an array; the older single-address form is still used elsewhere, so both shapes are answered.
 */
export const pinnedLookup = (address, family) => (_host, options, callback) => {
  const done = typeof options === "function" ? options : callback;
  if (options && typeof options === "object" && options.all) done(null, [{ address, family }]);
  else done(null, address, family);
};

/** One HTTPS POST pinned to a vetted address. Resolves with the status code only. */
export function postPinned({ parsed, address, family, headers, body, request = https.request }) {
  return new Promise((resolve, reject) => {
    const req = request({
      protocol: "https:", hostname: parsed.hostname, port: 443, path: `${parsed.pathname}${parsed.search}`, method: "POST", headers,
      lookup: pinnedLookup(address, family), timeout: TIMEOUT_MS, servername: parsed.hostname,
    }, (res) => {
      let seen = 0;
      res.on("data", (chunk) => { seen += chunk.length; if (seen > MAX_RESPONSE_BYTES) res.destroy(); });
      res.on("end", () => resolve(res.statusCode ?? 0));
      res.on("close", () => resolve(res.statusCode ?? 0));
      res.on("error", () => resolve(res.statusCode ?? 0));
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("webhook timed out"), { code: "TIMEOUT" })));
    req.on("error", (err) => reject(err));
    req.end(body);
  });
}

/** Builds the sender used by the dispatcher. `deps` lets tests replace DNS, the network and the clock. */
export function createWebhookSender(deps = {}) {
  const { lookup = dns.lookup, post = postPinned, now = () => Date.now() } = deps;
  return async function sendWebhook({ url, secret, notification }) {
    if (!secret) throw fail("webhook has no signing secret", true);
    const target = await vetHost(url, lookup);
    const body = webhookEvent(notification);
    const timestamp = Math.floor(now() / 1000);
    const status = await post({
      ...target, body,
      headers: {
        "content-type": "application/json", "content-length": Buffer.byteLength(body), "user-agent": "BackhaulLoop-Webhooks/1",
        "backhaulloop-event": notification.kind, "backhaulloop-delivery": notification.id,
        "backhaulloop-signature": `t=${timestamp},v1=${signWebhook(secret, timestamp, body)}`,
      },
    }).catch((err) => { throw fail(`webhook request failed${err?.code ? ` (${err.code})` : ""}`); });
    if (status >= 200 && status < 300) return;
    throw fail(`webhook answered HTTP ${status}`, status === 410);
  };
}
