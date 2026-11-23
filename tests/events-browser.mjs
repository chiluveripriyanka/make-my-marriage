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
const databaseName = `mmm_events_e2e_${suffix}`;
const uri = new URL(process.env.MONGODB_URI);
// Preserve authentication against the original database for non-SRV connections.
if (!uri.searchParams.has("authSource")) uri.searchParams.set("authSource", uri.protocol === "mongodb+srv:" ? "admin" : uri.pathname.slice(1) || "admin");
uri.pathname = `/${databaseName}`;
const port = process.env.EVENTS_TEST_PORT || "3101";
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
  const users = ["Admin", "Manager", "Other"].map(name => ({ _id: new mongoose.Types.ObjectId(), name: `Events Test ${name}`, email: `${name.toLowerCase()}-${suffix}@example.invalid`, emailNormalized: `${name.toLowerCase()}-${suffix}@example.invalid`, passwordHash: "test-session-only" }));
  await db.collection("users").insertMany(users);
  await db.collection("weddings").insertMany([weddingId, otherWeddingId].map((id, i) => ({ _id: id, title: `Events QA ${i}`, brideName: "Test", groomName: "Wedding", weddingDate: "2027-02-14", timeZone: "Asia/Kolkata", location: { city: "Jaipur" }, createdByUserId: users[i ? 2 : 0]._id, deletedAt: null, website: { slug: `events-qa-${suffix}-${i}` } })));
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
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const api = (context, path, method, data) => context.request.fetch(`${origin}${path}`, { method, headers: { Origin: origin }, ...(data ? { data } : {}) });
  phase = "empty state and create flow";
  await page.goto(`${origin}/app/events`);
  await page.getByRole("heading", { name: "Your celebrations start here." }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await page.getByRole("button", { name: "Add Your First Event" }).click();
  await page.getByLabel("Event Name", { exact: false }).fill("Royal Sangeet QA");
  await page.getByLabel("Event Type", { exact: false }).selectOption("SANGEET");
  await page.locator('[name="startsAt"]').fill("2027-02-12T19:30");
  await page.locator('[name="endsAt"]').fill("2027-02-12T18:30");
  await page.getByRole("button", { name: "Create Event", exact: true }).click();
  await page.getByText("End date and time must be later than the start", { exact: true }).waitFor();
  await page.locator('[name="endsAt"]').fill("2027-02-13T02:30");
  await page.locator('[name="venueName"]').fill("Rambagh Palace");
  await page.locator('[name="address"]').fill("Jaipur");
  await page.locator('textarea[name="description"]').fill("Family performances and midnight supper.");
  await page.screenshot({ path: "/tmp/mmm-events-form-verified.png", fullPage: true });
  await page.getByRole("button", { name: "Create Event", exact: true }).click();
  await page.getByRole("heading", { name: "Royal Sangeet QA", exact: true }).waitFor();
  await page.getByText("Overnight · ends on another day", { exact: false }).waitFor();
  const saved = await db.collection("events").findOne({ weddingId });
  assert.equal(saved.startsAt.toISOString(), "2027-02-12T14:00:00.000Z");
  assert.equal(saved.endsAt.toISOString(), "2027-02-12T21:00:00.000Z");
  const id = String(saved._id);
  console.log("PASS: create, inline validation, overnight event, UTC persistence.");
  phase = "dashboard and editing";
  await page.goto(`${origin}/app`);
  await page.getByText("1 Event", { exact: true }).waitFor();
  await page.getByRole("link", { name: "View 1 event →", exact: true }).waitFor();
  await page.getByRole("link", { name: "Edit Royal Sangeet QA", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  assert.equal(await page.locator('[name="startsAt"]').inputValue(), "2027-02-12T19:30");
  await page.locator('[name="name"]').fill("Updated Sangeet QA");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await page.getByRole("heading", { name: "Updated Sangeet QA", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Updated Sangeet QA", exact: true }).waitFor();
  await page.screenshot({ path: "/tmp/mmm-events-itinerary-verified.png", fullPage: true });
  console.log("PASS: live dashboard, edit deep link, saved changes survive reload.");
  phase = "manager and access checks";
  const optional = { name: "Manager ceremony", type: "CUSTOM", startsAt: "2027-02-15T10:00" };
  assert.equal((await api(contexts[1], "/api/events", "POST", optional)).status(), 201);
  assert.equal((await api(contexts[1], `/api/events/${id}`, "PATCH", { ...optional, name: "Manager edited Sangeet" })).status(), 200);
  assert.equal((await api(contexts[2], `/api/events/${id}`, "PATCH", optional)).status(), 404);
  assert.equal((await api(contexts[2], `/api/events/${id}`, "DELETE")).status(), 404);
  const otherList = await (await api(contexts[2], "/api/events", "GET")).json();
  assert.equal(otherList.data.events.length, 0);
  assert.equal((await contexts[0].request.post(`${origin}/api/events`, { data: optional, headers: { Origin: "https://invalid.example" } })).status(), 403);
  assert.equal((await fetch(`${origin}/api/events`)).status, 401);
  console.log("PASS: Manager create/edit, optional fields, cross-wedding isolation, CSRF and signed-out protection.");
  phase = "delete confirmation";
  await page.reload();
  await page.getByRole("button", { name: "Delete Manager edited Sangeet", exact: true }).click();
  await page.getByRole("button", { name: "Keep Event", exact: true }).click();
  assert.equal(await page.getByRole("heading", { name: "Manager edited Sangeet", exact: true }).count(), 1);
  await page.getByRole("button", { name: "Delete Manager edited Sangeet", exact: true }).click();
  await page.getByRole("button", { name: "Delete Event", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "Manager edited Sangeet", exact: true }).waitFor({ state: "detached" });
  assert((await db.collection("events").findOne({ _id: saved._id })).archivedAt instanceof Date);
  assert.equal((await api(contexts[0], `/api/events/${id}`, "PATCH", optional)).status(), 404);
  const remaining = await db.collection("events").findOne({ weddingId, archivedAt: null });
  assert.equal((await api(contexts[1], `/api/events/${remaining._id}`, "DELETE")).status(), 200);
  await page.reload();
  await page.getByRole("heading", { name: "Your celebrations start here." }).waitFor();
  await page.goto(`${origin}/app`);
  await page.getByText("0 Events", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS: cancel/delete, archive persistence, Manager deletion, dashboard refresh, no browser runtime errors.");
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
    if (connection.db.databaseName === databaseName && /^mmm_events_e2e_[a-f0-9]{16}$/.test(databaseName)) {
      await connection.dropDatabase();
      console.log("Removed only the temporary Events test database.");
    }
    await connection.close();
  }
}
