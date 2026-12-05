// The sample booking shown in the mock checkout. Safe to import from the browser.

export type MarketCode = "NL" | "GB";

export type Market = {
  code: MarketCode;
  label: string;
  currency: "EUR" | "GBP";
  language: string;
  locale: string;
  tripCost: number; // ticket price for both passengers, in this market's currency
};

export const MARKETS: Record<MarketCode, Market> = {
  NL: { code: "NL", label: "Netherlands", currency: "EUR", language: "en", locale: "en-NL", tripCost: 1480 },
  GB: { code: "GB", label: "United Kingdom", currency: "GBP", language: "en", locale: "en-GB", tripCost: 1265 },
};

export const TRIP = {
  reservationNumber: "KL7X2Q",
  adults: 2,
  outbound: {
    flight: "KL641", from: "AMS", to: "JFK", fromCountry: "NL",
    departure: "2027-03-10T10:00:00Z", arrival: "2027-03-10T18:20:00Z",
  },
  inbound: {
    flight: "KL642", from: "JFK", to: "AMS", fromCountry: "US",
    departure: "2027-03-17T22:00:00Z", arrival: "2027-03-18T05:30:00Z",
  },
  passengers: [
    { first_name: "Sanne", last_name: "de Vries" },
    { first_name: "Tom", last_name: "de Vries" },
  ],
  contactEmail: "sanne.devries@example.com",
};

export function formatMoney(amount: number, market: Market): string {
  return new Intl.NumberFormat(market.locale, { style: "currency", currency: market.currency }).format(amount);
}
