import { badRequest, isSafeId, partnerPath, toResponse, xcoverRequest } from "@/lib/xcover";

// Customer declined: record that the offer was not taken.
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  if (!isSafeId(input?.offerId)) return badRequest("offerId is required");

  return toResponse(await xcoverRequest("POST", `${partnerPath()}/offers/${input.offerId}/opt_out/`));
}
