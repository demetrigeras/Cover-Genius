# Presentation script: XCover for KLM

Spoken script for the 30-minute session, in the voice of a Cover Genius Client Solutions Engineer presenting to KLM's Product and Engineering teams.

- Lines in plain text are what you say.
- **[Bracketed bold lines]** are actions or slide cues.
- Items marked ⚠ are company facts to check against the Cover Genius deck template or website before you say them.

| Section | Time |
|---|---|
| Opening | 1 min |
| 1. XCover platform overview | 4 min |
| 2. The XCover advantage | 4 min |
| 3. Live demo and architecture | 15 min |
| Close | 1 min |
| 4. Q&A | 5 min |

---

## Opening (1 min)

**[Title slide]**

Thanks for making the time. I'm a Client Solutions Engineer at Cover Genius, which means my job is to make this integration small, predictable and safe for your team.

Your commercial colleagues have already covered who we are and why a partnership makes sense. So I won't repeat that. You asked for three things from this session: what the technical advantages are, how much work the integration really is, and how we handle your constraints. I'll take those in order, and I'll spend most of the time in a working integration rather than on slides.

One request: stop me whenever something is unclear. I'd rather answer a question in the moment than save it for the end.

---

## 1. XCover platform overview (4 min)

**[Slide: what XCover is]**

Let me start with what XCover is, in engineering terms.

XCover is a distribution platform for insurance, exposed as an API. You send us a trip and a customer. We send back an insurance offer: a product, a price in the customer's currency, and the content to display it. If the customer accepts, you tell us, and we issue the policy. That is the whole purchase flow: two calls.

**[Slide: who does what]**

It helps to be clear about who does what, because it decides how much lands on your team.

KLM owns the customer and the checkout. You show the offer and you collect the payment, in the same basket as the flight.

Cover Genius owns everything that is insurance. We design the product, we price it, we hold the licences to sell it in each country ⚠, we issue the policy and the documents, and we handle claims.

Behind us is an underwriter who carries the risk. Your customers never deal with them, and neither do you.

So from your side there is no insurance logic to build. No pricing tables, no country-by-country rules, no claims handling. You integrate an API, and the insurance behind it is our problem.

**[Slide: lifecycle]**

The platform covers the full life of a policy, not just the sale.

Before purchase: create an offer. At purchase: confirm it, or tell us the customer declined. After purchase: modify it if the trip changes, cancel it if the trip is cancelled. And when something goes wrong on the trip, the customer claims directly with us through XClaim, our claims platform, and we notify you of the status by webhook.

I'll show every one of those steps running in a few minutes.

---

## 2. The XCover advantage (4 min)

**[Slide: your constraints]**

I'd like to frame the advantage around what you told us matters, rather than a feature list. You raised five things.

**One: you have limited development capacity, and priorities shift.**

Today, offering insurance in each market means a separate agreement and a separate integration. With XCover it is one integration. The country, currency and language are fields in the request. Adding a market is configuration on our side, not a project on yours. In the demo you'll see the Netherlands and the United Kingdom served by the same code, and the only difference is three values in the request.

**Two: response time and availability matter above everything.**

I agree, and I'd go further: insurance must never be able to block a ticket sale. So the pattern we recommend has three parts. Request the offer early, while the customer is still choosing seats or bags. Put a hard timeout on it. And if it fails or is slow, simply don't show the offer. The customer books their flight exactly as they would today. I've built the demo that way, and you'll see the response time of every call on screen.

**Three: pricing and eligibility must be real time, based on the itinerary.**

Every offer is priced for that specific trip: the dates, the route, the trip cost, the number of travellers, and where the customer lives. Eligibility works the same way. If a product isn't available for a customer, the API says so and no offer is shown.

**Four: a trip changed or cancelled in your PSS must not leave a policy out of sync.**

There are dedicated calls for both. When your PSS records a cancellation, your backend calls cancel and gets back the refund amount. When it records a date change, your backend calls modify, and there is a preview step that returns the price difference before anything is committed. So the PSS stays the source of truth and the policy follows it.

