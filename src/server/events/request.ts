import "server-only";
import { ApiError } from "@/server/http/api-error";

export async function eventBody(request: Request) {
  const text = await request.text();
  if (text.length > 8192) throw new ApiError(413, "Request too large");
  try { return JSON.parse(text); } catch { throw new ApiError(400, "Invalid JSON"); }
}
