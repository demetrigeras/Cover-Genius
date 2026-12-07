import { claimEventsFor, parseClaimEvent, saveClaimEvent, verifySignature, webhookKey } from "@/lib/claims";

// Webhook receiver: XClaim posts claim status changes here.
export async function POST(request: Request) {
  // Verify against the raw text: re-serialised JSON would not match the signature.
  const rawBody = await request.text();
  if (!verifySignature(rawBody, request.headers.get("XClaim-Signature"), webhookKey())) {
    return Response.json({ received: false, error: "invalid signature" }, { status: 401 });
  }

  let json: unknown = null;
  try {
    json = JSON.parse(rawBody);
  } catch {
    // handled below as an invalid payload
  }
  const event = parseClaimEvent(json);
  if (!event) return Response.json({ received: false, error: "invalid payload" }, { status: 400 });

  saveClaimEvent({ ...event, receivedAt: new Date().toISOString() });
  return Response.json({ received: true }); // XClaim re-sends unless it gets a 2xx
}

// What "Manage my booking" would read: the claim updates stored for one booking.
export async function GET(request: Request) {
  const bookingReference = new URL(request.url).searchParams.get("bookingReference") ?? "";
  return Response.json({ events: claimEventsFor(bookingReference) });
}
