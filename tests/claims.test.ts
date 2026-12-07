import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/webhooks/claims/route";
import { signBody, verifySignature } from "@/lib/claims";
import { stubEnv, TEST_ENV } from "./helpers";

const KEY = TEST_ENV.XCLAIM_WEBHOOK_KEY;

function claimBody(bookingReference: string, externalStatus = "SUBMITTED") {
  return JSON.stringify({
    event: "claim.status-category-update",
    payload: {
      id: "099c4df7-cf47-4fb8-baf7-4a1d64d1fd56",
      claimReference: "HVGCU-B78QJ-CLA",
      bookingReference,
      statusCategory: { externalStatus, externalLabel: "We've received your claim" },
      claimDetails: [],
    },
  });
}

function webhook(body: string, signature: string | null) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (signature) headers["XClaim-Signature"] = signature;
  return new Request("http://localhost/api/webhooks/claims", { method: "POST", headers, body });
}

async function storedEvents(bookingReference: string) {
  const res = await GET(new Request(`http://localhost/api/webhooks/claims?bookingReference=${bookingReference}`));
  return (await res.json()).events;
}

beforeEach(stubEnv);
afterEach(() => vi.unstubAllEnvs());

describe("verifySignature", () => {
  const body = claimBody("AAAAA-BBBBB-INS");

  it("accepts a hex or a base64 HMAC-SHA256 of the raw body", () => {
    const digest = createHmac("sha256", KEY).update(body).digest();
    expect(verifySignature(body, "sha256=" + digest.toString("hex"), KEY)).toBe(true);
    expect(verifySignature(body, "sha256=" + digest.toString("base64"), KEY)).toBe(true);
  });

  it("rejects a signature made with a different key", () => {
    expect(verifySignature(body, signBody(body, "someone-elses-key"), KEY)).toBe(false);
  });

  it("rejects a body that was changed after signing", () => {
    const signature = signBody(body, KEY);
    expect(verifySignature(body.replace("SUBMITTED", "APPROVED_FULFILLED"), signature, KEY)).toBe(false);
  });

  it("rejects a missing or malformed header", () => {
    expect(verifySignature(body, null, KEY)).toBe(false);
    expect(verifySignature(body, "abc", KEY)).toBe(false);
    expect(verifySignature(body, "sha256=", KEY)).toBe(false);
  });
});

describe("POST /api/webhooks/claims", () => {
  it("stores a correctly signed claim update and answers 200", async () => {
    const body = claimBody("STORE-TEST1-INS", "UNDER_ASSESSMENT");
    const res = await POST(webhook(body, signBody(body, KEY)));

    expect(res.status).toBe(200);
    const events = await storedEvents("STORE-TEST1-INS");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      claimReference: "HVGCU-B78QJ-CLA",
      bookingReference: "STORE-TEST1-INS",
      externalStatus: "UNDER_ASSESSMENT",
    });
  });

  it("rejects an unsigned or wrongly signed request with 401 and stores nothing", async () => {
    const body = claimBody("REJECT-TEST-INS");

    expect((await POST(webhook(body, null))).status).toBe(401);
    expect((await POST(webhook(body, signBody(body, "wrong-key")))).status).toBe(401);
    expect(await storedEvents("REJECT-TEST-INS")).toEqual([]);
  });

  it("rejects a signed body that is not a claim event with 400", async () => {
    const body = JSON.stringify({ event: "claim.status-category-update", payload: {} });
    expect((await POST(webhook(body, signBody(body, KEY)))).status).toBe(400);
  });

  it("keeps updates for different bookings apart", async () => {
    const a = claimBody("APART-AAAAA-INS");
    const b = claimBody("APART-BBBBB-INS");
    await POST(webhook(a, signBody(a, KEY)));
    await POST(webhook(b, signBody(b, KEY)));

    expect(await storedEvents("APART-AAAAA-INS")).toHaveLength(1);
    expect(await storedEvents("APART-BBBBB-INS")).toHaveLength(1);
  });
});
