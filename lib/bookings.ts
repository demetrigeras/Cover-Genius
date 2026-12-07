// Policies bought in the mock checkout, standing in for KLM's booking database.
// Kept in server memory (on globalThis so hot reloads keep it); lost when the server restarts.
import type { MarketCode } from "./trip";

export type StoredBooking = {
  id: string; // XCover policy number, e.g. "V4FVB-VQZ6G-INS"
  market: MarketCode;
  status: string;
  totalPrice: number;
  createdAt: string;
};

const store = ((globalThis as { __bookings?: Map<string, StoredBooking> }).__bookings ??= new Map());

export function saveBooking(booking: StoredBooking): void {
  store.set(booking.id, booking);
}

export function getBooking(id: string): StoredBooking | undefined {
  return store.get(id);
}

export function setBookingStatus(id: string, status: string): void {
  const booking = store.get(id);
  if (booking) store.set(id, { ...booking, status });
}

export function listBookings(): StoredBooking[] {
  return [...store.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Forget every stored policy. Returns how many were removed. */
export function clearBookings(): number {
  const count = store.size;
  store.clear();
  return count;
}
