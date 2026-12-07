import { vi } from "vitest";

// Fake credentials: the tests never call the real XCover API.
export const TEST_ENV = {
  XCOVER_BASE_URL: "https://xcover.test/x",
  XCOVER_PARTNER_CODE: "TEST1",
  XCOVER_API_KEY: "test-api-key-1234567890",
  XCOVER_API_SECRET: "test-secret",
  XCOVER_SCHEMA: "travel-test-schema",
  XCLAIM_WEBHOOK_KEY: "test-webhook-key",
};

export function stubEnv() {
  for (const [name, value] of Object.entries(TEST_ENV)) vi.stubEnv(name, value);
}

/** Replace global fetch with a fake that answers with the given status and body. */
export function stubFetch(status = 200, body: unknown = { id: "abc" }) {
  const text = body === null ? "" : JSON.stringify(body);
  const mock = vi.fn<(url: string, init: RequestInit) => Promise<{ status: number; text: () => Promise<string> }>>(
    async () => ({ status, text: async () => text })
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}

/** The URL, options, headers and parsed JSON body of the first call made to the fake fetch. */
export function sentRequest(mock: ReturnType<typeof stubFetch>) {
  const [url, init] = mock.mock.calls[0];
  return {
    url,
    init,
    headers: init.headers as Record<string, string>,
    body: init.body ? JSON.parse(init.body as string) : undefined,
  };
}

/** Build the Request object a route handler receives. */
export function postJson(body: unknown): Request {
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
