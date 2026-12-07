import { getBooking } from "@/lib/bookings";
import { claimEventsFor, CLAIM_SEQUENCE, createClaim, getClaim, sendClaimWebhook } from "@/lib/claims";
import { MARKETS } from "@/lib/trip";
import { badRequest, isSafeId } from "@/lib/xcover";

// SIMULATED. Stands in for the customer filing a claim on XCover.com and XClaim processing it.
// A new claim fires the first status webhook; { claimReference } alone fires the next one.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const origin = new URL(request.url).origin;

  // Next status update for an existing claim
  if (input?.claimReference !== undefined) {
    const claim = isSafeId(input.claimReference) ? getClaim(input.claimReference) : undefined;
    if (!claim) return badRequest("unknown claim");
    const received = claimEventsFor(claim.bookingReference).filter((e) => e.claimReference === claim.claimReference);
    const next = CLAIM_SEQUENCE[received.length];
    if (!next) return badRequest("this claim has already reached its final status");
    return Response.json(await sendClaimWebhook(origin, claim, next));
  }

  // New claim
  const booking = isSafeId(input?.bookingId) ? getBooking(input.bookingId) : undefined;
  if (!booking) return badRequest("unknown booking");
  if (booking.status !== "CONFIRMED") return badRequest("claims can only be made on a confirmed policy");

  const amount = Number(input?.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) return badRequest("amount must be between 0 and 100,000");
  const description = typeof input?.description === "string" ? input.description.trim() : "";
  if (description.length === 0 || description.length > 500) return badRequest("description must be 1 to 500 characters");

  const claim = createClaim({
    bookingReference: booking.id,
    amount,
    currency: MARKETS[booking.market].currency,
    description,
  });
  return Response.json(await sendClaimWebhook(origin, claim, CLAIM_SEQUENCE[0]));
}
