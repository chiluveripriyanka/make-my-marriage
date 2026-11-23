import { beforeEach, describe, expect, it, vi } from "vitest";
import { eventDates, eventDateLabel, eventTimeLabel, eventLocalTime, eventSchema } from "@/server/events/schema";
const mocks = vi.hoisted(() => ({ wedding: vi.fn(), find: vi.fn(), update: vi.fn(), create: vi.fn() }));
vi.mock("@/server/weddings/service", () => ({ findWedding: mocks.wedding }));
vi.mock("@/server/events/model", () => ({ EventModel: { find: mocks.find, findOneAndUpdate: mocks.update, create: mocks.create } }));
import { deleteEvent, listEvents, saveEvent } from "@/server/events/service";

const input = { name: "Sangeet", type: "SANGEET", startsAt: "2027-02-12T19:30", endsAt: "2027-02-13T02:30" };
const id = "abcdefabcdefabcdefabcdef";
describe("event times and validation", () => {
  it("formats the IST date rollover consistently for browser hydration", () => {
    expect(eventDateLabel("2026-11-27T10:00:00+05:30")).toBe("Friday, 27 November 2026");
    expect(eventDateLabel("2027-02-12T21:00:00.000Z")).toBe("Saturday, 13 February 2027");
    expect(eventTimeLabel("2027-02-12T21:00:00.000Z")).toBe("13 Feb 2027, 02:30 AM");
    expect(eventTimeLabel("2027-02-12T14:00:00.000Z")).toBe("12 Feb 2027, 07:30 PM");
  });
  it("stores IST as UTC and round-trips overnight events", () => {
    const data = eventDates(eventSchema.parse(input));
    expect(data.startsAt.toISOString()).toBe("2027-02-12T14:00:00.000Z");
    expect(data.endsAt!.toISOString()).toBe("2027-02-12T21:00:00.000Z");
    expect(eventLocalTime(data.endsAt!.toISOString())).toBe(input.endsAt);
  });
  it.each(["2027-02-30T10:00", "2027-13-01T10:00", "2027-02-12T24:00", "2027-02-12T19:30Z"])("rejects invalid calendar input %s", startsAt => {
    expect(eventSchema.safeParse({ ...input, startsAt }).success).toBe(false);
  });
  it("rejects equal or earlier end times", () => {
    for (const endsAt of [input.startsAt, "2027-02-11T19:30"]) expect(eventSchema.safeParse({ ...input, endsAt }).success).toBe(false);
  });
  it("permits no end time or venue and rejects injected tenant IDs", () => {
    expect(eventDates(eventSchema.parse({ ...input, endsAt: "" })).endsAt).toBeNull();
    expect(eventSchema.safeParse({ ...input, weddingId: "another-wedding" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...input, name: "   " }).success).toBe(false);
    expect(eventSchema.safeParse({ ...input, description: "x".repeat(501) }).success).toBe(false);
  });
});
describe("event wedding isolation", () => {
  beforeEach(() => {
    mocks.wedding.mockResolvedValue({ wedding: { _id: "own-wedding", timeZone: "Asia/Kolkata" }, membership: { role: "MANAGER" } });
    mocks.update.mockResolvedValue(null);
  });
  it("allows Managers to create events only in their own wedding", async () => {
    mocks.create.mockResolvedValue({ _id: id });
    expect(await saveEvent("member", input)).toEqual({ id });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ weddingId: "own-wedding", startsAt: new Date("2027-02-12T14:00:00Z") }));
  });
  it("scopes edits and deletion to active events in the member's wedding", async () => {
    await expect(saveEvent("member", input, id)).rejects.toMatchObject({ status: 404 });
    await expect(deleteEvent("member", id)).rejects.toMatchObject({ status: 404 });
    for (const [filter] of mocks.update.mock.calls) expect(filter).toEqual({ _id: id, weddingId: "own-wedding", archivedAt: null });
  });
  it("archives events instead of removing historical records", async () => {
    mocks.update.mockResolvedValue({ _id: id });
    await deleteEvent("member", id);
    expect(mocks.update).toHaveBeenCalledWith(expect.anything(), { $set: { archivedAt: expect.any(Date) } });
  });
  it("rejects missing membership before touching events", async () => {
    mocks.wedding.mockResolvedValue(null);
    await expect(saveEvent("outsider", input)).rejects.toMatchObject({ status: 403 });
    await expect(deleteEvent("outsider", id)).rejects.toMatchObject({ status: 403 });
    await expect(listEvents("outsider")).rejects.toMatchObject({ status: 403 });
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.find).not.toHaveBeenCalled();
  });
  it("rejects invalid IDs", async () => {
    await expect(deleteEvent("member", "bad-id")).rejects.toMatchObject({ status: 404 });
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("lists only active events in the current wedding in chronological order", async () => {
    const sort = vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([]) });
    mocks.find.mockReturnValue({ sort });
    expect(await listEvents("member")).toEqual([]);
    expect(mocks.find).toHaveBeenCalledWith({ weddingId: "own-wedding", archivedAt: null });
    expect(sort).toHaveBeenCalledWith({ startsAt: 1, _id: 1 });
  });
});
