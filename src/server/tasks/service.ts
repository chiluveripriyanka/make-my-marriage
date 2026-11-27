import "server-only";
import { findWedding } from "@/server/weddings/service";
import { MembershipModel } from "@/server/weddings/models";
import { UserModel } from "@/server/auth/models";
import { EventModel } from "@/server/events/model";
import { ApiError } from "@/server/http/api-error";
import { TaskModel } from "./model";
import { taskSchema, taskUpdateSchema, type TaskWorkspace } from "./schema";

async function workspace(userId: string) {
  const context = await findWedding(userId);
  if (!context || !["ADMIN", "MANAGER"].includes(context.membership.role)) throw new ApiError(403, "Join a wedding to manage tasks");
  return context;
}
function validId(id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new ApiError(404, "Task not found");
}
export async function listTasks(userId: string): Promise<TaskWorkspace> {
  const { wedding, membership } = await workspace(userId);
  const [tasks, events, members] = await Promise.all([
    TaskModel.find({ weddingId: wedding._id }).sort({ createdAt: -1, _id: -1 }).lean(),
    EventModel.find({ weddingId: wedding._id, archivedAt: null }).sort({ startsAt: 1 }).lean(),
    MembershipModel.find({ weddingId: wedding._id }).lean(),
  ]);
  const users = await UserModel.find({ _id: { $in: members.map(m => m.userId) } }).select("name").lean();
  const names = new Map(users.map(u => [String(u._id), u.name]));
  return {
    currentMembershipId: String(membership._id),
    events: events.map(e => ({ id: String(e._id), name: e.name })),
    members: members.map(m => ({ id: String(m._id), name: names.get(String(m.userId)) || "Wedding member", role: m.role })),
    tasks: tasks.map(t => ({ id: String(t._id), title: t.title, description: t.description, eventId: t.eventId ? String(t.eventId) : "", assignedMembershipId: t.assignedMembershipId ? String(t.assignedMembershipId) : "", dueDate: t.dueDate?.toISOString().slice(0, 10) || "", priority: t.priority, status: t.status, completedAt: t.completedAt?.toISOString() || null })),
  };
}
export async function saveTask(userId: string, input: unknown, id?: string) {
  const { wedding } = await workspace(userId);
  if (id !== undefined) validId(id);
  const data = id === undefined ? taskSchema.parse(input) : taskUpdateSchema.parse(input);
  const existing = id === undefined ? null : await TaskModel.findOne({ _id: id, weddingId: wedding._id });
  if (id !== undefined && !existing) throw new ApiError(404, "Task not found");
  // Unchanged references may be historical; new assignments must be active and in this wedding.
  if (data.eventId && data.eventId !== String(existing?.eventId || "") && !await EventModel.exists({ _id: data.eventId, weddingId: wedding._id, archivedAt: null })) throw new ApiError(400, "Choose an active event from your wedding");
  if (data.assignedMembershipId && data.assignedMembershipId !== String(existing?.assignedMembershipId || "") && !await MembershipModel.exists({ _id: data.assignedMembershipId, weddingId: wedding._id })) throw new ApiError(400, "Choose a current member of your wedding");
  const values = {
    ...data,
    ...(data.eventId !== undefined ? { eventId: data.eventId || null } : {}),
    ...(data.assignedMembershipId !== undefined ? { assignedMembershipId: data.assignedMembershipId || null } : {}),
    ...(data.dueDate !== undefined ? { dueDate: data.dueDate ? new Date(`${data.dueDate}T00:00:00Z`) : null } : {}),
    ...(data.status !== undefined ? { completedAt: data.status === "COMPLETED" ? existing?.completedAt || new Date() : null } : {}),
  };
  const task = id === undefined
    ? await TaskModel.create({ ...values, weddingId: wedding._id })
    : await TaskModel.findOneAndUpdate({ _id: id, weddingId: wedding._id }, { $set: values }, { new: true, runValidators: true });
  if (!task) throw new ApiError(404, "Task not found");
  return { id: String(task._id) };
}
export async function deleteTask(userId: string, id: string) {
  const { wedding } = await workspace(userId);
  validId(id);
  if (!await TaskModel.findOneAndDelete({ _id: id, weddingId: wedding._id })) throw new ApiError(404, "Task not found");
}
