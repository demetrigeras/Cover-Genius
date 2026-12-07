import { setBookingStatus } from "@/lib/bookings";
import { badRequest, isSafeId, partnerPath, toResponse, xcoverRequest } from "@/lib/xcover";

// Trip cancelled in the PSS: cancel the policy.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  if (!isSafeId(input?.bookingId)) return badRequest("bookingId is required");

  const result = await xcoverRequest("POST", `${partnerPath()}/bookings/${input.bookingId}/cancel`, {});
  if (result.ok) setBookingStatus(input.bookingId, "CANCELLED");
  return toResponse(result);
}
