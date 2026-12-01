import "server-only";
import { findWedding } from "@/server/weddings/service";
import { EventModel } from "@/server/events/model";
import { ApiError } from "@/server/http/api-error";
import { GuestModel } from "./model";
import { guestSchema, guestUpdateSchema, type GuestWorkspace } from "./schema";

async function workspace(userId: string) {
  const context = await findWedding(userId);
  if (!context || !["ADMIN", "MANAGER"].includes(context.membership.role)) throw new ApiError(403, "Join a wedding to manage guests");
  return context;
}
function validId(id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new ApiError(404, "Guest not found");
}
export async function listGuests(userId: string): Promise<GuestWorkspace> {
  const { wedding } = await workspace(userId);
  const [guests, events] = await Promise.all([
    GuestModel.find({ weddingId: wedding._id }).sort({ createdAt: -1, _id: -1 }).lean(),
    EventModel.find({ weddingId: wedding._id, archivedAt: null }).sort({ startsAt: 1, _id: 1 }).lean(),
  ]);
  return {
    guests: guests.map(g => ({ id: String(g._id), name: g.name, phone: g.phone, email: g.email, side: g.side, familyGroup: g.familyGroup, invitedEventIds: g.invitedEventIds.map(String) })),
    events: events.map(e => ({ id: String(e._id), name: e.name, startsAt: e.startsAt.toISOString(), venueName: e.venueName })),
  };
}
export async function saveGuest(userId: string, input: unknown, id?: string) {
  const { wedding } = await workspace(userId);
  if (id !== undefined) validId(id);
  const data = id === undefined ? guestSchema.parse(input) : guestUpdateSchema.parse(input);
  const existing = id === undefined ? null : await GuestModel.findOne({ _id: id, weddingId: wedding._id }).lean();
  if (id !== undefined && !existing) throw new ApiError(404, "Guest not found");
  // Keep historical links editable, but every newly linked event must be active and wedding-scoped.
  const previous = new Set(existing?.invitedEventIds.map(String) || []);
  const added = data.invitedEventIds?.filter(eventId => !previous.has(eventId)) || [];
  if (added.length) {
    const count = await EventModel.countDocuments({ _id: { $in: added }, weddingId: wedding._id, archivedAt: null });
    if (count !== added.length) throw new ApiError(400, "Choose active events from your wedding. An event may have been removed; refresh the page and try again.");
  }
  const guest = id === undefined
    ? await GuestModel.create({ ...data, weddingId: wedding._id })
    : await GuestModel.findOneAndUpdate({ _id: id, weddingId: wedding._id }, { $set: data }, { new: true, runValidators: true });
  if (!guest) throw new ApiError(404, "Guest not found");
  return { id: String(guest._id) };
}
export async function removeGuest(userId: string, id: string) {
  const { wedding } = await workspace(userId);
  validId(id);
  if (!await GuestModel.findOneAndDelete({ _id: id, weddingId: wedding._id })) throw new ApiError(404, "Guest not found");
}
