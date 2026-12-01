import { requireUser } from "@/server/auth/authorization";
import { checkOrigin } from "@/server/auth/request";
import { apiSuccess } from "@/server/http/api-response";
import { withErrorHandling } from "@/server/http/route-handler";
import { listGuests, saveGuest } from "@/server/guests/service";
import { guestBody } from "@/server/guests/request";
export const runtime = "nodejs";
export const GET = withErrorHandling(async () => apiSuccess(await listGuests(await requireUser())));
export const POST = withErrorHandling(async (request: Request) => {
  checkOrigin(request);
  const userId = await requireUser();
  return apiSuccess(await saveGuest(userId, await guestBody(request)), 201);
});
