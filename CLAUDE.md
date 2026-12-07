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
- `lib/trip.ts` holds the sample trip and the two markets; `components/Checkout.tsx` is the page, `components/Inspector.tsx` the API panel.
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
| Create offer | `POST /partners/{partner_code}/offers/` | verified, 200 |
| Confirm (opt in) | `POST /partners/{partner_code}/offers/{offer_id}/confirm/` | verified, 200 |
| Opt out | `POST /partners/{partner_code}/offers/{offer_id}/opt_out/` | verified, 204, empty body |
| Cancel | `POST /partners/{partner_code}/bookings/{booking_id}/cancel` | verified, 200, returns `refund_value` |

Create-offer body: see `scripts/bodies/offer-nl-eur.json`. Fields found by probing the `travel-cse-interview` schema:
- `schema`, `customer` (`currency`, `language`, `country`), `partner` (required here, may be empty)
- `context.trip`: `start_date`, `end_date` (required), `departure_country`, `destination_country`, `is_return`, `total_cost`
- `context.travellers`: `adults` (required), `children`, `infants`, `seniors`
- `context.booking`: `reservation_number`
- `context.flights[]`: `departure_country`, `departure_datetime`, `arrival_datetime`

Confirm needs `quotes[].id` (the product `id` from the offer response) and `policyholder` (`first_name`, `last_name`, `email`, `phone` (nullable), `country`). Send an `x-idempotency-key` UUID header on confirm.

## Sandbox quirks

- The offer is Europe-only: a non-European `customer.country` returns `offer_not_found_no_match_context`.
- `language: "nl"` still returns English content.
- `total_cost` appears to be read in the customer's currency, so convert the trip cost per market.
- The base URL has no page at its root; a 404 there is normal.

## Markets for the demo

- Netherlands: `country: "NL"`, `currency: "EUR"`
- United Kingdom: `country: "GB"`, `currency: "GBP"`

Sample trip: return Amsterdam (AMS) to New York (JFK), 2 adults.

## Claim-status webhooks

Claim status comes from XClaim, a separate Cover Genius product with its own host and JWT login. This project has no XClaim credentials, and XClaim cannot reach localhost, so:

- `app/api/webhooks/claims/route.ts` is a real receiver. `POST` verifies the signature and stores the event; `GET ?bookingReference=` returns the stored events for a booking.
- `app/api/claims/route.ts` is a simulated XClaim: it creates a claim from the form on `/manage` (amount, description) and POSTs a signed webhook in the documented format to the receiver; called with only `claimReference` it sends the next status. Keep it clearly labelled as simulated in the UI and README.
- `lib/claims.ts` holds the signature check, status labels, the simulated sender and in-memory stores; `lib/bookings.ts` remembers policies confirmed in the checkout. Both are lost on restart.
- `/manage` (`components/ManageBookings.tsx`) lists policies via `GET /api/bookings`, with a claim form and the statuses received by webhook.

Documented format (XClaim docs, `/xclaim/webhooks/`):
- Body: `{ "event": "claim.status-category-update", "payload": { id, claimReference, bookingReference, statusCategory: { externalStatus, externalLabel }, claimDetails } }`. `bookingReference` is the policy number ending in `-INS`.
- Header: `XClaim-Signature: sha256=<HMAC-SHA256 of the raw body>`, using a key the partner chooses (`XCLAIM_WEBHOOK_KEY`). The docs do not say hex or base64, so the receiver accepts both.
- The webhook URL and key are supplied per claim, in the `webhooks` field of the XClaim create-claim request. Reply with a 2xx or it is re-sent.
- Booking webhooks (`BOOKING_CREATED`, `BOOKING_UPDATED`, `BOOKING_CANCELLED`) are a different mechanism: registered through the CSE, signed with HMAC-SHA256 over `date: <Date header>`. Not implemented here.
