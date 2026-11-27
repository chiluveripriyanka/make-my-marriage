import Dashboard from "./dashboard";
import { listEvents } from "@/server/events/service";
import { listTasks } from "@/server/tasks/service";
import { redirect } from "next/navigation";
import { requireUser } from "../access";
import { findWedding } from "@/server/weddings/service";
export const metadata = { title: "Wedding Dashboard | Make My Marriage" };
export default async function DashboardPage() {
  const userId = await requireUser();
  const context = await findWedding(userId);
  if (!context) redirect("/onboarding");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const days = Math.max(0, Math.ceil((Date.parse(context.wedding.weddingDate) - Date.parse(today)) / 86400000));
  const [events, tasks] = await Promise.all([listEvents(userId), listTasks(userId)]);
  const now = Date.now();
  const upcoming = events.filter(event => Date.parse(event.endsAt || event.startsAt) >= now).slice(0, 5);
  return <Dashboard days={days} admin={context.membership.role === "ADMIN"} tasks={tasks} events={upcoming} eventCount={events.length} wedding={{ title: context.wedding.title || "Your Wedding", city: context.wedding.location?.city || "", date: context.wedding.weddingDate }} />;
}
