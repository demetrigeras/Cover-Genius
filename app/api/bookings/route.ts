import { listBookings } from "@/lib/bookings";
import { claimEventsFor, claimsFor } from "@/lib/claims";

// What the "Manage my booking" page reads: stored policies, their claims,
// and the claim status updates that arrived by webhook.
export async function GET(request: Request) {
  // Reading the request marks this handler as dynamic, so Next.js never prerenders the list.
  void request.url;

  const bookings = listBookings().map((booking) => {
    const events = claimEventsFor(booking.id);
    return {
      ...booking,
      claims: claimsFor(booking.id).map((claim) => ({
        ...claim,
        events: events.filter((e) => e.claimReference === claim.claimReference),
      })),
    };
  });
  return Response.json({ bookings });
}
