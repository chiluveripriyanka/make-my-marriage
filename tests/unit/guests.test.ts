import { beforeEach, describe, expect, it, vi } from "vitest";
import { filterGuests, guestSchema, guestUpdateSchema, summarizeGuests, type GuestView } from "@/server/guests/schema";
const mocks = vi.hoisted(() => ({ wedding: vi.fn(), find: vi.fn(), list: vi.fn(), events: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock("@/server/weddings/service", () => ({ findWedding: mocks.wedding }));
vi.mock("@/server/guests/model", () => ({ GuestModel: { findOne: mocks.find, find: mocks.list, create: mocks.create, findOneAndUpdate: mocks.update, findOneAndDelete: mocks.remove } }));
vi.mock("@/server/events/model", () => ({ EventModel: { countDocuments: mocks.count, find: mocks.events } }));
import { listGuests, removeGuest, saveGuest } from "@/server/guests/service";
const id = "abcdefabcdefabcdefabcdef";
const eventId = "123456789012345678901234";
const input = { name: "Rajesh Sharma", side: "BRIDE" };
describe("guest validation and counts", () => {
  it("supports name-only contact details, trims text and normalizes email", () => {
    expect(guestSchema.parse({ ...input, name: " Rajesh Sharma ", email: " Rajesh@Example.com " })).toEqual({ ...input, email: "rajesh@example.com", phone: "", familyGroup: "", invitedEventIds: [] });
    expect(guestUpdateSchema.parse({ name: "New name" })).toEqual({ name: "New name" });
    expect(guestUpdateSchema.safeParse({}).success).toBe(false);
  });
  it.each([{ name: " " }, { name: "a".repeat(121) }, { side: "OTHER" }, { email: "bad-email" }, { phone: "123" }, { phone: "1234567890ext123" }, { phone: "1".repeat(16) }, { familyGroup: "x".repeat(121) }, { invitedEventIds: [eventId, eventId] }, { invitedEventIds: ["bad"] }, { weddingId: id }, { invitationToken: "injected" }, { rsvpStatus: "ATTENDING" }])("rejects invalid or unauthorized input %j", change => {
    expect(guestSchema.safeParse({ ...input, ...change }).success).toBe(false);
    expect(guestUpdateSchema.safeParse(change).success).toBe(false);
  });
  it("requires a side and accepts international phone formatting", () => {
    expect(guestSchema.safeParse({ name: "Rajesh" }).success).toBe(false);
    expect(guestSchema.parse({ ...input, phone: "+91 (98201) 44521" }).phone).toBe("+91 (98201) 44521");
  });
  const guests: GuestView[] = [
    { ...guestSchema.parse({ ...input, phone: "+91 98201 44521", familyGroup: "Sharma Family", invitedEventIds: [eventId] }), id },
    { ...guestSchema.parse({ name: "Meera", side: "BOTH", email: "meera@example.com", familyGroup: "Sharma Family" }), id: eventId },
  ];
  it("counts individuals, not family labels, and keeps Both separate", () => {
    expect(summarizeGuests(guests)).toEqual({ total: 2, bride: 1, groom: 0, both: 1 });
    expect(summarizeGuests([])).toEqual({ total: 0, bride: 0, groom: 0, both: 0 });
  });
  it("searches all contact/group fields and combines side and event filters", () => {
    for (const query of ["rajesh", "9820144521", "+91 98201", "RAJESH SHARMA"]) expect(filterGuests(guests, query, "BRIDE", eventId)).toHaveLength(1);
    expect(filterGuests(guests, "sharma family", "", "")).toHaveLength(2);
    expect(filterGuests(guests, "meera@example", "BOTH", "none")).toHaveLength(1);
    expect(filterGuests(guests, "Meera", "BRIDE", "")).toHaveLength(0);
    expect(filterGuests(guests, ".*", "", "")).toHaveLength(0);
  });
});
describe("guest wedding isolation", () => {
  beforeEach(() => {
    mocks.wedding.mockResolvedValue({ wedding: { _id: "own-wedding" }, membership: { role: "MANAGER" } });
    mocks.find.mockReturnValue({ lean: vi.fn().mockResolvedValue({ _id: id, invitedEventIds: [] }) });
    mocks.create.mockResolvedValue({ _id: id }); mocks.update.mockResolvedValue({ _id: id });
    mocks.remove.mockResolvedValue(null); mocks.count.mockResolvedValue(0);
  });
  it("allows Managers to create guests only in their wedding", async () => {
    await saveGuest("manager", input);
    expect(mocks.create).toHaveBeenCalledWith({ ...guestSchema.parse(input), weddingId: "own-wedding" });
  });
  it("rejects foreign, nonexistent or archived event links before writing", async () => {
    await expect(saveGuest("manager", { ...input, invitedEventIds: [eventId] })).rejects.toMatchObject({ status: 400 });
    expect(mocks.count).toHaveBeenCalledWith({ _id: { $in: [eventId] }, weddingId: "own-wedding", archivedAt: null });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("accepts active event links and preserves optional details on partial updates", async () => {
    mocks.count.mockResolvedValue(1);
    await saveGuest("manager", { invitedEventIds: [eventId] }, id);
    expect(mocks.update).toHaveBeenCalledWith({ _id: id, weddingId: "own-wedding" }, { $set: { invitedEventIds: [eventId] } }, { new: true, runValidators: true });
  });
  it("permits keeping or clearing historical event links", async () => {
    mocks.find.mockReturnValue({ lean: vi.fn().mockResolvedValue({ _id: id, invitedEventIds: [eventId] }) });
    await saveGuest("manager", { name: "New name", invitedEventIds: [eventId] }, id);
    expect(mocks.count).not.toHaveBeenCalled();
    await saveGuest("manager", { invitedEventIds: [] }, id);
    expect(mocks.update).toHaveBeenLastCalledWith(expect.anything(), { $set: { invitedEventIds: [] } }, expect.anything());
  });
  it("scopes edits and removal, reporting foreign or missing guests as not found", async () => {
    mocks.find.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) });
    await expect(saveGuest("manager", { name: "New name" }, id)).rejects.toMatchObject({ status: 404 });
    await expect(removeGuest("manager", id)).rejects.toMatchObject({ status: 404 });
    expect(mocks.find).toHaveBeenCalledWith({ _id: id, weddingId: "own-wedding" });
    expect(mocks.remove).toHaveBeenCalledWith({ _id: id, weddingId: "own-wedding" });
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("lists only current-wedding guests and active events using explicit public fields", async () => {
    mocks.list.mockReturnValue({ sort: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([{ _id: id, ...guestSchema.parse(input), weddingId: "own-wedding", invitationToken: "never-return-this" }]) }) });
    mocks.events.mockReturnValue({ sort: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([]) }) });
    expect(await listGuests("manager")).toEqual({ guests: [{ id, ...guestSchema.parse(input) }], events: [] });
    expect(mocks.list).toHaveBeenCalledWith({ weddingId: "own-wedding" });
    expect(mocks.events).toHaveBeenCalledWith({ weddingId: "own-wedding", archivedAt: null });
  });
  it("rejects missing membership and invalid IDs before mutations", async () => {
    await expect(removeGuest("manager", "bad-id")).rejects.toMatchObject({ status: 404 });
    mocks.wedding.mockResolvedValue(null);
    await expect(saveGuest("outsider", input)).rejects.toMatchObject({ status: 403 });
    await expect(removeGuest("outsider", id)).rejects.toMatchObject({ status: 403 });
    await expect(listGuests("outsider")).rejects.toMatchObject({ status: 403 });
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled();
  });
});
