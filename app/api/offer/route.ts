import { MARKETS, TRIP, type MarketCode } from "@/lib/trip";
import { badRequest, offerSchema, partnerPath, toResponse, xcoverRequest } from "@/lib/xcover";

// Create an insurance offer for the sample trip in the chosen market.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const market = MARKETS[input?.market as MarketCode];
  if (!market) return badRequest("market must be NL or GB");

  const body = {
    schema: offerSchema(),
    customer: { currency: market.currency, language: market.language, country: market.code },
    partner: { metadata: { touchpoint: "checkout-page" } },
    context: {
      trip: {
        start_date: TRIP.outbound.departure,
        end_date: TRIP.inbound.arrival,
        departure_country: "NL",
        destination_country: "US",
        is_return: true,
        total_cost: market.tripCost,
      },
      travellers: { adults: TRIP.adults, children: 0, infants: 0, seniors: 0 },
      booking: { reservation_number: TRIP.reservationNumber },
      flights: [TRIP.outbound, TRIP.inbound].map((f) => ({
        departure_country: f.fromCountry,
        departure_datetime: f.departure,
        arrival_datetime: f.arrival,
      })),
    },
  };

  return toResponse(await xcoverRequest("POST", `${partnerPath()}/offers/`, body));
}
