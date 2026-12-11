import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listBookings } from "@/app/api/bookings/route";
import { POST as cancel } from "@/app/api/cancel/route";
import { POST as claims } from "@/app/api/claims/route";
import { POST as confirm } from "@/app/api/confirm/route";
import { POST as webhookReceiver } from "@/app/api/webhooks/claims/route";
import { postJson, stubEnv, stubFetch } from "./helpers";

const OFFER_ID = "20314987-b520-4bf4-ab71-b24f69ab8b2e";
const QUOTE_ID = "0978d69b-8bd5-458e-9d95-8988ee8ecc5e";

/** Buy a policy through the confirm route, with XCover faked. */
async function buyPolicy(id: string, market = "NL") {
  stubFetch(200, { id, status: "CONFIRMED", total_price: 162.68 });
  await confirm(postJson({ market, offerId: OFFER_ID, quoteId: QUOTE_ID }));
}

/** Deliver outgoing webhooks straight to the real receiver handler, as the HTTP hop would. */
function deliverWebhooksToReceiver() {
  const sent: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return webhookReceiver(new Request(url, init));
  }));
  return sent;
}

async function bookingFromList(id: string) {
  const res = await listBookings(new Request("http://localhost/api/bookings"));
  const { bookings } = await res.json();
  return bookings.find((b: { id: string }) => b.id === id);
}

beforeEach(stubEnv);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("bookings list", () => {
  it("lists a policy after it is confirmed", async () => {
    await buyPolicy("LIST1-AAAAA-INS", "GB");
    expect(await bookingFromList("LIST1-AAAAA-INS")).toMatchObject({
      market: "GB",
      status: "CONFIRMED",
      totalPrice: 162.68,
      claims: [],
    });
  });

  it("does not list a policy when XCover rejects the confirm", async () => {
    stubFetch(422, { id: "LIST2-FAILED-INS", code: "offer_validation_request_invalid" });
    await confirm(postJson({ market: "NL", offerId: OFFER_ID, quoteId: QUOTE_ID }));
    expect(await bookingFromList("LIST2-FAILED-INS")).toBeUndefined();
  });

  it("marks the policy cancelled after a successful cancel", async () => {
    await buyPolicy("LIST3-CANCL-INS");
    stubFetch(200, { status: "CANCELLED" });
    await cancel(postJson({ bookingId: "LIST3-CANCL-INS" }));
    expect((await bookingFromList("LIST3-CANCL-INS")).status).toBe("CANCELLED");
  });
});

