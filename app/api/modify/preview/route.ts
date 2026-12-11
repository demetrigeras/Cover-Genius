import { getBooking, savePendingUpdate } from "@/lib/bookings";
import { badRequest, isSafeId, partnerPath, toResponse, xcoverRequest } from "@/lib/xcover";

// Trip changed in the PSS: ask XCover what the policy would cost with the new return date.
// Nothing is changed yet; the response carries an update_id to apply the change with.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const booking = isSafeId(input?.bookingId) ? getBooking(input.bookingId) : undefined;
  if (!booking) return badRequest("unknown booking");
  if (booking.status !== "CONFIRMED") return badRequest("only a confirmed policy can be changed");

  // The form sends a calendar date; keep the original arrival time of day.
  if (typeof input?.returnDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.returnDate)) {
    return badRequest("returnDate must be a date (YYYY-MM-DD)");
  }
  const tripEnd = `${input.returnDate}T${booking.tripEnd.slice(11)}`;
  if (Number.isNaN(Date.parse(tripEnd))) return badRequest("returnDate is not a valid date");
  if (tripEnd <= booking.tripStart) return badRequest("the return must be after the departure");
  if (tripEnd === booking.tripEnd) return badRequest("that is already the return date");

  // Modify uses flat field names, unlike the nested trip object in create offer.
  const result = await xcoverRequest("PATCH", `${partnerPath()}/bookings/${booking.id}/quote_for_update`, {
    quotes: [{ id: booking.quoteId, update_fields: { trip_start_date: booking.tripStart, trip_end_date: tripEnd } }],
  });

  const updateId = (result.data as { update_id?: unknown } | null)?.update_id;
  if (result.ok && isSafeId(updateId)) savePendingUpdate(updateId, { bookingId: booking.id, tripEnd });

  return toResponse(result);
}
