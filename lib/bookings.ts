// Policies bought in the mock checkout, standing in for KLM's booking database.
// Kept in server memory (on globalThis so hot reloads keep it); lost when the server restarts.
import type { MarketCode } from "./trip";

export type StoredBooking = {
  id: string; // XCover policy number, e.g. "V4FVB-VQZ6G-INS"
  market: MarketCode;
  quoteId: string; // XCover quote behind the policy; needed to modify it
  status: string;
  totalPrice: number;
  route: string; // e.g. "AMS → JFK"
  tripStart: string; // ISO date-time of the outbound departure
  tripEnd: string; // ISO date-time of the return arrival
  createdAt: string;
};

/** A date change that XCover has priced but not yet applied. */
export type PendingUpdate = { bookingId: string; tripEnd: string };

type Stores = { __bookings?: Map<string, StoredBooking>; __pendingUpdates?: Map<string, PendingUpdate> };
const g = globalThis as Stores;
const store = (g.__bookings ??= new Map());
const pendingUpdates = (g.__pendingUpdates ??= new Map());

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

export function updateBooking(id: string, changes: Partial<StoredBooking>): void {
  const booking = store.get(id);
  if (booking) store.set(id, { ...booking, ...changes });
}

export function savePendingUpdate(updateId: string, update: PendingUpdate): void {
  pendingUpdates.set(updateId, update);
}

/** Return a priced date change and forget it, so it can only be applied once. */
export function takePendingUpdate(updateId: string): PendingUpdate | undefined {
  const update = pendingUpdates.get(updateId);
  pendingUpdates.delete(updateId);
  return update;
}

export function listBookings(): StoredBooking[] {
  return [...store.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Forget every stored policy. Returns how many were removed. */
export function clearBookings(): number {
  const count = store.size;
  store.clear();
  pendingUpdates.clear();
  return count;
}
