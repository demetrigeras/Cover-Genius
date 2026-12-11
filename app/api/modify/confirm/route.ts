import { getBooking, takePendingUpdate, updateBooking } from "@/lib/bookings";
import { badRequest, isSafeId, partnerPath, toResponse, xcoverRequest } from "@/lib/xcover";

// Apply a date change that was priced by /api/modify/preview.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  if (!isSafeId(input?.updateId)) return badRequest("updateId is required");

  const pending = takePendingUpdate(input.updateId);
  const booking = pending ? getBooking(pending.bookingId) : undefined;
  if (!pending || !booking) return badRequest("unknown or already used update; check the price again");

  const result = await xcoverRequest(
    "POST",
    `${partnerPath()}/bookings/${booking.id}/confirm_update/${input.updateId}/`,
    {}
  );

  if (result.ok) {
    const totalPrice = (result.data as { total_price?: unknown } | null)?.total_price;
    updateBooking(booking.id, {
      tripEnd: pending.tripEnd,
      ...(typeof totalPrice === "number" ? { totalPrice } : {}),
    });
  }

  return toResponse(result);
}
