"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MARKETS, TRIP, formatMoney, type MarketCode } from "@/lib/trip";
import { Header } from "./Header";
import { Inspector } from "./Inspector";
import { useApiLog } from "./useApiLog";

type ClaimEvent = { receivedAt: string; externalStatus: string; externalLabel: string };
type Claim = {
  claimReference: string;
  amount: number;
  description: string;
  events: ClaimEvent[]; // status updates received by webhook
};
type Booking = {
  id: string;
  market: MarketCode;
  status: string;
  totalPrice: number;
  createdAt: string;
  claims: Claim[];
};

const FINAL_STATUS = "APPROVED_FULFILLED";

function ClaimForm({ booking, onSubmit, onCancel }: {
  booking: Booking;
  onSubmit: (amount: number, description: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState("450");
  const [description, setDescription] = useState("Airline lost my bag");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const currency = MARKETS[booking.market].currency;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(await onSubmit(Number(amount), description));
    setSending(false);
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded border border-zinc-200 bg-zinc-50 p-3">
      <div>
        <label htmlFor={`amount-${booking.id}`} className="block font-medium">
          Claim amount ({currency})
        </label>
        <input
          id={`amount-${booking.id}`}
          type="number"
          min="1"
          max="100000"
          step="0.01"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="mt-1 w-40 rounded border border-zinc-300 bg-white px-2 py-1.5"
        />
      </div>
      <div>
        <label htmlFor={`description-${booking.id}`} className="block font-medium">
          What happened?
        </label>
        <textarea
          id={`description-${booking.id}`}
          required
          maxLength={500}
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="mt-1 w-full rounded border border-zinc-300 bg-white px-2 py-1.5"
        />
      </div>
      {error && <p className="text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={sending} className="rounded bg-[#003145] px-3 py-1.5 font-semibold text-white disabled:opacity-50">
          {sending ? "Submitting…" : "Submit claim"}
        </button>
        <button type="button" onClick={onCancel} className="rounded border border-zinc-300 bg-white px-3 py-1.5">
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ManageBookings() {
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [openForm, setOpenForm] = useState<string | null>(null); // booking id whose claim form is open
  const { calls, callApi } = useApiLog();

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/bookings", { cache: "no-store" });
      setBookings(((await res.json()) as { bookings: Booking[] }).bookings);
    } catch {
      setBookings([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load of the bookings list
    refresh();
  }, [refresh]);

  async function submitClaim(booking: Booking, amount: number, description: string) {
    const result = await callApi("Claim webhook: SUBMITTED", "/api/claims", {
      bookingId: booking.id,
      amount,
      description,
    });
    if (!result.ok) return result.error ?? "The claim webhook was not accepted.";
    setOpenForm(null);
    await refresh();
    return null;
  }

  async function nextUpdate(claim: Claim) {
    await callApi("Claim webhook: next status", "/api/claims", { claimReference: claim.claimReference });
    await refresh();
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <Header current="manage" />

      <div className="mx-auto grid max-w-7xl gap-6 p-6 lg:grid-cols-2">
        <main className="space-y-4">
          {bookings === null && <p className="text-sm text-zinc-600">Loading bookings…</p>}

          {bookings?.length === 0 && (
            <section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm">
              <h2 className="text-lg font-semibold">No bookings yet</h2>
              <p className="mt-1 text-zinc-700">
                Buy the trip with travel protection on the{" "}
                <Link href="/" className="text-[#0074a8] underline">
                  checkout page
                </Link>{" "}
                and it will appear here. Bookings are kept in server memory and reset when the server restarts.
              </p>
            </section>
          )}

          {bookings?.map((booking) => {
            const market = MARKETS[booking.market];
            return (
              <section key={booking.id} className="rounded-lg border border-zinc-200 bg-white p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-semibold">
                    {TRIP.outbound.from} → {TRIP.outbound.to}, return · booking {TRIP.reservationNumber}
                  </h2>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-semibold ${
                      booking.status === "CONFIRMED" ? "bg-emerald-100 text-emerald-900" : "bg-zinc-200 text-zinc-800"
                    }`}
                  >
                    {booking.status}
                  </span>
                </div>
                <p className="mt-1 text-zinc-700">
                  Travel protection policy <span className="font-mono">{booking.id}</span> ·{" "}
                  {formatMoney(booking.totalPrice, market)} · {market.label}
                </p>

                <h3 className="mt-4 font-semibold">Claims</h3>
                {booking.claims.length === 0 && <p className="mt-1 text-zinc-600">No claims on this policy.</p>}

                {booking.claims.map((claim) => {
                  const latest = claim.events[claim.events.length - 1];
                  return (
                    <div key={claim.claimReference} className="mt-2 rounded border border-zinc-200 p-3">
                      <p>
                        <span className="font-mono">{claim.claimReference}</span> · {formatMoney(claim.amount, market)} ·{" "}
                        {claim.description}
                      </p>
                      <ol className="mt-2 space-y-1">
                        {claim.events.map((e, i) => (
                          <li key={e.receivedAt + i} className={e === latest ? "font-semibold" : "text-zinc-500"}>
                            {e.externalLabel} <span className="font-mono text-xs">({e.externalStatus})</span>
                          </li>
                        ))}
                      </ol>
                      {latest?.externalStatus !== FINAL_STATUS && (
                        <button onClick={() => nextUpdate(claim)} className="mt-2 rounded border border-zinc-300 px-3 py-1.5">
                          Next claim update
                        </button>
                      )}
                    </div>
                  );
                })}

                {booking.status === "CONFIRMED" &&
                  (openForm === booking.id ? (
                    <ClaimForm
                      booking={booking}
                      onSubmit={(amount, description) => submitClaim(booking, amount, description)}
                      onCancel={() => setOpenForm(null)}
                    />
                  ) : (
                    <button onClick={() => setOpenForm(booking.id)} className="mt-3 rounded border border-zinc-300 px-3 py-1.5">
                      Make a claim
                    </button>
                  ))}
              </section>
            );
          })}
        </main>

        <aside>
          <Inspector
            title="Webhook log"
            calls={calls}
            description="Claim status webhooks posted to this app's receiver (/api/webhooks/claims), newest first. Each row shows the signed request and the receiver's reply."
          />
        </aside>
      </div>
    </div>
  );
}
