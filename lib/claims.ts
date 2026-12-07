// Claim-status webhooks from XClaim (Cover Genius's claims platform).
// Format per the XClaim docs: a POST with JSON { event, payload } and a header
//   XClaim-Signature: sha256=<HMAC-SHA256 of the raw request body, using the webhook key>
// The webhook key is a string the partner chooses and supplies with the webhook URL.
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

export const CLAIM_EVENT = "claim.status-category-update";

/** Status codes and customer-facing labels from the XClaim docs (subset used by the demo). */
export const CLAIM_STATUSES = {
  SUBMITTED: "We've received your claim",
  UNDER_ASSESSMENT: "We are checking your claim details",
  APPROVED_FULFILLED: "Your claim is approved",
} as const;

export type ClaimStatus = keyof typeof CLAIM_STATUSES;

/** The order a simulated claim moves through. */
export const CLAIM_SEQUENCE: ClaimStatus[] = ["SUBMITTED", "UNDER_ASSESSMENT", "APPROVED_FULFILLED"];

/** One status update, as stored by the webhook receiver. */
export type ClaimEvent = {
  receivedAt: string;
  event: string;
  claimReference: string;
  bookingReference: string;
  externalStatus: string;
  externalLabel: string;
};

/** A claim filed through the demo form. In real life this record lives in XClaim, not with the airline. */
export type Claim = {
  id: string;
  claimReference: string;
  bookingReference: string;
  amount: number;
  currency: string;
  description: string;
  createdAt: string;
};

// ---------- Signature ----------

export function webhookKey(): string {
  const key = process.env.XCLAIM_WEBHOOK_KEY;
  if (!key) throw new Error("Missing environment variable XCLAIM_WEBHOOK_KEY (see .env.example)");
  return key;
}

export function signBody(rawBody: string, key: string): string {
  return "sha256=" + createHmac("sha256", key).update(rawBody).digest("hex");
}

/**
 * Check the XClaim-Signature header against the raw body.
 * The docs do not say whether the signature is hex or base64, so both are accepted.
 */
export function verifySignature(rawBody: string, header: string | null, key: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const received = Buffer.from(header.slice("sha256=".length));
  const digest = createHmac("sha256", key).update(rawBody).digest();
  return [digest.toString("hex"), digest.toString("base64")].some((expected) => {
    const candidate = Buffer.from(expected);
    return candidate.length === received.length && timingSafeEqual(candidate, received);
  });
}

// ---------- Receiver side: what the airline stores ----------

/** Pull the fields we use out of a webhook body, or return null if it is not a claim event we understand. */
export function parseClaimEvent(body: unknown): Omit<ClaimEvent, "receivedAt"> | null {
  const b = body as { event?: unknown; payload?: Record<string, unknown> } | null;
  const payload = b?.payload;
  const category = payload?.statusCategory as { externalStatus?: unknown; externalLabel?: unknown } | undefined;
  if (
    typeof b?.event !== "string" ||
    typeof payload?.bookingReference !== "string" ||
    typeof payload?.claimReference !== "string" ||
    typeof category?.externalStatus !== "string"
  ) {
    return null;
  }
  return {
    event: b.event,
    claimReference: payload.claimReference,
    bookingReference: payload.bookingReference,
    externalStatus: category.externalStatus,
    externalLabel: typeof category.externalLabel === "string" ? category.externalLabel : category.externalStatus,
  };
}

type Stores = { __claimEvents?: Map<string, ClaimEvent[]>; __claims?: Map<string, Claim> };
const g = globalThis as Stores;
const eventStore = (g.__claimEvents ??= new Map());
const claimStore = (g.__claims ??= new Map());

export function saveClaimEvent(event: ClaimEvent): void {
  eventStore.set(event.bookingReference, [...(eventStore.get(event.bookingReference) ?? []), event]);
}

export function claimEventsFor(bookingReference: string): ClaimEvent[] {
  return eventStore.get(bookingReference) ?? [];
}

// ---------- Simulated XClaim side ----------

export function createClaim(input: Pick<Claim, "bookingReference" | "amount" | "currency" | "description">): Claim {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const block = () => Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join("");
  const claim: Claim = {
    ...input,
    id: randomUUID(),
    claimReference: `${block()}-${block()}-CLA`,
    createdAt: new Date().toISOString(),
  };
  claimStore.set(claim.claimReference, claim);
  return claim;
}

export function getClaim(claimReference: string): Claim | undefined {
  return claimStore.get(claimReference);
}

export function claimsFor(bookingReference: string): Claim[] {
  return [...claimStore.values()].filter((c) => c.bookingReference === bookingReference);
}

/**
 * SIMULATED SENDER. Plays the part of XClaim: builds a claim webhook in the documented format,
 * signs it, and POSTs it over HTTP to our real receiver. Returns the same { ok, data, debug }
 * shape as the XCover calls so the inspector can show it.
 */
export async function sendClaimWebhook(origin: string, claim: Claim, status: ClaimStatus) {
  const body = JSON.stringify({
    event: CLAIM_EVENT,
    payload: {
      id: claim.id,
      claimReference: claim.claimReference,
      bookingReference: claim.bookingReference,
      statusCategory: { externalStatus: status, externalLabel: CLAIM_STATUSES[status] },
      currency: claim.currency,
      amount: claim.amount.toFixed(2),
      claimDetails: [{ sectionField: { name: "description" }, value: claim.description }],
    },
  });
  const headers = { "Content-Type": "application/json", "XClaim-Signature": signBody(body, webhookKey()) };
  const url = new URL("/api/webhooks/claims", origin).toString();

  const started = performance.now();
  let responseStatus = 0;
  let responseBody: unknown = null;
  try {
    const res = await fetch(url, { method: "POST", headers, body, cache: "no-store" });
    responseStatus = res.status;
    responseBody = await res.json().catch(() => null);
  } catch (error) {
    responseBody = { error: error instanceof Error ? error.name : "request_failed" };
  }

  return {
    ok: responseStatus >= 200 && responseStatus < 300,
    data: responseBody,
    debug: {
      method: "POST",
      url,
      requestHeaders: headers,
      requestBody: JSON.parse(body) as unknown,
      status: responseStatus,
      responseBody,
      latencyMs: Math.round(performance.now() - started),
    },
  };
}

/** Forget every stored claim and claim status update. Returns how many claims were removed. */
export function clearClaims(): number {
  const count = claimStore.size;
  claimStore.clear();
  eventStore.clear();
  return count;
}
