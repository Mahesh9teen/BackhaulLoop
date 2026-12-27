# BackhaulLoop API (v1, read-only)

Read your own loops, ledger and profile from your accounting or operations tools. The API cannot post, accept, cancel or change anything.

## Authentication

Create a key on the **Developers** page (`/dashboard/developers`). It looks like `bhl_live_` followed by 40 letters and digits and is shown **once**; BackhaulLoop stores only a SHA-256 hash and the first 13 characters. Send it on every request:

```
Authorization: Bearer bhl_live_...
```

Keys can expire (30 days, 90 days, 1 year or never), be revoked at any time, and you can hold up to 5 active keys. Keep keys on a server; never put one in a web page or mobile app.

## Limits

60 requests a minute per key. Over the limit you get `429` and `Retry-After: 60`. Responses are never cached (`Cache-Control: no-store`).

## Endpoints

| Request | Returns |
|---|---|
| `GET /api/v1/me` | `{ data: { business_name, vehicle_type, created_at } }` |
| `GET /api/v1/loops` | `{ data: [loop, ...], next_cursor }` your loops as sender or driver, newest first |
| `GET /api/v1/loops/{id}` | `{ data: loop }` or `404` |
| `GET /api/v1/ledger` | `{ data: [{ month, saved_usd, earned_usd, empty_km_cut, co2_kg, loops }, ...] }` |

`GET /api/v1/loops` accepts `status` (`pending`, `proposed`, `accepted_by_both`, `delivered`, `cancelled`), `limit` (1 to 100, default 50) and `cursor`. When a full page is returned, `next_cursor` is an opaque, URL-safe token for the next page (pass it back unchanged as `cursor`); otherwise it is `null`. Paging is stable: rows are never skipped or repeated, even when several share a timestamp.

A loop:

```json
{
  "id": "5f1c2d3e-aaaa-4bbb-8ccc-000000000001",
  "role": "sender",
  "status": "delivered",
  "zone_from": "Zone A", "zone_to": "Zone E",
  "payload_kg": 10, "loop_price_usd": 12.5,
  "created_at": "2026-12-24T07:00:00Z", "accepted_at": "...", "picked_up_at": "...", "delivered_at": "...",
  "cancelled_at": null, "cancellation_reason": null
}
```

Handling notes, coordinates, photos and the other business's identity are never returned.

## Errors

```json
{ "error": { "code": "unauthorized", "message": "That API key is not valid, has expired or was revoked." } }
```

| Status | `code` | Meaning |
|---|---|---|
| 400 | `invalid_request` | a bad `status`, `limit`, `cursor` or loop id |
| 401 | `unauthorized` | missing, malformed, unknown, expired or revoked key |
| 404 | `not_found` | no loop with that id belongs to you |
| 429 | `rate_limited` | over 60 requests a minute |
| 502 | `unavailable` | the service could not read your data; retry shortly |

## Example

```bash
curl -H "Authorization: Bearer $BHL_KEY" "https://backhaulloop.amplify.app/api/v1/loops?status=delivered&limit=10"
```

# Webhooks

Add an https endpoint on the Developers page. You get a signing secret (`whsec_...`) **once**; use **New secret** if you lose it.

## Events

`loop_proposed`, `loop_accepted`, `loop_confirmed`, `pickup_recorded`, `delivered`, `cancelled` and `test` (Send test event). Webhooks use the notification outbox, so they get exactly the events you would get by email or push, and are retried (up to 5 attempts) on failures.

```json
{
  "id": "notification id (use it to de-duplicate)",
  "type": "delivered",
  "created_at": "2026-12-26T10:00:00Z",
  "data": { "request_id": "...", "zone_from": "Zone A", "zone_to": "Zone E", "payload_kg": 10, "transit_seconds": 1500, "total_seconds": 3600 }
}
```

`data` holds zone labels, weights, roles and timings only, never addresses, notes or contact details.

## Headers

| Header | Value |
|---|---|
| `BackhaulLoop-Signature` | `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with your secret>` |
| `BackhaulLoop-Event` | the event type |
| `BackhaulLoop-Delivery` | the notification id |

Verify the signature against the **raw** body, compare in constant time and reject timestamps more than a few minutes old. The Developers page has a ready-to-copy Node example, which the test suite runs against the real signing code.

## Delivery rules

* Answer with any `2xx` within 5 seconds. Anything else is retried; `410 Gone` turns the webhook off.
* The URL must be https on a public host name: no IP addresses, custom ports, logins or internal names. The host is resolved at send time and the connection is pinned to the address that was checked; a name that resolves to a private, loopback, link-local or metadata address is refused and turns the webhook off. Redirects are not followed.
* Up to 3 webhooks per business.
