import { requireUser } from "@/server/auth/authorization";
import { checkOrigin } from "@/server/auth/request";
import { apiSuccess } from "@/server/http/api-response";
import { withErrorHandling } from "@/server/http/route-handler";
import { deleteEvent, saveEvent } from "@/server/events/service";
import { eventBody } from "@/server/events/request";
type Context = { params: Promise<{ id: string }> };
export const runtime = "nodejs";
export const PATCH = withErrorHandling(async (request: Request, context: Context) => {
  checkOrigin(request);
  const userId = await requireUser();
  return apiSuccess(await saveEvent(userId, await eventBody(request), (await context.params).id));
});
export const DELETE = withErrorHandling(async (request: Request, context: Context) => {
  checkOrigin(request);
  const userId = await requireUser();
  await deleteEvent(userId, (await context.params).id);
  return apiSuccess({ deleted: true });
});
