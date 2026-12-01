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
const databaseName = `mmm_guests_e2e_${suffix}`;
const uri = new URL(process.env.MONGODB_URI);
// Preserve authentication against the original database for non-SRV connections.
if (!uri.searchParams.has("authSource")) uri.searchParams.set("authSource", uri.protocol === "mongodb+srv:" ? "admin" : uri.pathname.slice(1) || "admin");
uri.pathname = `/${databaseName}`;
const port = process.env.GUESTS_TEST_PORT || "3111";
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
  const users = ["Admin", "Manager", "Other"].map(name => ({ _id: new mongoose.Types.ObjectId(), name: `Guests Test ${name}`, email: `${name.toLowerCase()}-${suffix}@example.invalid`, emailNormalized: `${name.toLowerCase()}-${suffix}@example.invalid`, passwordHash: "test-session-only" }));
  await db.collection("users").insertMany(users);
  await db.collection("weddings").insertMany([weddingId, otherWeddingId].map((id, i) => ({ _id: id, title: `Guests QA ${i}`, brideName: "Test", groomName: "Wedding", weddingDate: "2027-02-14", timeZone: "Asia/Kolkata", location: { city: "Jaipur" }, createdByUserId: users[i ? 2 : 0]._id, deletedAt: null, website: { slug: `guests-qa-${suffix}-${i}` } })));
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


  const eventIds = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  const foreignEventId = new mongoose.Types.ObjectId();
  phase = "empty state and validation";
  await page.goto(origin + "/app/guests");
  await page.getByRole("heading", { name: "Your celebrations begin with the people you love.", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".guest-primary")).backgroundColor), "rgb(128, 0, 32)");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: "/tmp/mmm-guests-empty-verified.png", fullPage: true });
  await page.getByRole("button", { name: "Add Your First Guest", exact: false }).click();
  await page.getByText("No events yet. Save this guest now and link ceremonies after creating them under Planning → Events.", { exact: true }).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Add Guest", exact: true }).click();
  await page.getByText("Enter the guest’s full name", { exact: true }).waitFor();
  await page.getByLabel("Full name", { exact: false }).fill("Rajesh Sharma");
  await page.locator('input[name="side"][value="BRIDE"]').check();
  await page.getByLabel("Email address", { exact: false }).fill("bad-email");
  await page.getByRole("dialog").getByRole("button", { name: "Add Guest", exact: true }).click();
  await page.getByText("Enter a valid email address", { exact: true }).waitFor();
  await page.getByLabel("Email address", { exact: false }).fill("Rajesh@Example.com");
  await page.getByLabel("Phone number", { exact: false }).fill("+91 98201 44521");
  await page.getByLabel("Family / group", { exact: false }).fill("Sharma Family");
  await page.route("**/api/guests", route => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, error: { message: "Test save failed. Please retry." } }) }), { times: 1 });
  await page.getByRole("dialog").getByRole("button", { name: "Add Guest", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Test save failed." }).waitFor();
  assert.equal(await page.getByLabel("Full name", { exact: false }).inputValue(), "Rajesh Sharma");
  await page.getByRole("dialog").getByRole("button", { name: "Add Guest", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.locator("tbody").getByText("Rajesh Sharma", { exact: true }).waitFor();
  const saved = await db.collection("guests").findOne({ weddingId });
  const id = String(saved._id);
  assert.equal(saved.email, "rajesh@example.com");
  assert.equal(saved.side, "BRIDE");
  assert.deepEqual(saved.invitedEventIds, []);
  await page.reload();
  await page.locator("tbody").getByText("Rajesh Sharma", { exact: true }).waitFor();
  console.log("PASS: empty/no-events states, required fields, email validation, save-error recovery, persistence.");

  phase = "event selection and dashboard";
  await db.collection("events").insertMany([...eventIds.map((_id, i) => ({ _id, weddingId, name: i ? "Wedding Ceremony" : "Royal Sangeet", type: i ? "WEDDING" : "SANGEET", startsAt: new Date("2027-02-12T14:00:00Z"), venueName: "Rambagh Palace", archivedAt: null })), { _id: foreignEventId, weddingId: otherWeddingId, name: "Foreign ceremony", type: "CUSTOM", startsAt: new Date(), archivedAt: null }]);
  await page.goto(origin + "/app/guests?edit=" + id);
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Select All", exact: true }).click();
  assert.equal(await page.getByRole("dialog").locator('input[type="checkbox"]:checked').count(), 2);
  await page.getByRole("button", { name: "Clear Selection", exact: true }).click();
  assert.equal(await page.getByRole("dialog").locator('input[type="checkbox"]:checked').count(), 0);
  await page.getByRole("checkbox", { name: /Royal Sangeet/ }).check();
  await page.screenshot({ path: "/tmp/mmm-guests-form-verified.png", fullPage: true });
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.locator("tbody").getByText("Royal Sangeet", { exact: true }).waitFor();
  assert.deepEqual((await db.collection("guests").findOne({ _id: saved._id })).invitedEventIds.map(String), [String(eventIds[0])]);
  await page.goto(origin + "/app");
  await page.locator(".dash-stats").getByText("1 Guest", { exact: true }).waitFor();
  await page.getByRole("link", { name: "View Guest List →", exact: true }).click();
  await page.getByRole("heading", { name: "Wedding Guests", exact: true }).waitFor();
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await page.getByRole("heading", { name: "Wedding Tasks", exact: true }).waitFor();
  await page.getByRole("link", { name: "Guest List", exact: true }).click();
  await page.getByRole("heading", { name: "Wedding Guests", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".guest-primary")).backgroundColor), "rgb(128, 0, 32)");
  console.log("PASS: select/clear event links, edit deep link, real dashboard count and stylesheet after navigation.");

  phase = "search, filters, counts and pagination";
  const names = ["Meera Sen", "Pooja Verma", "Vikram Malhotra", "Sunita Agarwal", "Aarav Mehta", "Kabir Joshi", "Shalini Kapoor", "Ananya Rao", "Priya Singh"];
  for (let i = 0; i < names.length; i++) {
    const response = await api(contexts[1], "/api/guests", "POST", { name: names[i], side: i % 2 ? "GROOM" : "BOTH", familyGroup: i === 0 ? "Sharma Family" : "College Friends", email: i === 0 ? "rajesh@example.com" : "", invitedEventIds: i % 2 ? [String(eventIds[1])] : [] });
    assert.equal(response.status(), 201);
  }
  await page.reload();
  assert.equal(await page.locator("tbody tr").count(), 8);
  await page.getByRole("button", { name: "Next ›", exact: true }).click();
  await page.getByText("Page 2 of 2", { exact: true }).waitFor();
  for (const term of ["rajesh", "9820144521", "Rajesh@Example.com", "Sharma Family"]) {
    await page.getByRole("searchbox", { name: "Search guests" }).fill(term);
    await page.locator("tbody").getByText("Rajesh Sharma", { exact: true }).waitFor();
    // "rajesh" also matches the shared household email on Meera's record.
    assert.equal(await page.locator("tbody tr").count(), term === "9820144521" ? 1 : 2);
  }
  await page.getByLabel("Filter by side", { exact: true }).selectOption("GROOM");
  await page.getByRole("heading", { name: "No guests match your search & filters.", exact: true }).waitFor();
  await page.locator(".guest-empty").getByRole("button", { name: "Clear Search & Filters", exact: true }).click();
  await page.getByLabel("Filter by invited event", { exact: true }).selectOption(String(eventIds[0]));
  await page.locator("tbody").getByText("Rajesh Sharma", { exact: true }).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page.getByLabel("Filter by invited event", { exact: true }).selectOption("none");
  assert.equal(await page.locator("tbody tr").count(), 5);
  await page.locator(".guest-filter-bottom").getByRole("button").click();
  assert.equal(await page.locator(".guest-stats article").nth(0).locator("strong").textContent(), "10");
  assert.equal(await page.locator(".guest-stats article").nth(1).locator("strong").textContent(), "1");
  assert.equal(await page.locator(".guest-stats article").nth(2).locator("strong").textContent(), "4");
  assert.equal(await page.locator(".guest-stats article").nth(3).locator("strong").textContent(), "5");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: "/tmp/mmm-guests-list-verified.png", fullPage: true });
  await page.setViewportSize({ width: 1024, height: 900 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log("PASS: shared household contacts, individual side counts, all search fields, filters, pagination and no page overflow.");

  phase = "authorization and archived links";
  assert.equal((await api(contexts[2], "/api/guests/" + id, "PATCH", { name: "Foreign edit" })).status(), 404);
  assert.equal((await api(contexts[2], "/api/guests/" + id, "DELETE")).status(), 404);
  assert.equal((await (await api(contexts[2], "/api/guests", "GET")).json()).data.guests.length, 0);
  assert.equal((await api(contexts[0], "/api/guests", "POST", { name: "Foreign link", side: "BOTH", invitedEventIds: [String(foreignEventId)] })).status(), 400);
  assert.equal((await api(contexts[0], "/api/guests/" + id, "PATCH", { weddingId: String(otherWeddingId) })).status(), 400);
  assert.equal((await api(contexts[0], "/api/guests", "POST", { name: "Bad phone", side: "BRIDE", phone: "abc" })).status(), 400);
  assert.equal((await contexts[0].request.post(origin + "/api/guests", { data: { name: "Bad origin", side: "BOTH" }, headers: { Origin: "https://invalid.example" } })).status(), 403);
  assert.equal((await fetch(origin + "/api/guests")).status, 401);
  await db.collection("events").updateOne({ _id: eventIds[0] }, { $set: { archivedAt: new Date() } });
  assert.equal((await api(contexts[0], "/api/guests", "POST", { name: "Archived link", side: "BOTH", invitedEventIds: [String(eventIds[0])] })).status(), 400);
  assert.equal((await api(contexts[1], "/api/guests/" + id, "PATCH", { name: "Rajesh Sharma Updated" })).status(), 200);
  await page.goto(origin + "/app/guests?edit=" + id);
  await page.getByRole("checkbox", { name: /Event unavailable/ }).waitFor();
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByRole("searchbox", { name: "Search guests" }).fill("Rajesh Sharma Updated");
  await page.locator("tbody").getByText("Event unavailable", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit Rajesh Sharma Updated", exact: true }).click();
  await page.getByRole("checkbox", { name: /Event unavailable/ }).uncheck();
  await page.getByRole("checkbox", { name: /Wedding Ceremony/ }).check();
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.locator("tbody").getByText("Wedding Ceremony", { exact: true }).waitFor();
  const managerGuest = await (await api(contexts[1], "/api/guests", "POST", { name: "Manager removal", side: "BOTH" })).json();
  assert.equal((await api(contexts[1], "/api/guests/" + managerGuest.data.id, "DELETE")).status(), 200);
  await db.collection("wedding_memberships").deleteOne({ userId: users[1]._id });
  assert.equal((await api(contexts[1], "/api/guests", "GET")).status(), 403);
  console.log("PASS: Manager CRUD, tenant isolation, signed-out/removed member protection, CSRF, historical links and reassignment.");

  phase = "removal and dashboard refresh";
  await page.getByRole("button", { name: "Remove Rajesh Sharma Updated", exact: true }).click();
  await page.screenshot({ path: "/tmp/mmm-guests-remove-verified.png", fullPage: true });
  await page.getByRole("button", { name: "Keep Guest", exact: true }).click();
  assert(await db.collection("guests").findOne({ _id: saved._id }));
  await page.getByRole("button", { name: "Remove Rajesh Sharma Updated", exact: true }).click();
  await page.getByRole("button", { name: "Remove Guest", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "No guests match your search & filters.", exact: true }).waitFor();
  assert.equal(await db.collection("guests").findOne({ _id: saved._id }), null);
  assert(await db.collection("guests").findOne({ name: "Meera Sen", familyGroup: "Sharma Family" }));
  assert.equal(await db.collection("events").countDocuments({ weddingId }), 2);
  await page.goto(origin + "/app");
  await page.locator(".dash-stats").getByText("9 Guests", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Add Guest", exact: false }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log("PASS: cancel/removal, family and events preserved, live dashboard count, Add Guest deep link, Escape, zero hydration/runtime errors.");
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
    if (connection.db.databaseName === databaseName && /^mmm_guests_e2e_[a-f0-9]{16}$/.test(databaseName)) {
      await connection.dropDatabase();
      console.log("Removed only the temporary Guests test database.");
    }
    await connection.close();
  }
}
