# Presenter notes: technical overview and talk track

Private prep notes. Part 1 is what you need to understand; Part 2 is what to say and in what order.

---

# Part 1: Technical overview

## 1. Scope in one breath

> "I built a KLM checkout and a Manage my booking page that sell and service travel insurance through the live XCover sandbox. Six XCover calls are real. The claim webhook receiver is real, with a stand-in sender."

| In scope and live against the sandbox | Built, with a stand-in on the Cover Genius side | Out of scope |
|---|---|---|
| Create offer (price, benefits, two markets) | Claim-status webhook: the receiver, signature check and stored status are real; the claim and the sender are stand-ins, because claims run on XClaim, which this sandbox access does not include | Real payment (Adyen) |
| Confirm offer (opt in) | | A real PSS |
| Opt out (decline) | | Login, database, deployment |
| Cancel policy | | Booking webhooks (created/updated/cancelled) |
| Change return date: preview, then confirm | | Dutch content (not configured in the sandbox) |

## 2. Architecture

Three parties. Use `docs/architecture.png` as the slide.

```
Customer browser  ──▶  KLM backend (Next.js server)  ──▶  Cover Genius (XCover)
no credentials         holds API key + secret             verifies the signature
                       signs every request
                  ◀──  { data, debug }               ◀──  JSON
```

Three things to know about it:

1. **The browser never talks to XCover.** Every call goes through the backend, because signing needs the secret and the secret must not reach a browser or a mobile app.
2. **One place signs.** A single function adds the headers, sends the request, times it, and returns the response plus a record of what was sent. That record feeds the API inspector on screen.
3. **Insurance is never in the critical path.** The offer call has a 3-second timeout (other calls 8 seconds). If it fails or is slow, the insurance card is hidden and the customer can still pay for the flight. The "Delay XCover's response by 5 seconds" box in Partner view shows this live.

## 3. How the sandbox works

- **It is a separate copy of XCover for testing**, at `https://api.xcover-staging.com/xcover`. Policies created there are real records in that environment but no money moves and nobody is insured.
- **You get four things:** the base URL, a partner code (who you are), an API key (your username, in effect), and an API secret (your password, never sent).
- **You also get a schema name**, `travel-cse-interview`. The schema is the product setup Cover Genius configured for this partner: which insurance product is offered, in which countries, and which trip fields the request must contain.
- **The base URL is not a web page.** Opening it in a browser gives 404. Only full paths such as `/partners/{code}/offers/` respond, and only to signed requests.
- **You cannot call it from a browser tool** such as the Scalar web client. The signature changes every second and depends on a `Date` header that browsers will not let a page set.

What tripped us up, and how each was solved:

| Symptom | Cause | Fix |
|---|---|---|
| 404 on the base URL | It has no root page | Call a full path |
| Pasting the key and secret as headers failed | The secret is not a header; it produces a signature | Sign in code |
| `'partner' is a required property` | This sandbox requires `partner`, though the docs call it optional | Always send it |
| Pricing error mentioning `total_tickets_price` | The trip fields for this schema are not in the docs | Sent wrong requests on purpose and read the validation errors to map the fields |
| "Not an European customer country" | The offer is set up for Europe only | Use NL or GB |
| Dutch requested, English returned | Dutch content is not configured | Demo currency, mention translation is configuration |
| "Request was throttled" (429) | The date-change preview is rate-limited to about three a minute | Press it once in the demo |
| Bookings page empty after restart | Bookings are kept in server memory | Buy a policy first, or do not restart mid-demo |

Three ways to work with the sandbox yourself:

1. **The app** (`npm run dev`, then http://localhost:3000): every call appears in the inspector with its request and response.
2. **The probe script**: `node --env-file=.env.local scripts/probe-offer.mjs scripts/bodies/offer-nl-eur.json`. Edit the JSON file and rerun to see the price or the error change.
3. **A desktop API client**: `node --env-file=.env.local scripts/sign-headers.mjs` prints fresh headers to paste in.

## 4. The headers

Every request to XCover carries these:

| Header | Example | Plain meaning |
|---|---|---|
| `Content-Type` | `application/json` | The body is JSON |
| `Date` | `Wed, 09 Dec 2026 18:52:54 GMT` | When the request was made |
| `X-Api-Key` | the API key | Who is calling |
| `Authorization` | `Signature keyId="<api key>",algorithm="hmac-sha512",signature="<sig>"` | Proof that the caller knows the secret |
| `x-idempotency-key` | a random UUID, on confirm only | Makes a retry safe |

How the signature is made:

```
1. Take the Date header        Wed, 09 Dec 2026 18:52:54 GMT
2. Prefix it                   date: Wed, 09 Dec 2026 18:52:54 GMT
3. HMAC-SHA512 with the secret → bytes
4. Base64, then URL-encode     → the signature
```

How to explain it:

> "The secret is never sent. We use it to compute a signature over the current time. XCover holds the same secret, repeats the calculation, and compares. A match proves we know the secret, and because the time is part of it, a captured request cannot be replayed later. It is the same idea as a webhook signature, pointing the other way."

The idempotency key, in one sentence:

> "If the network drops after we send confirm, we do not know whether a policy was created. Sending the same key again returns the original result instead of creating a second policy."

## 5. The API calls

All paths start with `/partners/{partner_code}`.

### Create offer: `POST /offers/`
- **When:** the checkout loads, or the market, the number of adults or either travel date changes.
- **Commission:** the path ends in `?extra_fields=commission`, which adds KLM's commission to the response. Partner view shows it (about 40% of the premium in this sandbox; the real rate is commercial).
- **We send:** the schema name, the customer (currency, language, country), and the trip (dates, departure and destination country, return or one-way, total cost, number of travellers, booking reference, flights).
- **We get:** an offer ID, a product ID, the price in the customer's currency, benefit texts, an exclusion, and the policy wording link.
- **Say:** "Nothing is sold yet. This is a price for this exact trip and this market. Everything on the insurance card comes from this response; none of it is hard-coded."

### Confirm offer: `POST /offers/{offer_id}/confirm/`
- **When:** the customer chose protection and payment succeeded.
- **We send:** the product ID, the travellers, the policyholder (name, email, country), and the idempotency key.
- **We get:** the policy number (ends in `-INS`), status `CONFIRMED`, the price, and links to the certificate and to file a claim.
- **Say:** "This is the moment the offer becomes a policy. The docs say to call it after payment is collected, which is where Adyen's authorisation fits."

### Opt out: `POST /offers/{offer_id}/opt_out/`
- **When:** the customer bought the flight and declined protection.
- **We send:** nothing but the offer ID in the path.
- **We get:** `204`, an empty success.
- **Say:** "It tells XCover the offer was seen and declined, which feeds their pricing and conversion analysis."

### Cancel booking: `POST /bookings/{booking_id}/cancel`
- **When:** the trip is cancelled in the PSS.
- **We send:** an empty body, which cancels immediately. (A `preview` flag exists to see the refund first.)
- **We get:** status `CANCELLED` and the refund amount.
- **Say:** "KLM's cancellation event triggers this, so the policy and the refund never drift from the PSS."

### Modify booking: preview, then confirm
- `PATCH /bookings/{booking_id}/quote_for_update`, then `POST /bookings/{booking_id}/confirm_update/{update_id}/`
- **When:** the trip dates change after purchase.
- **We send:** the new trip dates.
- **We get:** from the preview, the new price, the difference and an update ID; from the confirm, the updated policy.
- **Say:** "Two steps on purpose. The preview changes nothing, so KLM can show the customer the difference before committing."
- **Know:** the field names differ from create offer (flat `trip_end_date`, not nested under `trip`), and this is not in the docs.

### Claim-status webhook: XClaim calls us
- **Direction:** the other way round. Cover Genius posts to a KLM endpoint when a claim changes status.
- **What arrives:** the event name, the claim reference, the policy number, and a status such as "We've received your claim", with a header `XClaim-Signature: sha256=<HMAC-SHA256 of the body>`.
- **What our endpoint does:** checks the signature, rejects with 401 if it is wrong, stores the status, replies 200.
- **Say:** "KLM never handles the claim. The customer files it with XCover. The webhook exists so Manage my booking and KLM support can show the status without asking Cover Genius."
- **Be upfront:** "Claims run on XClaim, which my sandbox access does not include, so the sender here is a stand-in that posts the documented payload. The receiver, the signature check and the stored status are the parts KLM would build, and those are real."

## 6. Before payment and after payment

| | Before paying | After paying |
|---|---|---|
| What exists | an offer | a policy |
| Trip changes | request a new offer | modify the policy |
| In the app today | market, adults or travel date change requests a new offer | "Change return date" on Manage my booking |

Changing the trip in the checkout is a new create-offer call each time, not a modify. Modify only exists once there is a policy.

---

# Part 2: How to present it

## Timing for the demo section (about 15 minutes)

| Min | What | Screen |
|---|---|---|
| 0–2 | Scope and architecture | architecture slide |
| 2–4 | Sandbox and signing | architecture slide, bottom boxes |
| 4–8 | Checkout: offer, two markets, opt in | app, checkout page |
| 8–11 | Manage my booking: change date, claim webhook | app, manage page |
| 11–13 | Cancel, and what happens when XCover is down | app |
| 13–15 | How I built and verified it with AI | inspector, tests |

## Talk track

**1. Scope (30 seconds)**
> "This is a KLM checkout and a Manage my booking page. Every insurance call you will see is live against the XCover sandbox, and the panel on the right shows the raw request and response for each one. I will tell you where something is a stand-in."

**2. Architecture (90 seconds)**, on the slide
> "Three parties. The browser, KLM's backend, and Cover Genius. The browser holds no credentials. KLM's backend signs every request. Read one row left to right: the customer adds protection and pays, the backend sends a signed confirm, XCover returns a policy number. The other rows follow the same pattern. The orange row is the exception: it is Cover Genius calling KLM."

**3. Sandbox and signing (2 minutes)**
> "The sandbox gave me a base URL, a partner code, a key, a secret, and a schema name. The schema is the product setup: which product, which countries, which trip fields."

Then the signing explanation from section 4.

> "For KLM this means one small signing function on the backend, next to the PSS integration. It is about fifteen lines."

**4. Checkout (4 minutes)**, live
- Load the page. Point at the inspector row: status 200 and the latency.
  > "That is a live price for Amsterdam to New York, two adults, in euros. Response time is on screen because it is your first concern."
- Expand the row. Show the request body, then the response.
  > "The card on the left is built from this response."
- Switch to United Kingdom.
  > "Same integration, different country and currency in the request. Price and cover limits come back in pounds. That is the 'one integration, every market' point."
- Back to Netherlands. Change Adults to 3, then set the dates to Fri 9 July and Sun 25 July.
  > "The price follows the itinerary. Each change is one new offer call. The flight price is my own stand-in rule (summer and weekends cost more); the insurance price always comes from XCover."
- Know: the sandbox rejects trips starting more than 365 days ahead, so the date pickers stop at 30 November 2027.
- Point at Partner view.
  > "This is KLM's side of the same response: the commission earned if this policy is sold. That is the ancillary revenue, per offer."
- Set the trip back. Choose protection, press Pay. Show the confirm row.
  > "Policy number, status confirmed. Note the idempotency key in the headers."

**5. Manage my booking (3 minutes)**, live
- Open the page. Press Change return date, pick a later date, Check price.
  > "The customer rebooked. Before anything changes, XCover tells us the price difference."
- Confirm the change.
  > "Now the policy matches the PSS again."
- Make a claim with "Airline lost my bag". Show the webhook row.
  > "Weeks later the bag is lost. The customer files with XCover, and this is the status update arriving at KLM's endpoint: signature header, payload, our 200. A wrong signature gets a 401."

**6. Cancel and failure (2 minutes)**
- Cancel the trip from the checkout confirmation. Show status and refund.
- Start a new booking. In Partner view tick "Delay XCover's response by 5 seconds". Wait three seconds: a red row appears in the inspector and no insurance card is shown. Press Pay.
  > "The offer call has a three-second limit. It was exceeded, so the card is simply not shown and the ticket is still sold. Insurance can never block a ticket sale."
- Untick the box afterwards.

**7. How it was built and verified (2 minutes)**
> "I built this with Claude Code. Three times the docs and the sandbox disagreed: the trip fields were not documented, a field marked optional was required, and two pages gave different signing algorithms. Each time I settled it by calling the live API and reading the response. The inspector you have been looking at is that method made visible. On top of that there are 48 unit tests covering signing, credential masking, input checks and the webhook signature."

## Answers to KLM's stated concerns

| Concern | Answer |
|---|---|
| Limited development capacity | One integration covers every market; a new country is configuration on the Cover Genius side. Six endpoints, one signing function. |
| Response time and availability | Latency is visible per call. Fetch the offer while the customer is choosing seats, use a hard timeout (3 seconds here), and hide the offer on failure. Shown live with the delay switch. |
| Real-time eligibility and pricing | The trip and the customer's country go into every offer request; the price and eligibility come back per request. Shown live by changing adults and the return date. The Europe-only rule is eligibility in action. |
| New ancillary revenue | The offer response includes KLM's commission per policy; Partner view shows it. |
| Multi-currency and language | Currency, country and language are three fields in the request. EUR and GBP shown live. |
| PSS cancellation and changes | Cancel and modify calls, triggered by PSS events; modify has a preview that returns the price difference. |
| Adyen | One basket. Confirm the policy after Adyen authorises. The API also supports holding a policy pending payment, then confirming it. |
| Claim status | Signed webhooks to a KLM endpoint, stored against the policy, shown in Manage my booking. |

## Questions to be ready for

- **"Is all of this live?"** Six XCover calls are live. The claim sender is a stand-in; the receiver is real.
- **"Why not call XCover from the browser?"** The secret would be exposed to every visitor.
- **"What if confirm times out?"** Retry with the same idempotency key; a repeat returns the original result.
- **"What happens if payment fails after confirm?"** Call confirm only after authorisation, or use the pending-payment option and confirm the booking afterwards.
- **"How did you find the trip fields?"** By probing: the validation errors name the required fields.
- **"What would you do with more time?"** Date and passenger changes on the checkout before paying, the Adyen pending-payment flow, booking webhooks, a persistent store, and a real XClaim connection.
- **"Where was the AI wrong?"** See `AI_NOTES.md`, section 2.

## Before you present

- Start the app and buy one policy so Manage my booking is not empty, or do it live.
- Press Check price only once per minute.
- Do not restart the server mid-demo; stored bookings would be lost.
- Have the backup recording ready in case the sandbox is down.
