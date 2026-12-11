// The sample booking shown in the checkout. Safe to import from the browser.

export type MarketCode = "NL" | "GB";

// A market is where the customer buys: it sets the country and currency sent to XCover.
export type Market = {
  code: MarketCode;
  label: string;
  currency: "EUR" | "GBP";
  locale: string; // number and date format when the checkout is in English
  rate: number; // made-up exchange rate: units of this currency per euro, used for the flight price
};

export const MARKETS: Record<MarketCode, Market> = {
  NL: { code: "NL", label: "Netherlands", currency: "EUR", locale: "en-NL", rate: 1 },
  GB: { code: "GB", label: "United Kingdom", currency: "GBP", locale: "en-GB", rate: 0.855 },
};

export type LanguageCode = "en" | "nl";

// The language of the checkout. It is sent to XCover as customer.language, separately from the market.
export const LANGUAGES: Record<LanguageCode, { code: LanguageCode; label: string }> = {
  en: { code: "en", label: "English" },
  nl: { code: "nl", label: "Nederlands" },
};

/** Read the language from request input: "en" when absent, null when it is not one the checkout offers. */
export function parseLanguage(value: unknown): LanguageCode | null {
  if (value === undefined || value === null) return "en";
  return typeof value === "string" && Object.hasOwn(LANGUAGES, value) ? (value as LanguageCode) : null;
}

export type DestinationCode = "JFK" | "LHR";

// Where the trip goes. Every trip is a return from Amsterdam; XCover prices by destination country.
export type Destination = {
  code: DestinationCode;
  city: string;
  country: string;
  outboundFlight: string;
  inboundFlight: string;
  baseFare: number; // one-way ticket for one adult on an ordinary day, in euros
};

export const DESTINATIONS: Record<DestinationCode, Destination> = {
  JFK: { code: "JFK", city: "New York", country: "US", outboundFlight: "KL641", inboundFlight: "KL642", baseFare: 370 },
  LHR: { code: "LHR", city: "London", country: "GB", outboundFlight: "KL1001", inboundFlight: "KL1002", baseFare: 95 },
};

export const TRIP = {
  reservationNumber: "KL7X2Q",
  origin: { code: "AMS", city: "Amsterdam", country: "NL" },
  // Destination and flight dates are chosen in the checkout; the times are fixed.
  outbound: { departureTime: "10:00:00Z", arrivalTime: "18:20:00Z" },
  // The return flight leaves in the evening and lands the next morning.
  inbound: { departureTime: "22:00:00Z", arrivalTime: "05:30:00Z" },
  passengers: [
    { first_name: "Sanne", last_name: "de Vries" },
    { first_name: "Tom", last_name: "de Vries" },
    { first_name: "Lotte", last_name: "de Vries" },
    { first_name: "Daan", last_name: "de Vries" },
  ],
  contactEmail: "sanne.devries@example.com",
  defaultDestination: "JFK" as DestinationCode,
  defaultAdults: 2,
  maxAdults: 4,
  defaultDepartDate: "2027-03-10",
  defaultReturnDate: "2027-03-17",
  // XCover prices trips that start within 365 days of today, so the window stops short of December 2027.
  earliestDepartDate: "2027-02-01",
  latestDepartDate: "2027-11-30",
  maxTripDays: 90,
};

/** What the customer can change in the checkout before paying. */
export type TripChoice = { adults: number; departDate: string; returnDate: string; destination: DestinationCode };

export const DEFAULT_TRIP_CHOICE: TripChoice = {
  adults: TRIP.defaultAdults,
  departDate: TRIP.defaultDepartDate,
  returnDate: TRIP.defaultReturnDate,
  destination: TRIP.defaultDestination,
};

/** A date (YYYY-MM-DD) moved by a number of days. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** True when the dates make a bookable trip: departure in the sales window, return after it, not too long. */
export function isValidTripDates(departDate: string, returnDate: string): boolean {
  if (!isDate(departDate) || !isDate(returnDate)) return false;
  if (departDate < TRIP.earliestDepartDate || departDate > TRIP.latestDepartDate) return false;
  return returnDate > departDate && returnDate <= addDays(departDate, TRIP.maxTripDays);
}