describe("POST /api/claims", () => {
  it("files a claim and delivers a signed SUBMITTED webhook that the receiver stores", async () => {
    await buyPolicy("CLAIM-AAAAA-INS");
    const sent = deliverWebhooksToReceiver();

    const res = await claims(postJson({ bookingId: "CLAIM-AAAAA-INS", amount: 450, description: "Airline lost my bag" }));
    const json = await res.json();

    expect(json.ok).toBe(true);
    expect(json.debug.status).toBe(200);
    expect(sent[0].url).toBe("http://localhost/api/webhooks/claims");
    expect((sent[0].init.headers as Record<string, string>)["XClaim-Signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(json.debug.requestBody.payload).toMatchObject({
      bookingReference: "CLAIM-AAAAA-INS",
      amount: "450.00",
      currency: "EUR",
      statusCategory: { externalStatus: "SUBMITTED" },
    });

    const booking = await bookingFromList("CLAIM-AAAAA-INS");
    expect(booking.claims).toHaveLength(1);
    expect(booking.claims[0]).toMatchObject({ amount: 450, description: "Airline lost my bag" });
    expect(booking.claims[0].claimReference).toMatch(/-CLA$/);
    expect(booking.claims[0].events.map((e: { externalStatus: string }) => e.externalStatus)).toEqual(["SUBMITTED"]);
  });

  it("moves an existing claim through assessment to approved, then refuses further updates", async () => {
    await buyPolicy("CLAIM-BBBBB-INS");
    deliverWebhooksToReceiver();
    await claims(postJson({ bookingId: "CLAIM-BBBBB-INS", amount: 100, description: "Delayed bag" }));
    const { claimReference } = (await bookingFromList("CLAIM-BBBBB-INS")).claims[0];

    await claims(postJson({ claimReference }));
    await claims(postJson({ claimReference }));
    const afterFinal = await claims(postJson({ claimReference }));

    const statuses = (await bookingFromList("CLAIM-BBBBB-INS")).claims[0].events.map(
      (e: { externalStatus: string }) => e.externalStatus
    );
    expect(statuses).toEqual(["SUBMITTED", "UNDER_ASSESSMENT", "APPROVED_FULFILLED"]);
    expect(afterFinal.status).toBe(400);
  });

  it("rejects a claim for an unknown booking, a bad amount or an empty description", async () => {
    await buyPolicy("CLAIM-CCCCC-INS");
    const sent = deliverWebhooksToReceiver();
    const attempt = async (body: unknown) => (await claims(postJson(body))).status;

    expect(await attempt({ bookingId: "NOPE1-NOPE1-INS", amount: 10, description: "x" })).toBe(400);
    expect(await attempt({ bookingId: "CLAIM-CCCCC-INS", amount: 0, description: "x" })).toBe(400);
    expect(await attempt({ bookingId: "CLAIM-CCCCC-INS", amount: "abc", description: "x" })).toBe(400);
    expect(await attempt({ bookingId: "CLAIM-CCCCC-INS", amount: 10, description: "   " })).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it("rejects a claim on a cancelled policy", async () => {
    await buyPolicy("CLAIM-DDDDD-INS");
    stubFetch(200, { status: "CANCELLED" });
    await cancel(postJson({ bookingId: "CLAIM-DDDDD-INS" }));

    const res = await claims(postJson({ bookingId: "CLAIM-DDDDD-INS", amount: 10, description: "x" }));
    expect(res.status).toBe(400);
  });
});

describe("POST /api/reset", () => {
  it("removes stored bookings, claims and claim updates", async () => {
    const { POST: reset } = await import("@/app/api/reset/route");
    await buyPolicy("RESET-AAAAA-INS");
    deliverWebhooksToReceiver();
    await claims(postJson({ bookingId: "RESET-AAAAA-INS", amount: 50, description: "Lost bag" }));

    const { cleared } = await (await reset()).json();
    expect(cleared.bookings).toBeGreaterThanOrEqual(1);
    expect(cleared.claims).toBeGreaterThanOrEqual(1);

    const res = await listBookings(new Request("http://localhost/api/bookings"));
    expect((await res.json()).bookings).toEqual([]);
  });
});

describe("date change (modify booking)", () => {
  async function routes() {
    const { POST: preview } = await import("@/app/api/modify/preview/route");
    const { POST: confirmChange } = await import("@/app/api/modify/confirm/route");
    return { preview, confirmChange };
  }

  it("asks XCover to price the new return date using the flat modify field names", async () => {
    const { preview } = await routes();
    await buyPolicy("MODIF-AAAAA-INS");
    const fetchMock = stubFetch(200, { update_id: "upd-AAAAA", total_price: 226.62, total_price_diff: 63.94 });

    const res = await preview(postJson({ bookingId: "MODIF-AAAAA-INS", returnDate: "2027-03-25" }));
    const [url, init] = fetchMock.mock.calls[0];

    expect(init.method).toBe("PATCH");
    expect(url).toBe("https://xcover.test/x/partners/TEST1/bookings/MODIF-AAAAA-INS/quote_for_update");
    expect(JSON.parse(init.body as string)).toEqual({
      quotes: [{
        id: QUOTE_ID,
        update_fields: { trip_start_date: "2027-03-10T10:00:00Z", trip_end_date: "2027-03-25T05:30:00Z" },
      }],
    });
    expect((await res.json()).data.total_price_diff).toBe(63.94);
    // A preview changes nothing
    expect(await bookingFromList("MODIF-AAAAA-INS")).toMatchObject({ totalPrice: 162.68, tripEnd: "2027-03-18T05:30:00Z" });
  });

  it("applies the change on confirm and stores the new price and return date", async () => {
    const { preview, confirmChange } = await routes();
    await buyPolicy("MODIF-BBBBB-INS");
    stubFetch(200, { update_id: "upd-BBBBB", total_price: 226.62, total_price_diff: 63.94 });
    await preview(postJson({ bookingId: "MODIF-BBBBB-INS", returnDate: "2027-03-25" }));

    const fetchMock = stubFetch(201, { status: "CONFIRMED", total_price: 226.62 });
    const res = await confirmChange(postJson({ updateId: "upd-BBBBB" }));

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://xcover.test/x/partners/TEST1/bookings/MODIF-BBBBB-INS/confirm_update/upd-BBBBB/"
    );
    expect(res.status).toBe(200);
    expect(await bookingFromList("MODIF-BBBBB-INS")).toMatchObject({ totalPrice: 226.62, tripEnd: "2027-03-25T05:30:00Z" });
  });

  it("will not apply the same priced change twice", async () => {
    const { preview, confirmChange } = await routes();
    await buyPolicy("MODIF-CCCCC-INS");
    stubFetch(200, { update_id: "upd-CCCCC", total_price: 200, total_price_diff: 37.32 });
    await preview(postJson({ bookingId: "MODIF-CCCCC-INS", returnDate: "2027-03-22" }));
    stubFetch(201, { status: "CONFIRMED", total_price: 200 });
    await confirmChange(postJson({ updateId: "upd-CCCCC" }));

    const fetchMock = stubFetch(201, {});
    expect((await confirmChange(postJson({ updateId: "upd-CCCCC" }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the stored booking unchanged when XCover rejects the confirm", async () => {
    const { preview, confirmChange } = await routes();
    await buyPolicy("MODIF-DDDDD-INS");
    stubFetch(200, { update_id: "upd-DDDDD", total_price: 300, total_price_diff: 137.32 });
    await preview(postJson({ bookingId: "MODIF-DDDDD-INS", returnDate: "2027-04-01" }));

    stubFetch(422, { code: "update_failed" });
    await confirmChange(postJson({ updateId: "upd-DDDDD" }));
    expect(await bookingFromList("MODIF-DDDDD-INS")).toMatchObject({ totalPrice: 162.68, tripEnd: "2027-03-18T05:30:00Z" });
  });

  it("rejects an unknown booking, a malformed date and a return before departure without calling XCover", async () => {
    const { preview } = await routes();
    await buyPolicy("MODIF-EEEEE-INS");
    const fetchMock = stubFetch();
    const attempt = async (body: unknown) => (await preview(postJson(body))).status;

    expect(await attempt({ bookingId: "NOPE2-NOPE2-INS", returnDate: "2027-03-25" })).toBe(400);
    expect(await attempt({ bookingId: "MODIF-EEEEE-INS", returnDate: "25/03/2027" })).toBe(400);
    expect(await attempt({ bookingId: "MODIF-EEEEE-INS", returnDate: "2027-03-09" })).toBe(400);
    expect(await attempt({ bookingId: "MODIF-EEEEE-INS", returnDate: "2027-03-18" })).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
