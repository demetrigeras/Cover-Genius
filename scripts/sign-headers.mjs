// Prints the request URL and the signed headers for a manual XCover call,
// for pasting into a desktop API client (Postman, Scalar desktop, Insomnia).
// Run: node --env-file=.env.local scripts/sign-headers.mjs
// The output contains your API key and a signature: treat it like a password.
// The signature is tied to the Date value, so generate fresh headers shortly before sending.
import { createHmac } from "node:crypto";

const { XCOVER_BASE_URL, XCOVER_PARTNER_CODE, XCOVER_API_KEY, XCOVER_API_SECRET } = process.env;

const date = new Date().toUTCString();
const signature = encodeURIComponent(
  createHmac("sha512", XCOVER_API_SECRET).update(`date: ${date}`).digest("base64")
);

console.log(`POST ${XCOVER_BASE_URL}/partners/${XCOVER_PARTNER_CODE}/offers/\n`);
console.log(`Content-Type: application/json`);
console.log(`Date: ${date}`);
console.log(`X-Api-Key: ${XCOVER_API_KEY}`);
console.log(`Authorization: Signature keyId="${XCOVER_API_KEY}",algorithm="hmac-sha512",signature="${signature}"`);
