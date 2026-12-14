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

function dateLocale(language: LanguageCode): string {
  return language === "nl" ? "nl-NL" : "en-GB";
}

function formatDay(iso: string, language: LanguageCode): string {
  return new Date(iso).toLocaleDateString(dateLocale(language), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatTime(iso: string, language: LanguageCode): string {
  return new Date(iso).toLocaleTimeString(dateLocale(language), { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
}

// Shared styles for the checkout.
const CARD = "rounded-lg border border-zinc-200 bg-white shadow-sm";
const LABEL = "block text-xs font-semibold uppercase tracking-wide text-zinc-600";
const FIELD = "mt-1 block rounded-md border border-zinc-300 bg-white px-3 py-2 disabled:opacity-50";
const SECONDARY_BUTTON = "rounded-md border border-[#006b9a] bg-white px-3 py-2 text-[#006b9a] hover:bg-[#e6f6fc]";

function pill(selected: boolean): string {
  return `rounded-full border px-4 py-1.5 text-sm disabled:opacity-50 ${
    selected ? "border-[#003145] bg-[#003145] font-semibold text-white" : "border-zinc-300 bg-white hover:border-[#00a1de]"
  }`;
}

function option(selected: boolean): string {
  return `flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm ${
    selected ? "border-[#006b9a] bg-[#e6f6fc]" : "border-zinc-300 bg-white hover:border-[#00a1de]"
  }`;
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M3 8.5l3.2 3.2L13 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PlaneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" transform="rotate(90 12 12)" />
    </svg>
  );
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
  const { calls, callApi, clearCalls } = useApiLog();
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
    <div className="min-h-screen bg-[#f2f7fa] text-[#0b2a3a]">
      <Header current="checkout" />

      {/* Where the customer is in the booking: the insurance offer sits in the last step */}
      <div className="border-b border-zinc-200 bg-white">
        <ol className="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-2 px-6 py-3 text-sm">
          {t.steps.map((step, i) => {
            const isCurrent = i === t.steps.length - 1;
            return (
              <li key={step} aria-current={isCurrent ? "step" : undefined} className="flex items-center gap-2">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                    isCurrent ? "bg-[#003145] text-white" : "bg-[#e6f6fc] text-[#006b9a]"
                  }`}
                >
                  {isCurrent ? i + 1 : <CheckIcon />}
                </span>
                <span className={isCurrent ? "font-semibold text-[#003145]" : "text-zinc-600"}>{step}</span>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="mx-auto grid max-w-7xl gap-6 p-6 lg:grid-cols-2">
        <main className="space-y-4">
          <h2 className="text-2xl font-semibold text-[#003145]">{t.pageTitle}</h2>

          {/* Market and language */}
          <section className={`${CARD} flex flex-wrap gap-x-10 gap-y-4 p-5`}>
            <div>
              <h3 className={LABEL}>{t.market}</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {Object.values(MARKETS).map((m) => (
                  <button
                    key={m.code}
                    onClick={() => setMarketCode(m.code)}
                    disabled={stage !== "checkout"}
                    aria-pressed={m.code === marketCode}
                    className={pill(m.code === marketCode)}
                  >
                    {m.label} ({m.currency})
                  </button>
                ))}
              </div>
            </div>
            {/* The language is its own choice: a customer in either market can read the checkout in either language */}
            <div>
              <h3 className={LABEL}>{t.language}</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {Object.values(LANGUAGES).map((l) => (
                  <button
                    key={l.code}
                    onClick={() => setLanguage(l.code)}
                    disabled={stage !== "checkout"}
                    aria-pressed={l.code === language}
                    lang={l.code}
                    className={pill(l.code === language)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Itinerary */}
          <section className={`${CARD} overflow-hidden`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 bg-[#003145] px-5 py-3 text-white">
              <h3 className="text-lg font-semibold">
                {t.yourTrip}: {TRIP.origin.city} – {trip.destination.city}
              </h3>
              <p className="text-sm text-white/90">
                {t.bookingReference} <span className="font-mono">{TRIP.reservationNumber}</span>
              </p>
            </div>

            <ul className="divide-y divide-zinc-200">
              {[
                { leg: t.outbound, f: trip.outbound, fromCity: TRIP.origin.city, toCity: trip.destination.city },
                { leg: t.inbound, f: trip.inbound, fromCity: trip.destination.city, toCity: TRIP.origin.city },
              ].map(({ leg, f, fromCity, toCity }) => (
                <li key={f.flight} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
                  <div className="w-36">
                    <p className={LABEL}>{leg}</p>
                    <p className="text-sm font-medium">{formatDay(f.departure, language)}</p>
                    <p className="font-mono text-xs text-zinc-600">{f.flight}</p>
                  </div>
                  <div className="flex min-w-56 flex-1 items-center gap-3">
                    <div>
                      <p className="text-xl font-semibold text-[#003145]">{formatTime(f.departure, language)}</p>
                      <p className="text-sm text-zinc-600">
                        {fromCity} ({f.from})
                      </p>
                    </div>
                    <div aria-hidden="true" className="flex flex-1 items-center gap-1 text-[#00a1de]">
                      <span className="h-px flex-1 bg-[#00a1de]" />
                      <PlaneIcon />
                      <span className="h-px flex-1 bg-[#00a1de]" />
                    </div>
                    <div className="text-right">
                      <p className="text-xl font-semibold text-[#003145]">
                        {formatTime(f.arrival, language)}
                        {f.arrival.slice(0, 10) !== f.departure.slice(0, 10) && (
                          <sup className="ml-0.5 text-xs font-medium text-zinc-600">+1</sup>
                        )}
                      </p>
                      <p className="text-sm text-zinc-600">
                        {toCity} ({f.to})
                      </p>
                    </div>
                  </div>
                  <p className="w-32 text-right">
                    <span className="block text-lg font-semibold text-[#003145]">
                      {money(legFare(market, destination, f.date))}
                    </span>
                    <span className="text-xs text-zinc-600">{t.perAdult}</span>
                  </p>
                </li>
              ))}
            </ul>

            <div className="border-t border-zinc-200 bg-[#f7fbfd] px-5 py-3 text-sm">
              <p>
                <span className="font-medium">{t.travellers}:</span>{" "}
                {trip.passengers.map((p) => `${p.first_name} ${p.last_name}`).join(", ")}
              </p>
              {/* The flight total is the two fares times the number of adults; XCover gets that total and the adult count */}
              <p className="mt-1">
                {t.adultCount(adults)} × {money(flightsCost / adults)} = <strong>{money(flightsCost)}</strong>
                <span className="ml-3 text-xs text-zinc-600">{t.timesInUtc}</span>
              </p>
            </div>

            {/* Changing any of these requests a new offer, so the insurance price follows the trip */}
            <div className="flex flex-wrap gap-4 border-t border-zinc-200 px-5 py-4 text-sm">
              <div>
                <span className={LABEL}>{t.from}</span>
                <p className="mt-1 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2">
                  {TRIP.origin.city} ({TRIP.origin.code})
                </p>
              </div>
              <div>
                <label htmlFor="destination" className={LABEL}>
                  {t.to}
                </label>
                <select
                  id="destination"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value as DestinationCode)}
                  disabled={stage !== "checkout"}
                  className={FIELD}
                >
                  {Object.values(DESTINATIONS).map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.city} ({d.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="depart-date" className={LABEL}>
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
                  className={FIELD}
                />
              </div>
              <div>
                <label htmlFor="return-date" className={LABEL}>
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
                  className={FIELD}
                />
              </div>
              <div>
                <label htmlFor="adults" className={LABEL}>
                  {t.adults}
                </label>
                <select
                  id="adults"
                  value={adults}
                  onChange={(e) => setAdults(Number(e.target.value))}
                  disabled={stage !== "checkout"}
                  className={FIELD}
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
            <section className={`${CARD} p-5 text-sm text-zinc-600`}>{t.checkingOffer}</section>
          )}

          {stage === "checkout" && offer && content && product && (
            <section className={`${CARD} overflow-hidden border-t-4 border-t-[#00a1de]`}>
              <div className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl font-semibold text-[#003145]">{content.title ?? t.travelProtection}</h3>
                    {content.credibility_badge && (
                      <span className="mt-1 inline-block rounded-full bg-[#fff3d6] px-2.5 py-0.5 text-xs font-semibold text-[#6b4a00]">
                        {content.credibility_badge}
                      </span>
                    )}
                  </div>
                  <p className="text-right">
                    <span className="block text-2xl font-semibold text-[#003145]">{money(premium)}</span>
                    <span className="text-xs text-zinc-600">{t.travellerCount(adults)}</span>
                  </p>
                </div>
                {content.description && <p className="mt-2 text-sm text-zinc-700">{content.description}</p>}

                <ul className="mt-4 space-y-2 text-sm">
                  {Object.values(content.benefits ?? {}).map((b) => (
                    <li key={b} className="flex gap-2">
                      <span className="mt-0.5 text-[#007a4d]">
                        <CheckIcon />
                      </span>
                      <span>{plainText(b)}</span>
                    </li>
                  ))}
                </ul>

                {Object.values(content.exclusions ?? {}).length > 0 && (
                  <p className="mt-3 text-xs text-zinc-600">
                    {t.notCovered} {Object.values(content.exclusions ?? {}).map(plainText).join(" ")}
                  </p>
                )}

                <p className="mt-3 text-sm">
                  <a href={product.details.pds_url} target="_blank" rel="noopener noreferrer" className="text-[#006b9a] underline">
                    {t.policyWording}
                  </a>
                </p>

                <fieldset className="mt-4 space-y-2">
                  <legend className="sr-only">{t.protectionChoice}</legend>
                  <label className={option(choice === "add")}>
                    <input
                      type="radio"
                      name="protection"
                      checked={choice === "add"}
                      onChange={() => setChoice("add")}
                      className="accent-[#006b9a]"
                    />
                    <span>
                      {t.yesProtect} <strong>{money(premium)}</strong> ({t.travellerCount(adults)})
                    </span>
                  </label>
                  <label className={option(choice === "decline")}>
                    <input
                      type="radio"
                      name="protection"
                      checked={choice === "decline"}
                      onChange={() => setChoice("decline")}
                      className="accent-[#006b9a]"
                    />
                    <span>{offer.content.negative_cta ? offer.content.negative_cta : t.noThanks}</span>
                  </label>
                </fieldset>

                <p className="mt-3 text-xs text-zinc-600">{plainText(content.disclaimer_html)}</p>
              </div>
            </section>
          )}

          {/* Basket */}
          <section className={`${CARD} p-5`}>
            <h3 className="text-lg font-semibold text-[#003145]">{t.basket}</h3>
            <dl className="mt-3 space-y-2 text-sm">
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
              <div className="flex items-baseline justify-between border-t border-zinc-200 pt-3 text-[#003145]">
                <dt className="font-semibold">{t.total}</dt>
                <dd className="text-2xl font-semibold">{money(total)}</dd>
              </div>
            </dl>

            {(stage === "checkout" || stage === "paying") && (
              <>
                <button
                  onClick={pay}
                  disabled={!canPay}
                  className="mt-4 w-full rounded-md bg-[#006b9a] px-4 py-3 text-base font-semibold text-white hover:bg-[#005880] disabled:bg-zinc-200 disabled:text-zinc-600"
                >
                  {stage === "paying" ? t.processing : `${t.pay} ${money(total)}`}
                </button>
                {offer && choice === null && stage === "checkout" && (
                  <p className="mt-2 text-xs text-zinc-600">{t.chooseOption}</p>
                )}
              </>
            )}
          </section>

          {/* After payment */}
          {(stage === "paid" || stage === "cancelling" || stage === "cancelled") && (
            <section
              className={`${CARD} border-l-4 p-5 text-sm ${stage === "cancelled" ? "border-l-zinc-400" : "border-l-[#007a4d]"}`}
            >
              <h3 className="text-lg font-semibold text-[#003145]">
                {stage === "cancelled" ? t.tripCancelled : t.bookingConfirmed}
              </h3>

              {booking ? (
                <p className="mt-1">
                  {t.policy} <span className="font-mono">{booking.id}</span>:{" "}
                  <strong>{cancellation?.status ?? booking.status}</strong>
                  {booking.coi?.url && stage !== "cancelled" && (
                    <>
                      {" · "}
                      <a href={booking.coi.url} target="_blank" rel="noopener noreferrer" className="text-[#006b9a] underline">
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
              {notice && <p className="mt-2 rounded-md bg-amber-50 p-2 text-amber-900">{notice}</p>}

              <div className="mt-4 flex flex-wrap gap-2">
                {stage !== "cancelled" && (
                  <button
                    onClick={cancelTrip}
                    disabled={stage === "cancelling"}
                    className="rounded-md border border-red-300 bg-white px-3 py-2 text-red-800 hover:bg-red-50 disabled:opacity-50"
                  >
                    {stage === "cancelling" ? t.cancelling : t.cancelTrip}
                  </button>
                )}
                {booking && (
                  <Link href="/manage" className={SECONDARY_BUTTON}>
                    {t.manageBooking}
                  </Link>
                )}
                <button onClick={startOver} className={SECONDARY_BUTTON}>
                  {t.newBooking}
                </button>
              </div>
            </section>
          )}

          {/* Partner view: what the airline earns, and a control for showing the slow-response behaviour */}
          {stage === "checkout" && (
            <section className="rounded-lg border border-dashed border-zinc-400 bg-zinc-50 p-5 text-sm">
              <h3 className="text-base font-semibold text-zinc-800">
                Partner view <span className="ml-1 font-normal text-zinc-600">· not shown to customers</span>
              </h3>
              <p className="mt-2">
                {offer && commission !== null ? (
                  <>
                    KLM commission if this policy is sold: <strong>{money(commission)}</strong> of the {money(premium)} premium.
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
                <input
                  type="checkbox"
                  checked={slowResponse}
                  onChange={(e) => setSlowResponse(e.target.checked)}
                  className="accent-[#006b9a]"
                />
                <span>
                  Delay XCover&apos;s response by {SLOW_RESPONSE_MS / 1000} seconds (the offer times out after 3 seconds)
                </span>
              </label>
            </section>
          )}
        </main>

        <aside>
          <Inspector calls={calls} onClear={clearCalls} />
        </aside>
      </div>
    </div>
  );
}
