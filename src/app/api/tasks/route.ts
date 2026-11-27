import { requireUser } from "@/server/auth/authorization";
import { checkOrigin } from "@/server/auth/request";
import { apiSuccess } from "@/server/http/api-response";
import { withErrorHandling } from "@/server/http/route-handler";
import { listTasks, saveTask } from "@/server/tasks/service";
import { eventBody } from "@/server/events/request";
export const runtime = "nodejs";
export const GET = withErrorHandling(async () => apiSuccess(await listTasks(await requireUser())));
export const POST = withErrorHandling(async (request: Request) => {
  checkOrigin(request);
  const userId = await requireUser();
  return apiSuccess(await saveTask(userId, await eventBody(request)), 201);
});
