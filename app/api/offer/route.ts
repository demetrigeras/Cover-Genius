import { LANGUAGES, MARKETS, TRIP, buildTrip, parseLanguage, parseTripChoice, tripCost, type MarketCode } from "@/lib/trip";
import { badRequest, offerSchema, partnerPath, toResponse, xcoverRequest } from "@/lib/xcover";

// The offer sits in the checkout path, so it gets a short timeout: a slow answer is treated as no offer.
const OFFER_TIMEOUT_MS = 3000;
const MAX_DEMO_DELAY_MS = 10000;

// Create an insurance offer for the trip and market chosen in the checkout.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const market = MARKETS[input?.market as MarketCode];
  if (!market) return badRequest(`market must be one of ${Object.keys(MARKETS).join(", ")}`);
  const language = parseLanguage(input?.language);
  if (!language) return badRequest(`language must be one of ${Object.keys(LANGUAGES).join(", ")}`);
  const choice = parseTripChoice(input);
  if (!choice) return badRequest(`destination must be JFK or LHR, adults must be 1 to ${TRIP.maxAdults} with a departure date from ${TRIP.earliestDepartDate} to ${TRIP.latestDepartDate} and a return date up to ${TRIP.maxTripDays} days after it`);

  const trip = buildTrip(choice);
  const body = {
    schema: offerSchema(),
    customer: { currency: market.currency, language, country: market.code },
    partner: { metadata: { touchpoint: "checkout-page" } },
    context: {
      trip: {
        start_date: trip.tripStart,
        end_date: trip.tripEnd,
        departure_country: TRIP.origin.country,
        destination_country: trip.destination.country,
        is_return: true,
        total_cost: tripCost(market, choice),
      },
      travellers: { adults: trip.adults, children: 0, infants: 0, seniors: 0 },
      booking: { reservation_number: TRIP.reservationNumber },
      flights: [trip.outbound, trip.inbound].map((f) => ({
        departure_country: f.fromCountry,
        departure_datetime: f.departure,
        arrival_datetime: f.arrival,
      })),
    },
  };

  // Demo control: hold the request back to show what the checkout does when XCover is slow.
  const delayMs =
    typeof input?.delayMs === "number" && input.delayMs > 0 ? Math.min(input.delayMs, MAX_DEMO_DELAY_MS) : 0;

  // extra_fields=commission adds the partner's commission on this policy to the response.
  return toResponse(
    await xcoverRequest("POST", `${partnerPath()}/offers/?extra_fields=commission`, body, {
      timeoutMs: OFFER_TIMEOUT_MS,
      delayMs,
    })
  );
}