**Five: payments through Adyen, and claim status by webhook.**

The customer pays once, to KLM, through Adyen, as they do now. You confirm the policy with us after Adyen authorises the payment. For claims, we send signed status updates to an endpoint you control, so Manage my booking and your support team can see where a claim stands without contacting us.

That's the advantage in one sentence: one integration, every market, the full policy lifecycle, and nothing insurance-specific for your team to build or maintain.

Let me show you it working.

---

## 3. Live demo and architecture (15 min)

### Architecture (2 min)

**[Slide: architecture diagram]**

This is the one slide for this section, and it's the whole design.

Three columns. On the left, the customer's browser. In the middle, KLM's backend. On the right, Cover Genius.

Read one row from left to right. The customer adds protection and pays. KLM's backend sends a signed confirm request. XCover returns a policy number. Every other row follows that same pattern, apart from the orange one at the bottom, which is the reverse: that's us calling you, with a claim status update.

Two design decisions are worth calling out.

First, the browser never talks to XCover. Every request is signed with a secret, and that secret must stay on your servers. So the calls come from your backend, right where your PSS integration lives.

Second, every request is signed. The bottom-left box summarises it, and I'll walk through the actual headers on a live call in a moment. The short version: the secret is never sent; it's used to compute a signature over the current time, and because the time is part of it, a captured request can't be replayed later. If you've verified a webhook signature before, it's the same idea pointing the other way.

### What you're about to see (30 sec)

**[Switch to the app, checkout page]**

This is a KLM-style checkout I built against the XCover sandbox. The sandbox is a full copy of the platform for testing: the calls are real, the policies are real records in that environment, and no money moves.

The panel on the right is an API inspector. Every call to XCover appears there with its status, its response time, and the raw request and response, so you can validate everything I say.

One thing to be upfront about. Claims run on XClaim, which this sandbox access doesn't include. So for the claim webhook, the sender is a stand-in that posts the documented payload. The receiving endpoint, the signature check and the stored status are real, and those are the parts you would build.

### The first call: create offer (1 min)

**[Point at the first row in the inspector]**

When the page loaded, the backend asked XCover for an offer: Amsterdam to New York, return, two adults, a customer in the Netherlands paying in euros. There's the result: status 200, and the response time next to it.

### The headers on every call (2 min)

**[Expand the row; open "Request headers"]**

Before the body, look at the headers, because this is what your backend has to produce for every call to XCover. There are four that matter.

**[Point at Content-Type]**

`Content-Type: application/json`. The body is JSON. Nothing special.

**[Point at Date]**

`Date`. The current time in GMT, in the standard HTTP date format. It looks ordinary, but it's the input to the signature, so it has to be generated fresh for each request.

**[Point at X-Api-Key]**

`X-Api-Key`. This is your API key. It identifies who is calling, like a username. It's masked on screen, but it's sent in full to XCover.

**[Point at Authorization]**

`Authorization`. This is the one that takes work. It has three parts: `keyId`, which is the API key again; `algorithm`, which is `hmac-sha512`; and `signature`.

The signature is built in four steps. Take the Date header. Put the text `date: ` in front of it. Run HMAC-SHA512 over that text using your API secret as the key. Then base64-encode the result and URL-encode it.

Notice what is not in these headers: the secret. It never leaves your server. We hold the same secret, repeat those four steps with the Date you sent, and compare. If the signatures match, the request is accepted. If they don't, you get a 401.

So the three credentials have three different jobs. The partner code is in the URL and says which account. The API key is in a header and says who is calling. The secret is never sent and proves it.

**[Point at X-API-Error-Version, if asked]**

There's one optional header, `X-API-Error-Version: v2`, which asks for more detailed error messages. I'd recommend it: it's how I found the required trip fields.

And on the confirm call you'll see one more, the idempotency key, which I'll come back to.

That's all the authentication there is. No token to fetch first, no session to keep alive, no expiry to manage. One function builds these headers, and every call uses it.

### The request and response (2 min)

**[Open "Request body"]**

