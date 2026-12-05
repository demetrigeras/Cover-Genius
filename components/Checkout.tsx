"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MARKETS, TRIP, formatMoney, type MarketCode } from "@/lib/trip";
import { Inspector, type ApiCall } from "./Inspector";

// The parts of the XCover responses this page reads.
type Offer = {
  id: string;
  products: { id: string; details: { pds_url: string; finance: { price: { total_amount: number } } } }[];
  content: {
    heading?: string;
    negative_cta?: string;
    credibility_message?: string;
    products: {
      title?: string;
      description?: string;
      credibility_badge?: string;
      disclaimer_html?: string;
      benefits?: Record<string, string>;
      exclusions?: Record<string, string>;
    }[];
  };
};
type Booking = { id: string; status: string; total_price: number; pds_url?: string; coi?: { url?: string } };
type Cancellation = { status: string; quotes?: { refund_value?: number }[] };

type OfferState = { status: "loading" } | { status: "ready"; offer: Offer } | { status: "unavailable" };
type Stage = "checkout" | "paying" | "paid" | "cancelling" | "cancelled";

/** XCover content comes as small HTML snippets; show it as plain text. */
function plainText(html: string | undefined): string {
  return (html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
}

export function Checkout() {
  const [marketCode, setMarketCode] = useState<MarketCode>("NL");
  const [offerState, setOfferState] = useState<OfferState>({ status: "loading" });
  const [choice, setChoice] = useState<"add" | "decline" | null>(null);
  const [stage, setStage] = useState<Stage>("checkout");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [cancellation, setCancellation] = useState<Cancellation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [calls, setCalls] = useState<ApiCall[]>([]);
  const callId = useRef(0);
  const latestOfferRequest = useRef(0);

  const market = MARKETS[marketCode];

  /** POST to one of our own API routes and record the upstream call in the inspector. */
  const callApi = useCallback(async (label: string, route: string, body: unknown) => {
    const id = ++callId.current;
    try {
      const res = await fetch(route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      setCalls((prev) => [{ id, label, route, ok: Boolean(json.ok), debug: json.debug, error: json.error }, ...prev]);
      return json as { ok: boolean; data: unknown };
    } catch {
      setCalls((prev) => [{ id, label, route, ok: false, error: "Could not reach the app server." }, ...prev]);
      return { ok: false, data: null };
    }
  }, []);

  const loadOffer = useCallback(
    async (code: MarketCode) => {
      const requestNumber = ++latestOfferRequest.current;
      setOfferState({ status: "loading" });
      setChoice(null);
      const result = await callApi(`Create offer (${code}, ${MARKETS[code].currency})`, "/api/offer", { market: code });
      if (requestNumber !== latestOfferRequest.current) return; // a newer request replaced this one
      const offer = result.data as Offer | null;
      if (result.ok && offer?.products?.length) setOfferState({ status: "ready", offer });
      else setOfferState({ status: "unavailable" });
    },
    [callApi]
  );

  // Fetch a fresh offer on first load and whenever the market changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading state for a fetch started by this effect
    loadOffer(marketCode);
  }, [marketCode, loadOffer]);

  const offer = offerState.status === "ready" ? offerState.offer : null;
  const product = offer?.products[0];
  const content = offer?.content.products[0];
  const premium = product?.details.finance.price.total_amount ?? 0;
  const insuranceInBasket = choice === "add" || booking !== null;
  const total = market.tripCost + (insuranceInBasket ? (booking?.total_price ?? premium) : 0);
  const canPay = stage === "checkout" && offerState.status !== "loading" && (offer === null || choice !== null);

  async function pay() {
    setStage("paying");
    setNotice(null);
    if (offer && product && choice === "add") {
      const result = await callApi("Confirm offer (opt in)", "/api/confirm", {
        market: marketCode,
        offerId: offer.id,
        quoteId: product.id,
      });
      if (result.ok) setBooking(result.data as Booking);
      else setNotice("Your flights are booked, but the protection could not be added. You have not been charged for it.");
    } else if (offer && choice === "decline") {
      await callApi("Opt out (declined)", "/api/opt-out", { offerId: offer.id });
    }
    setStage("paid");
  }

  async function cancelTrip() {
    setStage("cancelling");
    setNotice(null);
    if (booking) {
      const result = await callApi("Cancel booking (trip cancelled in PSS)", "/api/cancel", { bookingId: booking.id });
      if (result.ok) setCancellation(result.data as Cancellation);
      else setNotice("The trip is cancelled, but the policy cancellation failed and needs a retry.");
    }
    setStage("cancelled");
  }

  function startOver() {
    setStage("checkout");
    setBooking(null);
    setCancellation(null);
    setNotice(null);
    loadOffer(marketCode);
  }

  const refund = cancellation?.quotes?.[0]?.refund_value;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <header className="bg-[#00a1de] px-6 py-4 text-white">
        <h1 className="text-xl font-semibold">Mock KLM checkout</h1>
        <p className="text-sm text-white/90">Interview prototype with live XCover sandbox calls. Not a real booking site.</p>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 p-6 lg:grid-cols-2">
        <main className="space-y-4">
          {/* Market switch */}
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Market</h2>
            <div className="mt-2 flex gap-2">
              {Object.values(MARKETS).map((m) => (
                <button
                  key={m.code}
                  onClick={() => setMarketCode(m.code)}
                  disabled={stage !== "checkout"}
                  aria-pressed={m.code === marketCode}
                  className={`rounded border px-3 py-1.5 text-sm disabled:opacity-50 ${
                    m.code === marketCode ? "border-[#00a1de] bg-[#e6f6fc] font-semibold" : "border-zinc-300 bg-white"
                  }`}
                >
                  {m.label} ({m.currency})
                </button>
              ))}
            </div>
          </section>

          {/* Itinerary */}
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Your trip</h2>
            <p className="text-sm text-zinc-600">
              Booking reference {TRIP.reservationNumber} · {TRIP.passengers.map((p) => `${p.first_name} ${p.last_name}`).join(", ")}
            </p>
            <ul className="mt-2 space-y-1 text-sm">
              {[TRIP.outbound, TRIP.inbound].map((f) => (
                <li key={f.flight}>
                  <span className="font-mono">{f.flight}</span> {f.from} → {f.to}, departs {formatDate(f.departure)}
                </li>
              ))}
            </ul>
          </section>

          {/* Insurance offer: hidden entirely when XCover has no offer, so checkout is never blocked */}
          {stage === "checkout" && offerState.status === "loading" && (
            <section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm text-zinc-600">
              Checking travel protection for this trip…
            </section>
          )}

          {stage === "checkout" && offer && content && product && (
            <section className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">{content.title ?? "Travel protection"}</h2>
                {content.credibility_badge && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    {content.credibility_badge}
                  </span>
                )}
              </div>
              {content.description && <p className="mt-1 text-sm text-zinc-700">{content.description}</p>}

              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                {Object.values(content.benefits ?? {}).map((b) => (
                  <li key={b}>{plainText(b)}</li>
                ))}
              </ul>

              {Object.values(content.exclusions ?? {}).length > 0 && (
                <p className="mt-2 text-xs text-zinc-600">
                  Not covered: {Object.values(content.exclusions ?? {}).map(plainText).join(" ")}
                </p>
              )}

              <p className="mt-3 text-sm">
                <a href={product.details.pds_url} target="_blank" rel="noopener noreferrer" className="text-[#0074a8] underline">
                  Policy wording
                </a>
              </p>

              <fieldset className="mt-4 space-y-2">
                <legend className="sr-only">Travel protection choice</legend>
                <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-300 p-3 text-sm">
                  <input type="radio" name="protection" checked={choice === "add"} onChange={() => setChoice("add")} />
                  <span>
                    Yes, protect my trip for <strong>{formatMoney(premium, market)}</strong> (both travellers)
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-300 p-3 text-sm">
                  <input type="radio" name="protection" checked={choice === "decline"} onChange={() => setChoice("decline")} />
                  <span>{content && offer.content.negative_cta ? offer.content.negative_cta : "No thanks"}</span>
                </label>
              </fieldset>

              <p className="mt-3 text-xs text-zinc-500">{plainText(content.disclaimer_html)}</p>
            </section>
          )}

          {/* Basket */}
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Basket</h2>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt>Flights, {TRIP.adults} adults</dt>
                <dd>{formatMoney(market.tripCost, market)}</dd>
              </div>
              {insuranceInBasket && (
                <div className="flex justify-between">
                  <dt>Travel protection</dt>
                  <dd>{formatMoney(booking?.total_price ?? premium, market)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-1 font-semibold">
                <dt>Total</dt>
                <dd>{formatMoney(total, market)}</dd>
              </div>
            </dl>

            {(stage === "checkout" || stage === "paying") && (
              <>
                <button
                  onClick={pay}
                  disabled={!canPay}
                  className="mt-4 w-full rounded bg-[#003145] px-4 py-2.5 font-semibold text-white disabled:opacity-40"
                >
                  {stage === "paying" ? "Processing…" : `Pay ${formatMoney(total, market)} (mock payment)`}
                </button>
                {offer && choice === null && stage === "checkout" && (
                  <p className="mt-2 text-xs text-zinc-600">Choose a travel protection option to continue.</p>
                )}
              </>
            )}
          </section>

          {/* After payment */}
          {(stage === "paid" || stage === "cancelling" || stage === "cancelled") && (
            <section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm">
              <h2 className="text-lg font-semibold">
                {stage === "cancelled" ? "Trip cancelled" : "Booking confirmed"}
              </h2>

              {booking ? (
                <p className="mt-1">
                  Travel protection policy <span className="font-mono">{booking.id}</span>:{" "}
                  <strong>{cancellation?.status ?? booking.status}</strong>
                  {booking.coi?.url && stage !== "cancelled" && (
                    <>
                      {" · "}
                      <a href={booking.coi.url} target="_blank" rel="noopener noreferrer" className="text-[#0074a8] underline">
                        Certificate of insurance
                      </a>
                    </>
                  )}
                </p>
              ) : (
                <p className="mt-1">Flights booked without travel protection.</p>
              )}

              {stage === "cancelled" && refund !== undefined && (
                <p className="mt-1">Premium refund from XCover: {formatMoney(refund, market)}</p>
              )}
              {notice && <p className="mt-2 rounded bg-amber-50 p-2 text-amber-900">{notice}</p>}

              <div className="mt-3 flex flex-wrap gap-2">
                {stage !== "cancelled" && (
                  <button
                    onClick={cancelTrip}
                    disabled={stage === "cancelling"}
                    className="rounded border border-red-300 px-3 py-1.5 text-red-800 disabled:opacity-50"
                  >
                    {stage === "cancelling" ? "Cancelling…" : "Simulate PSS trip cancellation"}
                  </button>
                )}
                <button onClick={startOver} className="rounded border border-zinc-300 px-3 py-1.5">
                  Start a new booking
                </button>
              </div>
            </section>
          )}
        </main>

        <aside>
          <Inspector calls={calls} />
        </aside>
      </div>
    </div>
  );
}
