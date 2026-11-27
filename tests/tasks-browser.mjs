// Run after npm run build. Requires Playwright and Chrome; see README.
// All records are created in a unique temporary database, never the configured app database.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import nextEnv from "@next/env";
import mongoose from "mongoose";

nextEnv.loadEnvConfig(process.cwd(), true);
assert(existsSync(".next/BUILD_ID"), "Run npm run build before this browser check");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const suffix = randomBytes(8).toString("hex");
const databaseName = `mmm_tasks_e2e_${suffix}`;
const uri = new URL(process.env.MONGODB_URI);
// Preserve authentication against the original database for non-SRV connections.
if (!uri.searchParams.has("authSource")) uri.searchParams.set("authSource", uri.protocol === "mongodb+srv:" ? "admin" : uri.pathname.slice(1) || "admin");
uri.pathname = `/${databaseName}`;
const port = process.env.TASKS_TEST_PORT || "3110";
const origin = `http://127.0.0.1:${port}`;
let connection, server, browser;
let phase = "database connection";
try {
  connection = await mongoose.createConnection(uri.toString(), { serverSelectionTimeoutMS: 15000 }).asPromise();
  const db = connection.db;
  assert.equal(db.databaseName, databaseName);
  console.log("Connected to isolated temporary database.");
  phase = "test setup";
  const weddingId = new mongoose.Types.ObjectId();
  const otherWeddingId = new mongoose.Types.ObjectId();
  const users = ["Admin", "Manager", "Other"].map(name => ({ _id: new mongoose.Types.ObjectId(), name: `Tasks Test ${name}`, email: `${name.toLowerCase()}-${suffix}@example.invalid`, emailNormalized: `${name.toLowerCase()}-${suffix}@example.invalid`, passwordHash: "test-session-only" }));
  await db.collection("users").insertMany(users);
  await db.collection("weddings").insertMany([weddingId, otherWeddingId].map((id, i) => ({ _id: id, title: `Tasks QA ${i}`, brideName: "Test", groomName: "Wedding", weddingDate: "2027-02-14", timeZone: "Asia/Kolkata", location: { city: "Jaipur" }, createdByUserId: users[i ? 2 : 0]._id, deletedAt: null, website: { slug: `tasks-qa-${suffix}-${i}` } })));
  await db.collection("wedding_memberships").insertMany(users.map((user, i) => ({ userId: user._id, weddingId: i === 2 ? otherWeddingId : weddingId, role: i === 1 ? "MANAGER" : "ADMIN", joinedAt: new Date() })));
  const tokens = users.map(() => randomBytes(32).toString("base64url"));
  await db.collection("sessions").insertMany(tokens.map((token, i) => ({ userId: users[i]._id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 3600000) })));
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", port], { env: { ...process.env, MONGODB_URI: uri.toString(), APP_URL: origin, NODE_ENV: "production" }, stdio: "ignore" });
  phase = "server startup";
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error("Test server exited; check port availability");
    try { const r = await fetch(`${origin}/login`); if (r.ok) { ready = true; break; } } catch { /* Waiting for the owned server. */ }
    await delay(500);
  }
  assert(ready, "Test server did not become ready");
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const contexts = await Promise.all(tokens.map(async token => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addCookies([{ name: process.env.SESSION_COOKIE_NAME || "mmm_session", value: token, url: origin, httpOnly: true, sameSite: "Lax" }]);
    return context;
  }));
  const page = await contexts[0].newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const api = (context, path, method, data) => context.request.fetch(`${origin}${path}`, { method, headers: { Origin: origin }, ...(data ? { data } : {}) });

  const memberships = await db.collection("wedding_memberships").find({}).toArray();
  const membership = index => memberships.find(m => m.userId.equals(users[index]._id));
  const eventId = new mongoose.Types.ObjectId();
  const otherEventId = new mongoose.Types.ObjectId();
  await db.collection("events").insertMany([eventId, otherEventId].map((_id, i) => ({ _id, weddingId: i ? otherWeddingId : weddingId, name: i ? "Foreign event" : "Royal Sangeet", type: "SANGEET", startsAt: new Date("2027-02-12T14:00:00Z"), archivedAt: null })));
  phase = "empty state and create flow";
  await page.goto(origin + "/app/tasks");
  await page.getByRole("heading", { name: "A beautiful wedding starts with a little planning." }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await page.screenshot({ path: "/tmp/mmm-tasks-empty-verified.png", fullPage: true });
  await page.getByRole("button", { name: "Add Your First Task", exact: false }).click();
  await page.getByLabel("Task title", { exact: false }).fill("Confirm Mehendi artist QA");
  await page.getByLabel("Description", { exact: true }).fill("Confirm timing and bridal henna.");
  await page.locator('select[name="eventId"]').selectOption(String(eventId));
  await page.locator('select[name="assignedMembershipId"]').selectOption(String(membership(0)._id));
  await page.getByLabel("Due date", { exact: true }).fill("2026-01-28");
  await page.locator('select[name="priority"]').selectOption("HIGH");
  await page.locator('select[name="status"]').selectOption("IN_PROGRESS");
  await page.screenshot({ path: "/tmp/mmm-tasks-form-verified.png", fullPage: true });
  await page.getByRole("button", { name: "Create Task", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByText("Confirm Mehendi artist QA", { exact: true }).waitFor();
  await page.getByText("⚠ Overdue", { exact: true }).waitFor();
  const saved = await db.collection("tasks").findOne({ weddingId });
  const id = String(saved._id);
  assert.equal(saved.dueDate.toISOString(), "2026-01-28T00:00:00.000Z");
  assert.equal(String(saved.assignedMembershipId), String(membership(0)._id));
  assert.equal(saved.priority, "HIGH");
  await page.reload();
  await page.getByText("Confirm Mehendi artist QA", { exact: true }).waitFor();
  console.log("PASS: empty state, creation, assignment, event, priority, date persistence and overdue.");

  phase = "dashboard and completion";
  await page.goto(origin + "/app");
  await page.getByRole("link", { name: "View all (1) →", exact: true }).waitFor();
  await page.route("**/api/tasks/" + id, route => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, error: { message: "Test save failed. Please retry." } }) }), { times: 1 });
  await page.getByRole("checkbox", { name: "Mark Confirm Mehendi artist QA completed", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Test save failed. Please retry." }).waitFor();
  assert.equal(await page.getByRole("checkbox", { name: "Mark Confirm Mehendi artist QA completed", exact: true }).isChecked(), false);
  await page.getByRole("checkbox", { name: "Mark Confirm Mehendi artist QA completed", exact: true }).click();
  await page.getByText("All tasks are complete. Your team is ready for the celebrations!", { exact: true }).waitFor();
  const done = await db.collection("tasks").findOne({ _id: saved._id });
  assert.equal(done.status, "COMPLETED");
  assert(done.completedAt instanceof Date);
  assert.equal(done.description, saved.description);
  assert.equal(String(done.eventId), String(eventId));
  assert.equal(done.priority, "HIGH");
  await page.getByRole("link", { name: "View all (1) →", exact: true }).click();
  await page.getByRole("tab", { name: "Completed (1)", exact: true }).click();
  await page.getByRole("checkbox", { name: "Mark Confirm Mehendi artist QA pending", exact: true }).click();
  await page.getByRole("heading", { name: "No tasks match this view.", exact: true }).waitFor();
  assert.equal((await db.collection("tasks").findOne({ _id: saved._id })).completedAt, null);
  await page.getByRole("button", { name: "Show All Tasks", exact: true }).click();
  await page.getByRole("button", { name: "Edit Confirm Mehendi artist QA", exact: true }).click();
  assert.equal(await page.getByLabel("Due date", { exact: true }).inputValue(), "2026-01-28");
  await page.getByLabel("Task title", { exact: false }).fill("Updated artist QA");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByText("Updated artist QA", { exact: true }).waitFor();
  await page.reload();
  await page.getByText("Updated artist QA", { exact: true }).waitFor();
  console.log("PASS: dashboard counts, completion without data loss, reopening, completed view, editing and reload.");

  phase = "filters and pagination";
  for (let i = 0; i < 9; i++) {
    assert.equal((await api(contexts[1], "/api/tasks", "POST", { title: "Family task " + i, priority: i % 2 ? "LOW" : "MEDIUM", assignedMembershipId: String(membership(1)._id) })).status(), 201);
  }
  await page.reload();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page.getByText("Page 2 of 2", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "My Tasks (1)", exact: true }).click();
  await page.getByText("Updated artist QA", { exact: true }).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page.getByLabel("Filter by priority", { exact: true }).selectOption("LOW");
  await page.getByRole("heading", { name: "No tasks match this view.", exact: true }).waitFor();
  await page.getByRole("button", { name: "Clear Filters", exact: false }).click();
  await page.getByText("Updated artist QA", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "All Tasks (10)", exact: true }).click();
  await page.getByLabel("Filter by event", { exact: true }).selectOption(String(eventId));
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page.getByLabel("Filter by assignee", { exact: true }).selectOption(String(membership(1)._id));
  await page.getByRole("heading", { name: "No tasks match this view.", exact: true }).waitFor();
  await page.getByRole("button", { name: "Clear Filters", exact: false }).click();
  await page.getByLabel("Filter by status", { exact: true }).selectOption("COMPLETED");
  await page.getByRole("heading", { name: "No tasks match this view.", exact: true }).waitFor();
  await page.getByRole("button", { name: "Clear Filters", exact: false }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await page.screenshot({ path: "/tmp/mmm-tasks-list-verified.png", fullPage: true });
  console.log("PASS: My Tasks, event/assignee/priority/status filters, clear filters, pagination and no page overflow.");

  phase = "access and reference isolation";
  const managerTask = await (await api(contexts[1], "/api/tasks", "POST", { title: "Manager deletion test" })).json();
  assert.equal((await api(contexts[1], "/api/tasks/" + managerTask.data.id, "DELETE")).status(), 200);
  assert.equal((await api(contexts[2], "/api/tasks/" + id, "PATCH", { title: "Foreign edit" })).status(), 404);
  assert.equal((await api(contexts[2], "/api/tasks/" + id, "DELETE")).status(), 404);
  const otherList = await (await api(contexts[2], "/api/tasks", "GET")).json();
  assert.equal(otherList.data.tasks.length, 0);
  assert.equal((await api(contexts[0], "/api/tasks", "POST", { title: "Foreign event", eventId: String(otherEventId) })).status(), 400);
  assert.equal((await api(contexts[0], "/api/tasks/" + id, "PATCH", { assignedMembershipId: String(membership(2)._id) })).status(), 400);
  assert.equal((await api(contexts[0], "/api/tasks", "POST", { title: "Inject", weddingId: String(otherWeddingId) })).status(), 400);
  assert.equal((await api(contexts[0], "/api/tasks", "POST", { title: "Invalid date", dueDate: "2027-02-30" })).status(), 400);
  assert.equal((await contexts[0].request.post(origin + "/api/tasks", { data: { title: "Bad origin" }, headers: { Origin: "https://invalid.example" } })).status(), 403);
  assert.equal((await fetch(origin + "/api/tasks")).status, 401);
  assert.equal((await api(contexts[1], "/api/tasks/" + id, "PATCH", { assignedMembershipId: String(membership(1)._id) })).status(), 200);
  await db.collection("events").updateOne({ _id: eventId }, { $set: { archivedAt: new Date() } });
  await db.collection("wedding_memberships").deleteOne({ _id: membership(1)._id });
  assert.equal((await api(contexts[1], "/api/tasks", "GET")).status(), 403);
  assert.equal((await api(contexts[0], "/api/tasks", "POST", { title: "Archived", eventId: String(eventId) })).status(), 400);
  assert.equal((await api(contexts[0], "/api/tasks", "POST", { title: "Removed", assignedMembershipId: String(membership(1)._id) })).status(), 400);
  await page.goto(origin + "/app/tasks?edit=" + id);
  await page.getByRole("dialog").waitFor();
  await page.getByLabel("Task title", { exact: false }).fill("Historical task QA");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByLabel("Filter by priority", { exact: true }).selectOption("HIGH");
  await page.getByText("Event unavailable", { exact: true }).waitFor();
  await page.getByText("Member unavailable", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit Historical task QA", exact: true }).click();
  await page.locator('select[name="eventId"]').selectOption("");
  await page.locator('select[name="assignedMembershipId"]').selectOption(String(membership(0)._id));
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.locator("tbody").getByText("No event", { exact: true }).waitFor();
  console.log("PASS: tenant isolation, foreign/archived/removed reference rejection, CSRF, auth, historical links and reassignment.");

  phase = "delete confirmation and dashboard deep link";
  await page.getByRole("button", { name: "Delete Historical task QA", exact: true }).click();
  await page.screenshot({ path: "/tmp/mmm-tasks-delete-verified.png", fullPage: true });
  await page.getByRole("button", { name: "Keep Task", exact: true }).click();
  assert(await db.collection("tasks").findOne({ _id: saved._id }));
  await page.getByRole("button", { name: "Delete Historical task QA", exact: true }).click();
  await page.getByRole("button", { name: "Delete Task", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "No tasks match this view.", exact: true }).waitFor();
  assert.equal(await db.collection("tasks").findOne({ _id: saved._id }), null);
  assert(await db.collection("events").findOne({ _id: eventId }));
  assert(await db.collection("wedding_memberships").findOne({ _id: membership(0)._id }));
  await page.goto(origin + "/app");
  await page.getByRole("link", { name: "View all (9) →", exact: true }).waitFor();
  await page.getByRole("link", { name: "Add Task", exact: false }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.setViewportSize({ width: 1024, height: 900 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  assert.deepEqual(errors, []);
  console.log("PASS: cancel/delete, related records preserved, live dashboard counts, Add Task deep link, Escape and zero hydration/runtime errors.");
} catch (error) {
  console.error(`FAIL during ${phase}: ${error.name}`);
  // Browser assertion errors do not include database credentials.
  if (phase !== "database connection" && phase !== "test setup") console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await delay(1000);
    if (server.exitCode === null) server.kill("SIGKILL");
    server.unref();
  }
  if (connection) {
    if (connection.db.databaseName === databaseName && /^mmm_tasks_e2e_[a-f0-9]{16}$/.test(databaseName)) {
      await connection.dropDatabase();
      console.log("Removed only the temporary Tasks test database.");
    }
    await connection.close();
  }
}

