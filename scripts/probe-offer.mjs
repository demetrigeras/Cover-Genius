// Sends one signed create-offer call to the XCover sandbox and prints the raw result.
// Run: node --env-file=.env.local scripts/probe-offer.mjs [path-to-body.json]
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const { XCOVER_BASE_URL, XCOVER_PARTNER_CODE, XCOVER_API_KEY, XCOVER_API_SECRET, XCOVER_SCHEMA } = process.env;

const defaultBody = {
  schema: XCOVER_SCHEMA,
  customer: { currency: "EUR", language: "en", country: "NL" },
  context: {},
};
const body = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : defaultBody;

const date = new Date().toUTCString();
const signature = encodeURIComponent(
  createHmac("sha512", XCOVER_API_SECRET).update(`date: ${date}`).digest("base64")
);

const url = `${XCOVER_BASE_URL}/partners/${XCOVER_PARTNER_CODE}/offers/`;
const started = performance.now();
const res = await fetch(url, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Error-Version": "v2",
    Date: date,
    "X-Api-Key": XCOVER_API_KEY,
    Authorization: `Signature keyId="${XCOVER_API_KEY}",algorithm="hmac-sha512",signature="${signature}"`,
  },
  body: JSON.stringify(body),
});
const ms = Math.round(performance.now() - started);
const text = await res.text();

console.log(`POST ${url}`);
console.log(`status ${res.status} in ${ms} ms`);
try {
  console.log(JSON.stringify(JSON.parse(text), null, 2));
} catch {
  console.log(text.slice(0, 2000));
}
