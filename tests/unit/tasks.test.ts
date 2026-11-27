import { beforeEach, describe, expect, it, vi } from "vitest";
import { taskSchema, taskUpdateSchema, taskDateLabel } from "@/server/tasks/schema";
const mocks = vi.hoisted(() => ({ wedding: vi.fn(), find: vi.fn(), update: vi.fn(), create: vi.fn(), remove: vi.fn(), event: vi.fn(), member: vi.fn() }));
vi.mock("@/server/weddings/service", () => ({ findWedding: mocks.wedding }));
vi.mock("@/server/tasks/model", () => ({ TaskModel: { findOne: mocks.find, findOneAndUpdate: mocks.update, create: mocks.create, findOneAndDelete: mocks.remove } }));
vi.mock("@/server/events/model", () => ({ EventModel: { exists: mocks.event } }));
vi.mock("@/server/weddings/models", () => ({ MembershipModel: { exists: mocks.member } }));
import { deleteTask, saveTask } from "@/server/tasks/service";
const id = "abcdefabcdefabcdefabcdef";
const referenceId = "123456789012345678901234";
describe("task validation", () => {
  it("defaults new tasks but never resets omitted fields on a status update", () => {
    expect(taskSchema.parse({ title: " Book flowers " })).toEqual({ title: "Book flowers", description: "", eventId: "", assignedMembershipId: "", dueDate: "", priority: "MEDIUM", status: "TODO" });
    expect(taskUpdateSchema.parse({ status: "COMPLETED" })).toEqual({ status: "COMPLETED" });
    expect(taskUpdateSchema.safeParse({}).success).toBe(false);
  });
  it.each(["2027-02-29", "2027-02-30", "2027-13-01", "2027-02-12T00:00:00Z", "1899-01-01"])("rejects invalid date %s", dueDate => {
    expect(taskSchema.safeParse({ title: "Test", dueDate }).success).toBe(false);
  });
  it("accepts leap days and formats dates deterministically", () => {
    expect(taskSchema.parse({ title: "Test", dueDate: "2028-02-29" }).dueDate).toBe("2028-02-29");
    expect(taskDateLabel("2026-11-27")).toBe("27 Nov 2026");
  });
  it.each([{ title: " " }, { title: "a".repeat(121) }, { description: "a".repeat(1001) }, { weddingId: id }, { assignedMembershipId: "invalid" }, { completedAt: "2026-11-27" }, { status: "OTHER" }])("rejects invalid fields and injected ownership %j", data => {
    expect(taskSchema.safeParse({ title: "Test", ...data }).success).toBe(false);
    expect(taskUpdateSchema.safeParse(data).success).toBe(false);
  });
});
describe("task authorization and lifecycle", () => {
  beforeEach(() => {
    mocks.wedding.mockResolvedValue({ wedding: { _id: "own-wedding" }, membership: { role: "MANAGER" } });
    mocks.find.mockResolvedValue({ _id: id, completedAt: null });
    mocks.create.mockResolvedValue({ _id: id }); mocks.update.mockResolvedValue({ _id: id });
    mocks.event.mockResolvedValue(null); mocks.member.mockResolvedValue(null); mocks.remove.mockResolvedValue(null);
  });
  it("allows Managers to create tasks in their wedding", async () => {
    await saveTask("member", { title: "Book flowers", dueDate: "2027-02-12" });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ weddingId: "own-wedding", dueDate: new Date("2027-02-12T00:00:00Z"), status: "TODO", completedAt: null }));
  });
  it("scopes edit and delete lookups and rejects missing tasks", async () => {
    mocks.find.mockResolvedValue(null);
    await expect(saveTask("member", { title: "Edit" }, id)).rejects.toMatchObject({ status: 404 });
    await expect(deleteTask("member", id)).rejects.toMatchObject({ status: 404 });
    expect(mocks.find).toHaveBeenCalledWith({ _id: id, weddingId: "own-wedding" });
    expect(mocks.remove).toHaveBeenCalledWith({ _id: id, weddingId: "own-wedding" });
  });
  it("rejects foreign or archived events and removed or foreign members", async () => {
    await expect(saveTask("member", { title: "Test", eventId: referenceId })).rejects.toMatchObject({ status: 400 });
    expect(mocks.event).toHaveBeenCalledWith({ _id: referenceId, weddingId: "own-wedding", archivedAt: null });
    await expect(saveTask("member", { assignedMembershipId: referenceId }, id)).rejects.toMatchObject({ status: 400 });
    expect(mocks.member).toHaveBeenCalledWith({ _id: referenceId, weddingId: "own-wedding" });
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled();
  });
  it("completes without overwriting task details and clears completion when reopened", async () => {
    await saveTask("member", { status: "COMPLETED" }, id);
    expect(mocks.update).toHaveBeenLastCalledWith({ _id: id, weddingId: "own-wedding" }, { $set: { status: "COMPLETED", completedAt: expect.any(Date) } }, expect.anything());
    await saveTask("member", { status: "TODO" }, id);
    expect(mocks.update).toHaveBeenLastCalledWith(expect.anything(), { $set: { status: "TODO", completedAt: null } }, expect.anything());
  });
  it("retains historical references and completion time, but permits clearing references", async () => {
    const completedAt = new Date("2026-11-20T10:00:00Z");
    mocks.find.mockResolvedValue({ _id: id, eventId: referenceId, assignedMembershipId: referenceId, completedAt });
    await saveTask("member", { eventId: referenceId, assignedMembershipId: referenceId, status: "COMPLETED" }, id);
    expect(mocks.event).not.toHaveBeenCalled(); expect(mocks.member).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenLastCalledWith(expect.anything(), { $set: { eventId: referenceId, assignedMembershipId: referenceId, status: "COMPLETED", completedAt } }, expect.anything());
    await saveTask("member", { eventId: "", assignedMembershipId: "", dueDate: "" }, id);
    expect(mocks.update).toHaveBeenLastCalledWith(expect.anything(), { $set: { eventId: null, assignedMembershipId: null, dueDate: null } }, expect.anything());
  });
  it("rejects invalid IDs and missing membership", async () => {
    await expect(deleteTask("member", "bad-id")).rejects.toMatchObject({ status: 404 });
    mocks.wedding.mockResolvedValue(null);
    await expect(saveTask("outsider", { title: "Test" })).rejects.toMatchObject({ status: 403 });
    await expect(deleteTask("outsider", id)).rejects.toMatchObject({ status: 403 });
    expect(mocks.find).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled();
  });
});
