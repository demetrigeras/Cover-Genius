# KLM × XCover checkout prototype

Interview case study for a Client Solutions Engineer role at Cover Genius. A mock KLM checkout that makes live calls to the XCover sandbox: show a travel insurance offer for a sample trip, let the user opt in or decline, show prices for two markets, and expose the raw API traffic on the page. A working, transparent integration matters more than visual polish.

@AGENTS.md

## Commands

- `npm run dev`: start the app
- `npm run build`: build and typecheck (run this before `npx tsc --noEmit`; Next generates types on first build)
- `npm run lint`
- `npm run reset`: clear the bookings and claims the running app holds in memory (`npm run reset -- 3001` for another port)
- `npm test`: unit tests (Vitest, in `tests/`). They mock `fetch` and never call XCover. Add or update a test when a route or `lib/xcover.ts` changes.
- `node --env-file=.env.local scripts/probe-offer.mjs scripts/bodies/offer-nl-eur.json`: send one signed create-offer call and print the raw result

## Architecture

- One Next.js app (App Router, TypeScript, Tailwind). No separate backend, no database.
- `app/api/*/route.ts` are thin proxies to XCover. The browser never calls XCover directly.
- `lib/xcover.ts` is the only place that signs and sends XCover requests.
- `lib/trip.ts` holds the sample trip and the two markets. The customer can change the number of adults (1 to 4), the departure date and the return date; `parseTripChoice` validates those and `buildTrip` turns them into the trip sent to XCover. The flight price is a made-up rule in `legFare` (base fare x month factor x weekday factor); the insurance price is never computed locally, it always comes from XCover. The checkout has an English/Nederlands switch (`LANGUAGES` in `lib/trip.ts`, KLM's own text in `components/checkoutText.ts`); the language is sent as `customer.language` and is independent of the market. Insurance text is never translated locally. `components/Checkout.tsx` is the page, `components/Inspector.tsx` the API panel.
- `xcoverRequest(method, path, body, options)` takes `headers`, `timeoutMs` (default 8 s) and `delayMs`. The offer route uses a 3 s timeout, and accepts `delayMs` from the checkout's "Delay XCover's response" box to demonstrate the timeout.
- Every API route returns `{ data, debug }`, where `debug` holds the upstream method, URL, request body, status, response body and latency in ms. The frontend inspector panel renders `debug`.

## Rules

- Secrets live only in `.env.local` and are read only in server code. Never use a `NEXT_PUBLIC_` variable for them, never log them, never commit them.
- Mask the API key and signature in anything returned to the browser.
- Do not guess XCover field names. Check the docs or probe the sandbox with `scripts/probe-offer.mjs` and read the validation error.
- Insurance must never block checkout: if the offer call fails or times out, hide the offer and let the booking continue.
- Render the insurance card from the API response (name, benefits, price, policy link), not from hard-coded copy.
- Keep it simple. This is a 12-hour prototype; do not add auth, a database, or abstractions the demo does not need.

## XCover contract (verified against the sandbox)

Docs: https://partner-docs.covergenius.com (Markdown at any page URL plus `.md`; index at `/llms.txt`). This project uses the Offers API. The endpoint reference is under `/offers/api/reference/` (create-offer, confirm-offer, opt-out-offer, cancel-booking, modify-booking, confirm-booking); the implementation was checked against it.

Auth, on every request:
- `Date`: `new Date().toUTCString()`
- `X-Api-Key`: the API key
- `Authorization`: `Signature keyId="<api key>",algorithm="hmac-sha512",signature="<sig>"`, where `<sig>` is the URL-encoded base64 HMAC-SHA512 of the string `date: <Date header>` using the API secret
- `X-API-Error-Version: v2` for structured errors

Endpoints, relative to `XCOVER_BASE_URL`:

| Purpose | Call | Status |
|---|---|---|
| Create offer | `POST /partners/{partner_code}/offers/` (the app adds `?extra_fields=commission`, which returns `commission` on each quote) | verified, 200 |
| Confirm (opt in) | `POST /partners/{partner_code}/offers/{offer_id}/confirm/` | verified, 200 |
| Opt out | `POST /partners/{partner_code}/offers/{offer_id}/opt_out/` | verified, 204, empty body |
| Cancel | `POST /partners/{partner_code}/bookings/{booking_id}/cancel` | verified, 200, returns `refund_value` |
| Modify preview | `PATCH /partners/{partner_code}/bookings/{booking_id}/quote_for_update` | verified, 200, returns `update_id`, `total_price`, `total_price_diff` |
| Modify confirm | `POST /partners/{partner_code}/bookings/{booking_id}/confirm_update/{update_id}/` | verified, 201 |
| Get booking | `GET /partners/{partner_code}/bookings/{booking_id}/` | verified, 200 (not used by the app) |

Create-offer body: see `scripts/bodies/offer-nl-eur.json`. Fields found by probing the `travel-cse-interview` schema:
- `schema`, `customer` (`currency`, `language`, `country`), `partner` (required here, may be empty)
- `context.trip`: `start_date`, `end_date` (required), `departure_country`, `destination_country`, `is_return`, `total_cost`
- `context.travellers`: `adults` (required), `children`, `infants`, `seniors`
- `context.booking`: `reservation_number`
- `context.flights[]`: `departure_country`, `departure_datetime`, `arrival_datetime`

Confirm needs `quotes[].id` (the product `id` from the offer response) and `policyholder` (`first_name`, `last_name`, `email`, `phone` (nullable), `country`). Send an `x-idempotency-key` UUID header on confirm.

Modify body: `{ quotes: [{ id: <quote id>, update_fields: { ... } }] }`. `update_fields` uses flat names, not the nested create-offer shape: `trip_start_date`, `trip_end_date`, `departure_country` and `insured[]` are accepted; `trip`, cost and traveller counts are rejected. Found by probing. The app's date change lives in `app/api/modify/preview` and `app/api/modify/confirm`, used from `/manage`.

## Sandbox quirks

- Modify preview is rate-limited: after about three calls in a minute the sandbox returns 429 "Request was throttled".
- After a confirmed date change the price updates, but the quote's `policy_end_date` in the response still shows the original date.

- A trip that starts more than 365 days from today fails pricing with 422 "Maximum lead time is 365 days", so `lib/trip.ts` limits departures to 2027-02-01 through 2027-11-30.
- The offer is Europe-only: a non-European `customer.country` returns `offer_not_found_no_match_context`.
- `language: "nl"` (also de, fr, es) still returns English content; only the `pds_url` path changes (`/nl/pds/...`).
- `total_cost` appears to be read in the customer's currency, so convert the trip cost per market.
- The base URL has no page at its root; a 404 there is normal.

## Markets for the demo

- Netherlands: `country: "NL"`, `currency: "EUR"`
- United Kingdom: `country: "GB"`, `currency: "GBP"`
- The checkout offers only these two. Also verified to return offers: Germany, France, Spain, Italy, Ireland (EUR), Sweden (SEK), Denmark (DKK), Poland (PLN). Norway, Switzerland, the UAE, South Africa and Turkey return `offer_not_found_no_match_context`.
- The checkout offers two destinations from Amsterdam: New York and London. XCover prices by destination country: the US costs most, then other long-haul, then Europe.
- For SEK the benefit texts still quote limits in euros.

Sample trip: return Amsterdam (AMS) to New York (JFK), 2 adults by default.

## Claim-status webhooks

Claim status comes from XClaim, a separate Cover Genius product with its own host and JWT login. This project has no XClaim credentials, and XClaim cannot reach localhost, so:

- `app/api/webhooks/claims/route.ts` is a real receiver. `POST` verifies the signature and stores the event; `GET ?bookingReference=` returns the stored events for a booking.
- `app/api/claims/route.ts` is a simulated XClaim: it creates a claim from the form on `/manage` (amount, description) and POSTs a signed webhook in the documented format to the receiver; called with only `claimReference` it sends the next status. The README says it is simulated; the UI does not use the words "mock" or "simulated" (the presenter says so aloud).
- `lib/claims.ts` holds the signature check, status labels, the simulated sender and in-memory stores; `lib/bookings.ts` remembers policies confirmed in the checkout. Both are lost on restart.
- `/manage` (`components/ManageBookings.tsx`) lists policies via `GET /api/bookings`, with a claim form and the statuses received by webhook.

Documented format (XClaim docs, `/xclaim/webhooks/`):
- Body: `{ "event": "claim.status-category-update", "payload": { id, claimReference, bookingReference, statusCategory: { externalStatus, externalLabel }, claimDetails } }`. `bookingReference` is the policy number ending in `-INS`.
- Header: `XClaim-Signature: sha256=<HMAC-SHA256 of the raw body>`, using a key the partner chooses (`XCLAIM_WEBHOOK_KEY`). The docs do not say hex or base64, so the receiver accepts both.
- The webhook URL and key are supplied per claim, in the `webhooks` field of the XClaim create-claim request. Reply with a 2xx or it is re-sent.
- Booking webhooks (`BOOKING_CREATED`, `BOOKING_UPDATED`, `BOOKING_CANCELLED`) are a different mechanism: registered through the CSE, signed with HMAC-SHA256 over `date: <Date header>`. Not implemented here.
