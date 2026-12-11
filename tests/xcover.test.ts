import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSafeId, toResponse, xcoverRequest } from "@/lib/xcover";
import { sentRequest, stubEnv, stubFetch, TEST_ENV } from "./helpers";

beforeEach(stubEnv);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("xcoverRequest signing", () => {
  it("signs 'date: <Date header>' with HMAC-SHA512 and sends the three auth headers", async () => {
    const fetchMock = stubFetch();
    await xcoverRequest("POST", "/partners/TEST1/offers/", { a: 1 });
    const { url, headers } = sentRequest(fetchMock);

    expect(url).toBe("https://xcover.test/x/partners/TEST1/offers/");
    expect(headers["X-Api-Key"]).toBe(TEST_ENV.XCOVER_API_KEY);
    // RFC 822 date with a zero-padded day, e.g. "Thu, 04 Nov 2021 18:07:11 GMT"
    expect(headers.Date).toMatch(/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/);

    const expectedSignature = encodeURIComponent(
      createHmac("sha512", TEST_ENV.XCOVER_API_SECRET).update(`date: ${headers.Date}`).digest("base64")
    );
    expect(headers.Authorization).toBe(
      `Signature keyId="${TEST_ENV.XCOVER_API_KEY}",algorithm="hmac-sha512",signature="${expectedSignature}"`
    );
  });

  it("sends the body as JSON and no body when none is given", async () => {
    const withBody = stubFetch();
    await xcoverRequest("POST", "/a", { hello: "world" });
    expect(sentRequest(withBody).body).toEqual({ hello: "world" });

    const withoutBody = stubFetch();
    await xcoverRequest("POST", "/b");
    expect(sentRequest(withoutBody).init.body).toBeUndefined();
  });

  it("fails clearly when a credential is missing", async () => {
    vi.stubEnv("XCOVER_API_SECRET", "");
    stubFetch();
    await expect(xcoverRequest("POST", "/a")).rejects.toThrow("XCOVER_API_SECRET");
  });
});

describe("xcoverRequest result", () => {
  it("returns the parsed response and a debug record on success", async () => {
    stubFetch(200, { id: "offer-1" });
    const result = await xcoverRequest("POST", "/a", { x: 1 });

    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ id: "offer-1" });
    expect(result.debug).toMatchObject({
      method: "POST",
      url: "https://xcover.test/x/a",
      requestBody: { x: 1 },
      status: 200,
      responseBody: { id: "offer-1" },
    });
    expect(result.debug.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("never exposes the API key, secret or signature in the debug record", async () => {
    stubFetch();
    const { debug } = await xcoverRequest("POST", "/a");
    const visible = JSON.stringify(debug);

    expect(visible).not.toContain(TEST_ENV.XCOVER_API_KEY);
    expect(visible).not.toContain(TEST_ENV.XCOVER_API_SECRET);
    expect(debug.requestHeaders.Authorization).toContain('signature="…"');
  });

  it("treats an empty 204 response as success with no data", async () => {
    stubFetch(204, null);
    const result = await xcoverRequest("POST", "/a");
    expect(result.ok).toBe(true);
    expect(result.data).toBeNull();
  });

  it("reports a validation error from XCover as not ok and keeps its status and body", async () => {
    stubFetch(422, { code: "offer_validation_request_invalid" });
    const result = await xcoverRequest("POST", "/a");
    expect(result.ok).toBe(false);
    expect(result.debug.status).toBe(422);
    expect(toResponse(result).status).toBe(422);
  });

  it("stops waiting once its timeout passes, even before the request is sent", async () => {
    const fetchMock = stubFetch();
    const result = await xcoverRequest("POST", "/a", {}, { timeoutMs: 20, delayMs: 500 });

    expect(result.ok).toBe(false);
    expect(result.debug.status).toBe(0);
    expect(result.data).toEqual({ error: "TimeoutError" });
    expect(result.debug.latencyMs).toBeLessThan(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("turns a timeout into status 0 and a 504 for the browser, without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    }));
    const result = await xcoverRequest("POST", "/a");

    expect(result.ok).toBe(false);
    expect(result.debug.status).toBe(0);
    expect(result.data).toEqual({ error: "TimeoutError" });
    expect(toResponse(result).status).toBe(504);
  });
});

describe("isSafeId", () => {
  it("accepts XCover offer and booking IDs", () => {
    expect(isSafeId("20314987-b520-4bf4-ab71-b24f69ab8b2e")).toBe(true);
    expect(isSafeId("V4FVB-VQZ6G-INS")).toBe(true);
  });

  it("rejects values that could change the request path", () => {
    for (const bad of ["../bookings", "a/b", "a?b=1", "", undefined, 42, "x".repeat(65)]) {
      expect(isSafeId(bad)).toBe(false);
    }
  });
});