/** Read a trip choice from request input, falling back to the defaults. Returns null if a value is invalid. */
export function parseTripChoice(
  input: { adults?: unknown; departDate?: unknown; returnDate?: unknown; destination?: unknown } | null | undefined
): TripChoice | null {
  const adults = input?.adults ?? TRIP.defaultAdults;
  const departDate = input?.departDate ?? TRIP.defaultDepartDate;
  const returnDate = input?.returnDate ?? TRIP.defaultReturnDate;
  const destination = input?.destination ?? TRIP.defaultDestination;
  if (typeof destination !== "string" || !Object.hasOwn(DESTINATIONS, destination)) return null;
  if (typeof adults !== "number" || !Number.isInteger(adults) || adults < 1 || adults > TRIP.maxAdults) return null;
  if (typeof departDate !== "string" || typeof returnDate !== "string") return null;
  if (!isValidTripDates(departDate, returnDate)) return null;
  return { adults, departDate, returnDate, destination: destination as DestinationCode };
}

// Made-up fare rules for the demo. A real airline's fares come from its pricing system.
// Month of travel: summer and December cost more, winter less. Index 0 is January.
const MONTH_FACTOR = [0.85, 0.85, 1, 1.15, 1.15, 1.25, 1.4, 1.4, 1.15, 1, 0.85, 1.4];
// Day of travel: Fridays and Sundays cost more, Tuesdays less. Index 0 is Sunday.
const WEEKDAY_FACTOR = [1.2, 1.1, 0.9, 1, 1, 1.2, 1.05];

/** The price of one flight for one adult: route base fare x month factor x weekday factor, in the market's currency. */
export function legFare(market: Market, destination: DestinationCode, date: string): number {
  const day = new Date(`${date}T00:00:00Z`);
  const euros = DESTINATIONS[destination].baseFare * MONTH_FACTOR[day.getUTCMonth()] * WEEKDAY_FACTOR[day.getUTCDay()];
  const fare = euros * market.rate;
  return Math.round(fare * 100) / 100;
}

/** The full itinerary for a trip choice: both flights, who is travelling, and the trip's start and end. */
export function buildTrip(choice: TripChoice) {
  const origin = TRIP.origin;
  const destination = DESTINATIONS[choice.destination];
  const outbound = {
    flight: destination.outboundFlight,
    from: origin.code,
    to: destination.code,
    fromCountry: origin.country,
    date: choice.departDate,
    departure: `${choice.departDate}T${TRIP.outbound.departureTime}`,
    arrival: `${choice.departDate}T${TRIP.outbound.arrivalTime}`,
  };
  const inbound = {
    flight: destination.inboundFlight,
    from: destination.code,
    to: origin.code,
    fromCountry: destination.country,
    date: choice.returnDate,
    departure: `${choice.returnDate}T${TRIP.inbound.departureTime}`,
    arrival: `${addDays(choice.returnDate, 1)}T${TRIP.inbound.arrivalTime}`,
  };
  return {
    adults: choice.adults,
    passengers: TRIP.passengers.slice(0, choice.adults),
    destination,
    route: `${origin.code} → ${destination.code}`,
    outbound,
    inbound,
    tripStart: outbound.departure,
    tripEnd: inbound.arrival,
  };
}

/** The flights' total for everyone travelling, in the market's currency. */
export function tripCost(market: Market, choice: TripChoice): number {
  const perAdult =
    legFare(market, choice.destination, choice.departDate) + legFare(market, choice.destination, choice.returnDate);
  return Math.round(perAdult * choice.adults * 100) / 100;
}

export function formatMoney(amount: number, market: Market, language: LanguageCode = "en"): string {
  return new Intl.NumberFormat(language === "nl" ? "nl-NL" : market.locale, { style: "currency", currency: market.currency }).format(amount);
}