This is what we sent. The customer's currency, language and country. Then the trip: dates, departure and destination country, total cost, travellers, your booking reference, the flights. That's the itinerary data you already have at this point in the booking.

**[Scroll to the response body]**

And this is what came back. A price. The benefits, as display text. An exclusion. A link to the policy wording. Now look at the card on the left: every word on it comes from this response. Nothing about the product is hard-coded in the page, which means when the product or the wording changes, your front end doesn't.

**[Click United Kingdom]**

Now the same trip for a customer in the UK. One new call. The price is in pounds, and the cover limits in the benefit text are in pounds too. Same code, same integration. In the request, three values changed: currency, country, and the trip cost.

I'll be straightforward on language: this sandbox has English content only, so I can't show you Dutch today. Translated content is set up per partner on our side and arrives through the same response.

**[Switch back to Netherlands; change Adults to 3, then set Departure date to Friday 9 July and Return date to Sunday 25 July]**

And the price follows the itinerary. A third traveller, a new offer, a new price. Then a summer trip: the fare goes up, which is my own stand-in fare rule, and that new trip cost goes to XCover, which returns a new insurance price. The flight price is mine; the insurance price is always theirs. Nothing is cached or looked up from a table on your side: each change is one call, and you can see how long each took.

**[Point at Partner view]**

This box is not something a customer would see. It's your side of the same response: the commission KLM earns if this policy is sold. That's the ancillary revenue line, per offer, straight from the API. The percentage here is the sandbox's; the real one is commercial.

**[Set Adults back to 2 and the dates back to 10 and 17 March]**

Eligibility works on this same call. This product is configured for European customers. If I sent a customer country outside Europe, the API would return no matching offer, and the page would simply show no insurance card.

### Purchase (2 min)

**[Select "Yes, protect my trip"]**

The customer adds protection. The basket updates: flights plus insurance, one total.

**[Click Pay; point at the new row]**

In production this is where Adyen authorises the payment. Once it has, the backend calls confirm. There it is: a policy number, status confirmed.

**[Expand the row; point at the headers]**

One header to notice: the idempotency key. If the network drops right after you send confirm, you don't know whether a policy was created. Resend with the same key and you get the original result back, never a second policy. That makes retries safe, which matters for your availability concern.

If the customer had declined instead, the backend would call opt-out. It tells us the offer was seen and not taken, which feeds pricing and conversion analysis on our side.

### After the sale (4 min)

**[Click Manage my booking]**

Now we're after the sale. This is where your PSS constraint comes in.

**[Click Change return date; pick a date one week later; click Check price]**

The customer has rebooked their return a week later. Before anything changes, the backend asks XCover what that does to the policy. And there's the answer: the new price and the difference.

**[Point at the row in the log]**

That was a preview. Nothing has been modified yet. You can show the customer the difference alongside the fare change and collect both in one payment.

**[Click Confirm change]**

Now it's applied. The policy price and dates on the page match the trip again.

**[Click Make a claim; leave "Airline lost my bag"; submit]**

Move forward a few weeks. The trip happened and the airline lost a bag. The customer files the claim with XCover, not with KLM. What you receive is this.

**[Expand the webhook row; point at the header and payload]**

A POST to your endpoint. The claim reference, the policy number so you can match it to the booking, and the status: "We've received your claim". And this header is the signature, computed over the body with a key you chose. Our endpoint checked it before storing anything. A request with a wrong or missing signature gets a 401.

**[Click Next claim update twice]**

As the claim moves, more updates arrive: being checked, then approved. Your support team and the customer both see it here. Nobody had to contact Cover Genius.

### Cancellation and failure (2 min)

**[Go back to checkout; buy again or use the confirmation screen; click Cancel trip]**

Last lifecycle step. The trip is cancelled in your PSS, and that event triggers a cancel call. Status cancelled, and the refund amount comes back in the response, so your refund to the customer and ours stay aligned.

**[Click Start a new booking; in Partner view, tick "Delay XCover's response by 5 seconds"]**

And the failure case. The sandbox is behaving today, so I've added a switch that makes my backend wait five seconds before calling XCover. The offer call has a three-second limit.

