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
    expect(url).toBe("https://xcover.test/x/partners/TEST1/offers/");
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
    expect(body.context.trip.total_cost).toBe(1265);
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
    expect(body.policyholder).toMatchObject({ country: "NL" });
    expect(body.policyholder.email).toContain("@");
    expect(body.policyholder).toHaveProperty("phone", null);
    expect(headers["x-idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect((await res.json()).data.status).toBe("CONFIRMED");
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
