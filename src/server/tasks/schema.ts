import { z } from "zod";

export const priorities = ["LOW", "MEDIUM", "HIGH"] as const;
export const statuses = ["TODO", "IN_PROGRESS", "COMPLETED"] as const;
export const statusLabels = { TODO: "Pending", IN_PROGRESS: "In Progress", COMPLETED: "Completed" };
const reference = z.union([z.string().regex(/^[a-f\d]{24}$/i), z.literal("")]);
const date = z.string().refine(value => {
  if (!value) return true;
  const parsed = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value && +value.slice(0, 4) >= 1900;
}, "Enter a valid calendar date");
const fields = z.object({
  title: z.string().trim().min(1, "Enter a task title").max(120),
  description: z.string().trim().max(1000),
  eventId: reference, assignedMembershipId: reference, dueDate: date,
  priority: z.enum(priorities), status: z.enum(statuses),
}).strict();
export const taskSchema = fields.extend({
  description: fields.shape.description.default(""),
  eventId: reference.default(""), assignedMembershipId: reference.default(""), dueDate: date.default(""),
  priority: fields.shape.priority.default("MEDIUM"), status: fields.shape.status.default("TODO"),
});
// Updates deliberately have no defaults: completing a task must preserve its other fields.
export const taskUpdateSchema = fields.partial().refine(value => Object.keys(value).length > 0, "Provide a task change");
export type TaskInput = z.infer<typeof taskSchema>;
export type TaskView = TaskInput & { id: string; completedAt: string | null };
export type TaskWorkspace = {
  tasks: TaskView[]; currentMembershipId: string;
  events: { id: string; name: string }[];
  members: { id: string; name: string; role: string }[];
};
export function taskDateLabel(value: string) {
  if (!value) return "No due date";
  const [year, month, day] = value.split("-");
  return `${Number(day)} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(month) - 1]} ${year}`;
}