**[Point at the red row in the inspector, then at the page]**

There's the timeout, at three seconds. Look at the page: no insurance card, no error message, and the Pay button works. The customer never knows an offer was attempted.

**[Click Pay]**

Ticket sold. The worst case for KLM is a missed insurance sale. It is never a missed ticket sale. Three seconds is my number for a demo; in production you'd request the offer earlier in the flow and set the limit to suit your page.

**[Untick the box]**

### How this was built (1 min)

A word on how I built this, since it bears on your capacity question. I built it with an AI coding tool, in days, with no prior knowledge of the API.

The part worth sharing is how I verified it. In three places the documentation and the sandbox disagreed: the trip fields for this product weren't documented, a field described as optional turned out to be required, and two pages described the signature differently. Each time I settled it the same way, by calling the live API and reading the response. The inspector you've been looking at is that method made visible. On top of that there are 48 automated tests covering the signing, the masking of credentials, the input checks and the webhook signature.

For your team, with a Solutions Engineer alongside to answer exactly those questions up front, I'd expect this to be a small, well-bounded piece of work.

---

## Close (1 min)

**[Back to the architecture slide]**

To bring it back to what you asked for.

The technical advantage: one integration for every market, covering the whole policy lifecycle.

The size of the work: six API calls and one signing function on your backend, an offer card in your checkout, and one webhook endpoint.

Your constraints: insurance never blocks checkout; pricing and eligibility come from the itinerary in real time; the PSS stays the source of truth through cancel and modify; payment stays in Adyen; and claim status reaches you by signed webhook.

The next step I'd suggest is a working session with your engineers to map your PSS events and your Adyen flow onto these calls, and to agree the trip fields for your schema.

I'd be glad to take your questions.

---

## 4. Q&A: short answers to have ready

**How much of what we saw was live?**
The offer, confirm, opt-out, cancel and both modify calls were live against the sandbox. The claim webhook's sender was a stand-in, because claims run on XClaim; the receiving endpoint and signature check were real.

**What response time should we plan for?**
What you saw in the inspector was a sandbox from my laptop, so treat it as indicative only. For production figures and availability commitments I'd bring our platform team's numbers rather than quote from memory. The design point stands either way: fetch early, time out, hide on failure.

**What if confirm fails after the customer has paid?**
Retry with the same idempotency key. If it still fails, the customer has their flight and has not been charged for insurance if you authorise and capture accordingly; you can also confirm with payment pending and finalise once Adyen settles.

**How do we tie this into Adyen exactly?**
One basket, one authorisation. Confirm the policy when Adyen's authorisation succeeds. For refunds on cancellation or a cheaper date change, the API returns the amount and you refund through Adyen as part of the same booking.

**How does our PSS trigger cancel and modify?**
Your backend listens to PSS change events and maps them: cancelled trip to cancel, changed dates to modify with a preview first. We'd define that mapping together in the working session.

**How do we know a webhook is really from you?**
Every webhook is signed with a shared key. You recompute the signature over the body and compare. Reject anything that doesn't match, and reply with a 2xx only once you've stored the update; otherwise we resend.

**Can this work in the mobile app?**
Yes. The app calls your backend exactly as the website does. The secret never ships in the app.

**Where did the AI get it wrong?**
It guessed field names that didn't exist and trusted the docs where the sandbox behaved differently. I caught those by testing each call live, and I kept a record of the verified contract so later work started from facts.

**What would you add with more time?**
Date and passenger changes in the checkout before payment, the pending-payment flow with a real Adyen test account, booking webhooks, a persistent store, and a live XClaim connection.

---

## Facts to check before presenting (⚠)

- The number of countries and markets where Cover Genius is licensed or authorised, if you want to quote one.
- Any partner names, claim payout times or satisfaction scores you add from the deck template. Use the template's figures, not memory.
- Whether Dutch content and booking webhooks can be enabled for a real KLM setup; the script only says they are configured on the Cover Genius side.
- Current prices in the demo: they change with the dates, so read them off the screen rather than quoting a number.
