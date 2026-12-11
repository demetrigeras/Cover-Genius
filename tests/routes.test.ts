import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as cancel } from "@/app/api/cancel/route";
import { POST as confirm } from "@/app/api/confirm/route";
import { POST as offer } from "@/app/api/offer/route";
import { POST as optOut } from "@/app/api/opt-out/route";
import { postJson, sentRequest, stubEnv, stubFetch } from "./helpers";

const OFFER_ID = "20314987-b520-4bf4-ab71-b24f69ab8b2e";
const QUOTE_ID = "0978d69b-8bd5-458e-9d95-8988ee8ecc5e";

beforeEach(stubEnv);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/offer", () => {
  it("creates an offer for the Netherlands in EUR", async () => {
    const fetchMock = stubFetch(200, { id: OFFER_ID });
    const res = await offer(postJson({ market: "NL" }));
    const { url, init, body } = sentRequest(fetchMock);

    expect(init.method).toBe("POST");
    // extra_fields=commission asks XCover to include the partner commission in the offer
    expect(url).toBe("https://xcover.test/x/partners/TEST1/offers/?extra_fields=commission");
    expect(body.schema).toBe("travel-test-schema");
    expect(body.customer).toEqual({ currency: "EUR", language: "en", country: "NL" });
    expect(body.context.trip).toMatchObject({ destination_country: "US", is_return: true, total_cost: 1480 });
    expect(body.context.travellers.adults).toBe(2);
    expect(body.context.flights).toHaveLength(2);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data).toEqual({ id: OFFER_ID });
    expect(json.debug.status).toBe(200);
  });

  it("creates an offer for the United Kingdom in GBP with the GBP trip cost", async () => {
    const fetchMock = stubFetch();
    await offer(postJson({ market: "GB" }));
    const { body } = sentRequest(fetchMock);

    expect(body.customer).toEqual({ currency: "GBP", language: "en", country: "GB" });
    expect(body.context.trip.total_cost).toBe(1265.4); // 1480 EUR at 0.855
  });

  it("sends the checkout language to XCover, separately from the market", async () => {
    const fetchMock = stubFetch();
    await offer(postJson({ market: "GB", language: "nl" }));
    const { body } = sentRequest(fetchMock);

    expect(body.customer).toEqual({ currency: "GBP", language: "nl", country: "GB" });
  });

  it("rejects a language the checkout does not offer", async () => {
    const fetchMock = stubFetch();
    const res = await offer(postJson({ market: "NL", language: "de" }));

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the chosen destination: London goes out as GB, with its own fare", async () => {
    const fetchMock = stubFetch();
    await offer(postJson({ market: "NL", destination: "LHR" }));
    const { body } = sentRequest(fetchMock);

    expect(body.context.trip).toMatchObject({ departure_country: "NL", destination_country: "GB", total_cost: 380 });
    expect(body.context.flights.map((f: { departure_country: string }) => f.departure_country)).toEqual(["NL", "GB"]);
  });

  it("prices the trip the customer chose: more travellers and different dates", async () => {
    const fetchMock = stubFetch();
    // Friday 9 July to Sunday 25 July: summer (x1.4) and busy weekdays (x1.2) on both flights
    await offer(postJson({ market: "NL", adults: 3, departDate: "2027-07-09", returnDate: "2027-07-25" }));
    const { body } = sentRequest(fetchMock);

    expect(body.context.travellers.adults).toBe(3);
    expect(body.context.trip.total_cost).toBe(3729.6); // 3 adults x 2 flights x 370 x 1.4 x 1.2
    expect(body.context.trip.start_date).toBe("2027-07-09T10:00:00Z");
    expect(body.context.trip.end_date).toBe("2027-07-26T05:30:00Z"); // lands the morning after the return flight
    expect(body.context.flights[0]).toMatchObject({
      departure_datetime: "2027-07-09T10:00:00Z",
      arrival_datetime: "2027-07-09T18:20:00Z",
    });
    expect(body.context.flights[1]).toMatchObject({
      departure_datetime: "2027-07-25T22:00:00Z",
      arrival_datetime: "2027-07-26T05:30:00Z",
    });
  });

  it("charges less for a quiet Tuesday in February than for the default March trip", async () => {
    const fetchMock = stubFetch();
    await offer(postJson({ market: "NL", departDate: "2027-02-02", returnDate: "2027-02-09" }));
    const { body } = sentRequest(fetchMock);

    expect(body.context.trip.total_cost).toBe(1132.2); // 2 adults x 2 flights x 370 x 0.85 x 0.9
  });

  it("rejects an impossible trip without calling XCover", async () => {
    const fetchMock = stubFetch();
    const attempt = async (body: unknown) => (await offer(postJson(body))).status;

    expect(await attempt({ market: "NL", adults: 0 })).toBe(400);
    expect(await attempt({ market: "NL", adults: 9 })).toBe(400);
    expect(await attempt({ market: "NL", adults: 1.5 })).toBe(400);
    expect(await attempt({ market: "NL", returnDate: "2027-03-09" })).toBe(400); // before departure
    expect(await attempt({ market: "NL", returnDate: "next week" })).toBe(400);
    expect(await attempt({ market: "NL", destination: "SYD" })).toBe(400); // not a listed destination
    expect(await attempt({ market: "NL", departDate: "2027-03-17", returnDate: "2027-03-17" })).toBe(400); // same day
    expect(await attempt({ market: "NL", departDate: "2026-03-10", returnDate: "2026-03-17" })).toBe(400); // before the sales window
    expect(await attempt({ market: "NL", departDate: "2027-03-10", returnDate: "2027-09-01" })).toBe(400); // over 90 days
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives up on a slow offer after 3 seconds and answers 504 instead of hanging the checkout", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = stubFetch();
      const pending = offer(postJson({ market: "NL", delayMs: 5000 }));
      await vi.advanceTimersByTimeAsync(3100);
      const res = await pending;

      expect(res.status).toBe(504);
      expect((await res.json()).ok).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects an unknown market without calling XCover", async () => {
    const fetchMock = stubFetch();
    const res = await offer(postJson({ market: "US" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes an XCover error status through with the debug record", async () => {
    stubFetch(422, { code: "offer_not_found_no_match_context" });
    const res = await offer(postJson({ market: "NL" }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.debug.responseBody.code).toBe("offer_not_found_no_match_context");
  });
});

describe("POST /api/confirm", () => {
  it("confirms the quote with a policyholder and an idempotency key", async () => {
    const fetchMock = stubFetch(200, { id: "V4FVB-VQZ6G-INS", status: "CONFIRMED" });
    const res = await confirm(postJson({ market: "NL", offerId: OFFER_ID, quoteId: QUOTE_ID }));
    const { url, headers, body } = sentRequest(fetchMock);

    expect(url).toBe(`https://xcover.test/x/partners/TEST1/offers/${OFFER_ID}/confirm/`);
    expect(body.quotes[0].id).toBe(QUOTE_ID);
    expect(body.quotes[0].insured).toHaveLength(2);
    expect(body.quotes[0].insured[0]).toEqual({ first_name: "Sanne", last_name: "de Vries" });
    expect(body.policyholder).toMatchObject({ country: "NL" });
    expect(body.policyholder.email).toContain("@");
    expect(body.policyholder).toHaveProperty("phone", null);
    expect(headers["x-idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect((await res.json()).data.status).toBe("CONFIRMED");
  });

  it("insures every traveller on the booking", async () => {
    const fetchMock = stubFetch();
    await confirm(postJson({ market: "NL", offerId: OFFER_ID, quoteId: QUOTE_ID, adults: 4 }));
    expect(sentRequest(fetchMock).body.quotes[0].insured).toHaveLength(4);
  });

  it("reuses the caller's idempotency key so a retry cannot create a second policy", async () => {
    const fetchMock = stubFetch();
    const idempotencyKey = "11111111-2222-3333-4444-555555555555";
    await confirm(postJson({ market: "GB", offerId: OFFER_ID, quoteId: QUOTE_ID, idempotencyKey }));
    expect(sentRequest(fetchMock).headers["x-idempotency-key"]).toBe(idempotencyKey);
  });

  it("rejects a request without offer and quote IDs", async () => {
    const fetchMock = stubFetch();
    const res = await confirm(postJson({ market: "NL" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/opt-out", () => {
  it("records the opt-out for the offer and handles the empty 204 reply", async () => {
    const fetchMock = stubFetch(204, null);
    const res = await optOut(postJson({ offerId: OFFER_ID }));
    const { url, init } = sentRequest(fetchMock);

    expect(url).toBe(`https://xcover.test/x/partners/TEST1/offers/${OFFER_ID}/opt_out/`);
    expect(init.body).toBeUndefined();
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });

  it("rejects an ID that would change the request path", async () => {
    const fetchMock = stubFetch();
    const res = await optOut(postJson({ offerId: "../../bookings/123" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/cancel", () => {
  it("cancels the booking and returns the refund", async () => {
    const fetchMock = stubFetch(200, { status: "CANCELLED", quotes: [{ refund_value: 162.68 }] });
    const res = await cancel(postJson({ bookingId: "V4FVB-VQZ6G-INS" }));

    expect(sentRequest(fetchMock).url).toBe("https://xcover.test/x/partners/TEST1/bookings/V4FVB-VQZ6G-INS/cancel");
    const json = await res.json();
    expect(json.data.status).toBe("CANCELLED");
    expect(json.data.quotes[0].refund_value).toBe(162.68);
  });

  it("rejects a request without a booking ID", async () => {
    const fetchMock = stubFetch();
    const res = await cancel(postJson({}));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
