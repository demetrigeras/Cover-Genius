"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_TRIP_CHOICE,
  DESTINATIONS,
  LANGUAGES,
  MARKETS,
  TRIP,
  addDays,
  buildTrip,
  formatMoney,
  isValidTripDates,
  legFare,
  tripCost,
  type DestinationCode,
  type LanguageCode,
  type MarketCode,
} from "@/lib/trip";
import { CHECKOUT_TEXT } from "./checkoutText";
import { Header } from "./Header";
import { Inspector } from "./Inspector";
import { useApiLog } from "./useApiLog";

// The parts of the XCover responses this page reads.
type Offer = {
  id: string;
  products: {
    id: string;
    details: {
      pds_url: string;
      finance: { price: { total_amount: number }; commission?: { total_amount: number | null } };
    };
  }[];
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
type Booking = {
  id: string;
  status: string;
  total_price: number;
  pds_url?: string;
  coi?: { url?: string };
};

type Cancellation = { status: string; quotes?: { refund_value?: number }[] };

type OfferState = { status: "loading" } | { status: "ready"; offer: Offer } | { status: "unavailable" };
// How long the slow-response switch holds the offer request back; longer than the offer timeout.
const SLOW_RESPONSE_MS = 5000;

type Stage = "checkout" | "paying" | "paid" | "cancelling" | "cancelled";

/** XCover content comes as small HTML snippets; show it as plain text. */
function plainText(html: string | undefined): string {
  return (html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function formatDate(iso: string, language: LanguageCode): string {
  return new Date(iso).toLocaleString(language === "nl" ? "nl-NL" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
}

export function Checkout() {
  const [marketCode, setMarketCode] = useState<MarketCode>("NL");
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [destination, setDestination] = useState<DestinationCode>(DEFAULT_TRIP_CHOICE.destination);
  const [adults, setAdults] = useState(DEFAULT_TRIP_CHOICE.adults);
  const [departDate, setDepartDate] = useState(DEFAULT_TRIP_CHOICE.departDate);
  const [returnDate, setReturnDate] = useState(DEFAULT_TRIP_CHOICE.returnDate);
  const [slowResponse, setSlowResponse] = useState(false);
  const [offerState, setOfferState] = useState<OfferState>({ status: "loading" });
  const [choice, setChoice] = useState<"add" | "decline" | null>(null);
  const [stage, setStage] = useState<Stage>("checkout");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [cancellation, setCancellation] = useState<Cancellation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { calls, callApi } = useApiLog();
  const latestOfferRequest = useRef(0);

  const market = MARKETS[marketCode];
  const t = CHECKOUT_TEXT[language];
  const money = (amount: number) => formatMoney(amount, market, language);
  const trip = buildTrip({ adults, departDate, returnDate, destination });
  const flightsCost = tripCost(market, { adults, departDate, returnDate, destination });

  const loadOffer = useCallback(
    async (
      code: MarketCode,
      offerLanguage: LanguageCode,
      tripDestination: DestinationCode,
      tripAdults: number,
      tripDepartDate: string,
      tripReturnDate: string,
      slow: boolean
    ) => {
      const requestNumber = ++latestOfferRequest.current;
      setOfferState({ status: "loading" });
      setChoice(null);
      const result = await callApi(
        `Create offer (${code}, ${MARKETS[code].currency}, ${offerLanguage}, AMS–${tripDestination}, ${tripAdults} adult${tripAdults === 1 ? "" : "s"}, ${tripDepartDate} to ${tripReturnDate})`,
        "/api/offer",
        {
          market: code,
          language: offerLanguage,
          destination: tripDestination,
          adults: tripAdults,
          departDate: tripDepartDate,
          returnDate: tripReturnDate,
          ...(slow ? { delayMs: SLOW_RESPONSE_MS } : {}),
        }
      );
      if (requestNumber !== latestOfferRequest.current) return; // a newer request replaced this one
      const offer = result.data as Offer | null;
      if (result.ok && offer?.products?.length) setOfferState({ status: "ready", offer });
      else setOfferState({ status: "unavailable" });
    },
    [callApi]
  );

  // Fetch a fresh offer on first load and whenever the market, the language or the trip changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading state for a fetch started by this effect
    loadOffer(marketCode, language, destination, adults, departDate, returnDate, slowResponse);
  }, [marketCode, language, destination, adults, departDate, returnDate, slowResponse, loadOffer]);

  const offer = offerState.status === "ready" ? offerState.offer : null;
  const product = offer?.products[0];
  const content = offer?.content.products[0];
  const premium = product?.details.finance.price.total_amount ?? 0;
  const commission = product?.details.finance.commission?.total_amount ?? null;
  const insuranceInBasket = choice === "add" || booking !== null;
  const total = flightsCost + (insuranceInBasket ? (booking?.total_price ?? premium) : 0);
  const canPay = stage === "checkout" && offerState.status !== "loading" && (offer === null || choice !== null);

  async function pay() {
    setStage("paying");
    setNotice(null);
    if (offer && product && choice === "add") {
      const result = await callApi("Confirm offer (opt in)", "/api/confirm", {
        market: marketCode,
        destination,
        adults,
        departDate,
        returnDate,
        offerId: offer.id,
        quoteId: product.id,
      });
      if (result.ok) setBooking(result.data as Booking);
      else setNotice(t.protectionNotAdded);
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
      else setNotice(t.policyCancelFailed);
    }
    setStage("cancelled");
  }

  function startOver() {
    setStage("checkout");
    setBooking(null);
    setCancellation(null);
    setNotice(null);
    loadOffer(marketCode, language, destination, adults, departDate, returnDate, slowResponse);
  }

  const refund = cancellation?.quotes?.[0]?.refund_value;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <Header current="checkout" />

      <div className="mx-auto grid max-w-7xl gap-6 p-6 lg:grid-cols-2">
        <main className="space-y-4">
          {/* Market switch */}
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">{t.market}</h2>
            <div className="mt-2 flex flex-wrap gap-2">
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
            {/* The language is its own choice: a customer in either market can read the checkout in either language */}
            <h2 className="mt-3 text-lg font-semibold">{t.language}</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {Object.values(LANGUAGES).map((l) => (
                <button
                  key={l.code}
                  onClick={() => setLanguage(l.code)}
                  disabled={stage !== "checkout"}
                  aria-pressed={l.code === language}
                  lang={l.code}
                  className={`rounded border px-3 py-1.5 text-sm disabled:opacity-50 ${
                    l.code === language ? "border-[#00a1de] bg-[#e6f6fc] font-semibold" : "border-zinc-300 bg-white"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </section>

          {/* Itinerary */}
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">{t.yourTrip}</h2>
            <p className="text-sm text-zinc-600">
              {t.bookingReference} {TRIP.reservationNumber} · {trip.passengers.map((p) => `${p.first_name} ${p.last_name}`).join(", ")}
            </p>
            <ul className="mt-2 space-y-1 text-sm">
              {[trip.outbound, trip.inbound].map((f) => (
                <li key={f.flight}>
                  <span className="font-mono">{f.flight}</span> {f.from} → {f.to}, {t.departs} {formatDate(f.departure, language)} ·{" "}
                  {money(legFare(market, destination, f.date))} {t.perAdult}
                </li>
              ))}
            </ul>
            {/* The flight total is the two fares times the number of adults; XCover gets that total and the adult count */}
            <p className="mt-1 text-sm text-zinc-600">
              {t.adultCount(adults)} × {money(flightsCost / adults)} = <strong>{money(flightsCost)}</strong>
            </p>

            {/* Changing either value requests a new offer, so the insurance price follows the trip */}
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              <div>
                <span className="block font-medium">{t.from}</span>
                <p className="mt-1 rounded border border-zinc-200 bg-zinc-50 px-2 py-1.5">
                  {TRIP.origin.city} ({TRIP.origin.code})
                </p>
              </div>
              <div>
                <label htmlFor="destination" className="block font-medium">
                  {t.to}
                </label>
                <select
                  id="destination"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value as DestinationCode)}
                  disabled={stage !== "checkout"}
                  className="mt-1 rounded border border-zinc-300 bg-white px-2 py-1.5 disabled:opacity-50"
                >
                  {Object.values(DESTINATIONS).map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.city} ({d.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="depart-date" className="block font-medium">
                  {t.departureDate}
                </label>
                <input
                  id="depart-date"
                  type="date"
                  value={departDate}
                  min={TRIP.earliestDepartDate}
                  max={TRIP.latestDepartDate}
                  onChange={(e) => {
                    // Ignore a cleared or out-of-range date; keep the last valid one.
                    const value = e.target.value;
                    if (value < TRIP.earliestDepartDate || value > TRIP.latestDepartDate) return;
                    setDepartDate(value);
                    // Keep the return after the departure: if it no longer fits, move it to a week later.
                    if (!isValidTripDates(value, returnDate)) setReturnDate(addDays(value, 7));
                  }}
                  disabled={stage !== "checkout"}
                  className="mt-1 rounded border border-zinc-300 bg-white px-2 py-1.5 disabled:opacity-50"
                />
              </div>
              <div>
                <label htmlFor="return-date" className="block font-medium">
                  {t.returnDate}
                </label>
                <input
                  id="return-date"
                  type="date"
                  value={returnDate}
                  min={addDays(departDate, 1)}
                  max={addDays(departDate, TRIP.maxTripDays)}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (isValidTripDates(departDate, value)) setReturnDate(value);
                  }}
                  disabled={stage !== "checkout"}
                  className="mt-1 rounded border border-zinc-300 bg-white px-2 py-1.5 disabled:opacity-50"
                />
              </div>
              <div>
                <label htmlFor="adults" className="block font-medium">
                  {t.adults}
                </label>
                <select
                  id="adults"
                  value={adults}
                  onChange={(e) => setAdults(Number(e.target.value))}
                  disabled={stage !== "checkout"}
                  className="mt-1 rounded border border-zinc-300 bg-white px-2 py-1.5 disabled:opacity-50"
                >
                  {Array.from({ length: TRIP.maxAdults }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Insurance offer: hidden entirely when XCover has no offer, so checkout is never blocked */}
          {stage === "checkout" && offerState.status === "loading" && (
            <section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm text-zinc-600">
              {t.checkingOffer}
            </section>
          )}

          {stage === "checkout" && offer && content && product && (
            <section className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">{content.title ?? t.travelProtection}</h2>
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
                  {t.notCovered} {Object.values(content.exclusions ?? {}).map(plainText).join(" ")}
                </p>
              )}

              <p className="mt-3 text-sm">
                <a href={product.details.pds_url} target="_blank" rel="noopener noreferrer" className="text-[#0074a8] underline">
                  {t.policyWording}
                </a>
              </p>

              <fieldset className="mt-4 space-y-2">
                <legend className="sr-only">{t.protectionChoice}</legend>
                <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-300 p-3 text-sm">
                  <input type="radio" name="protection" checked={choice === "add"} onChange={() => setChoice("add")} />
                  <span>
                    {t.yesProtect} <strong>{money(premium)}</strong> ({t.travellerCount(adults)})
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-300 p-3 text-sm">
                  <input type="radio" name="protection" checked={choice === "decline"} onChange={() => setChoice("decline")} />
                  <span>{offer.content.negative_cta ? offer.content.negative_cta : t.noThanks}</span>
                </label>
              </fieldset>

              <p className="mt-3 text-xs text-zinc-500">{plainText(content.disclaimer_html)}</p>
            </section>
          )}

          {/* Basket */}
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">{t.basket}</h2>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt>
                  {t.flights}, {t.adultCount(adults)}
                </dt>
                <dd>{money(flightsCost)}</dd>
              </div>
              {insuranceInBasket && (
                <div className="flex justify-between">
                  <dt>{t.travelProtection}</dt>
                  <dd>{money(booking?.total_price ?? premium)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-1 font-semibold">
                <dt>{t.total}</dt>
                <dd>{money(total)}</dd>
              </div>
            </dl>

            {(stage === "checkout" || stage === "paying") && (
              <>
                <button
                  onClick={pay}
                  disabled={!canPay}
                  className="mt-4 w-full rounded bg-[#003145] px-4 py-2.5 font-semibold text-white disabled:opacity-40"
                >
                  {stage === "paying" ? t.processing : `${t.pay} ${money(total)}`}
                </button>
                {offer && choice === null && stage === "checkout" && (
                  <p className="mt-2 text-xs text-zinc-600">{t.chooseOption}</p>
                )}
              </>
            )}
          </section>

          {/* Partner view: what the airline earns, and a control for showing the slow-response behaviour */}
          {stage === "checkout" && (
            <section className="rounded-lg border border-dashed border-zinc-300 bg-white p-4 text-sm">
              <h2 className="text-lg font-semibold">Partner view</h2>
              <p className="text-zinc-600">Not shown to customers.</p>
              <p className="mt-2">
                {offer && commission !== null ? (
                  <>
                    KLM commission if this policy is sold: <strong>{money(commission)}</strong> of the{" "}
                    {money(premium)} premium.
                  </>
                ) : offerState.status === "loading" ? (
                  "Waiting for the offer…"
                ) : (
                  "No offer for this checkout, so no commission. The flight booking is unaffected."
                )}
              </p>
              {language !== "en" && offer && (
                <p className="mt-2">
                  XCover was asked for <span className="font-mono">language: &quot;{language}&quot;</span>. This sandbox holds English
                  insurance text only, so the offer above is in English; the policy wording link is the {LANGUAGES[language].label} one.
                </p>
              )}
              <label className="mt-3 flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={slowResponse} onChange={(e) => setSlowResponse(e.target.checked)} />
                <span>
                  Delay XCover&apos;s response by {SLOW_RESPONSE_MS / 1000} seconds (the offer times out after 3 seconds)
                </span>
              </label>
            </section>
          )}

          {/* After payment */}
          {(stage === "paid" || stage === "cancelling" || stage === "cancelled") && (
            <section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm">
              <h2 className="text-lg font-semibold">
                {stage === "cancelled" ? t.tripCancelled : t.bookingConfirmed}
              </h2>

              {booking ? (
                <p className="mt-1">
                  {t.policy} <span className="font-mono">{booking.id}</span>:{" "}
                  <strong>{cancellation?.status ?? booking.status}</strong>
                  {booking.coi?.url && stage !== "cancelled" && (
                    <>
                      {" · "}
                      <a href={booking.coi.url} target="_blank" rel="noopener noreferrer" className="text-[#0074a8] underline">
                        {t.certificate}
                      </a>
                    </>
                  )}
                </p>
              ) : (
                <p className="mt-1">{t.bookedWithout}</p>
              )}

              {stage === "cancelled" && refund !== undefined && (
                <p className="mt-1">
                  {t.refund} {money(refund)}
                </p>
              )}
              {notice && <p className="mt-2 rounded bg-amber-50 p-2 text-amber-900">{notice}</p>}

              <div className="mt-3 flex flex-wrap gap-2">
                {stage !== "cancelled" && (
                  <button
                    onClick={cancelTrip}
                    disabled={stage === "cancelling"}
                    className="rounded border border-red-300 px-3 py-1.5 text-red-800 disabled:opacity-50"
                  >
                    {stage === "cancelling" ? t.cancelling : t.cancelTrip}
                  </button>
                )}
                {booking && (
                  <Link href="/manage" className="rounded border border-zinc-300 px-3 py-1.5">
                    {t.manageBooking}
                  </Link>
                )}
                <button onClick={startOver} className="rounded border border-zinc-300 px-3 py-1.5">
                  {t.newBooking}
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
