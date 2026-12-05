import { randomUUID } from "node:crypto";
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
    policyholder: { ...lead, email: TRIP.contactEmail, country: market.code },
  };

  // The idempotency key makes a retried confirm return the same booking instead of a second policy.
  const idempotencyKey = isSafeId(input?.idempotencyKey) ? input.idempotencyKey : randomUUID();

  return toResponse(
    await xcoverRequest("POST", `${partnerPath()}/offers/${input.offerId}/confirm/`, body, {
      "x-idempotency-key": idempotencyKey,
    })
  );
}
