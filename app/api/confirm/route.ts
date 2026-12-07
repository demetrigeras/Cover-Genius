import { randomUUID } from "node:crypto";
import { saveBooking } from "@/lib/bookings";
import { MARKETS, TRIP, type MarketCode } from "@/lib/trip";
import { badRequest, isSafeId, partnerPath, toResponse, xcoverRequest } from "@/lib/xcover";

// Customer opted in and paid: turn the offer into a policy.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const market = MARKETS[input?.market as MarketCode];
  if (!market) return badRequest("market must be NL or GB");
  if (!isSafeId(input?.offerId) || !isSafeId(input?.quoteId)) {
    return badRequest("offerId and quoteId are required");
  }

  const lead = TRIP.passengers[0];
  const body = {
    quotes: [{ id: input.quoteId, insured: TRIP.passengers }],
    // The API reference lists phone as required but nullable; the mock checkout does not collect one.
    policyholder: { ...lead, email: TRIP.contactEmail, phone: null, country: market.code },
  };

  // The idempotency key makes a retried confirm return the same booking instead of a second policy.
  const idempotencyKey = isSafeId(input?.idempotencyKey) ? input.idempotencyKey : randomUUID();

  const result = await xcoverRequest("POST", `${partnerPath()}/offers/${input.offerId}/confirm/`, body, {
    "x-idempotency-key": idempotencyKey,
  });

  // Remember the policy so the "Manage my booking" page can list it.
  const policy = result.data as { id?: unknown; status?: unknown; total_price?: unknown } | null;
  if (result.ok && typeof policy?.id === "string") {
    saveBooking({
      id: policy.id,
      market: market.code,
      status: typeof policy.status === "string" ? policy.status : "CONFIRMED",
      totalPrice: typeof policy.total_price === "number" ? policy.total_price : 0,
      createdAt: new Date().toISOString(),
    });
  }

  return toResponse(result);
}
