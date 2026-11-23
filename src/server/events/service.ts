import "server-only";
import { findWedding } from "@/server/weddings/service";
import { ApiError } from "@/server/http/api-error";
import { EventModel } from "./model";
import { eventDates, eventSchema, eventTimeZone, type EventView } from "./schema";

async function workspace(userId: string) {
  const context = await findWedding(userId);
  if (!context || !["ADMIN", "MANAGER"].includes(context.membership.role)) throw new ApiError(403, "Join a wedding to manage events");
  return context;
}
function validId(id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new ApiError(404, "Event not found");
}
export async function listEvents(userId: string): Promise<EventView[]> {
  const { wedding } = await workspace(userId);
  const events = await EventModel.find({ weddingId: wedding._id, archivedAt: null }).sort({ startsAt: 1, _id: 1 }).lean();
  return events.map(e => ({ id: String(e._id), name: e.name, type: e.type, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt?.toISOString() || null, venueName: e.venueName, address: e.address, description: e.description }));
}
export async function saveEvent(userId: string, input: unknown, id?: string) {
  const { wedding } = await workspace(userId);
  if ((wedding.timeZone || eventTimeZone) !== eventTimeZone) throw new ApiError(400, "Event editing currently supports Asia/Kolkata time only");
  if (id !== undefined) validId(id);
  const data = eventDates(eventSchema.parse(input));
  if (id !== undefined) {
    const event = await EventModel.findOneAndUpdate({ _id: id, weddingId: wedding._id, archivedAt: null }, { $set: data }, { new: true, runValidators: true });
    if (!event) throw new ApiError(404, "Event not found or already deleted");
    return { id: String(event._id) };
  }
  const event = await EventModel.create({ ...data, weddingId: wedding._id });
  return { id: String(event._id) };
}
export async function deleteEvent(userId: string, id: string) {
  const { wedding } = await workspace(userId);
  validId(id);
  const event = await EventModel.findOneAndUpdate({ _id: id, weddingId: wedding._id, archivedAt: null }, { $set: { archivedAt: new Date() } });
  if (!event) throw new ApiError(404, "Event not found or already deleted");
}
