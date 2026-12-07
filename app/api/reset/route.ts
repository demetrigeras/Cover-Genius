import { clearBookings } from "@/lib/bookings";
import { clearClaims } from "@/lib/claims";

// Clears the in-memory stores so the "Manage my booking" page starts empty.
// This only forgets them locally: policies already created in the XCover sandbox still exist there.
export async function POST() {
  return Response.json({ ok: true, cleared: { bookings: clearBookings(), claims: clearClaims() } });
}
