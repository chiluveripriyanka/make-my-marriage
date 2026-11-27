import { requireUser } from "@/server/auth/authorization";
import { checkOrigin } from "@/server/auth/request";
import { apiSuccess } from "@/server/http/api-response";
import { withErrorHandling } from "@/server/http/route-handler";
import { deleteTask, saveTask } from "@/server/tasks/service";
import { eventBody } from "@/server/events/request";
type Context = { params: Promise<{ id: string }> };
export const runtime = "nodejs";
export const PATCH = withErrorHandling(async (request: Request, context: Context) => {
  checkOrigin(request);
  const userId = await requireUser();
  return apiSuccess(await saveTask(userId, await eventBody(request), (await context.params).id));
});
export const DELETE = withErrorHandling(async (request: Request, context: Context) => {
  checkOrigin(request);
  await deleteTask(await requireUser(), (await context.params).id);
  return apiSuccess({ deleted: true });
});
