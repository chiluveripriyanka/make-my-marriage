import { redirect } from "next/navigation";
import { requireUser } from "../../access";
import { findWedding } from "@/server/weddings/service";
import { listTasks } from "@/server/tasks/service";
import Tasks from "./tasks";
import "./tasks.css";
export const metadata = { title: "Wedding Tasks | Make My Marriage" };
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ new?: string; edit?: string }> }) {
  const userId = await requireUser();
  if (!await findWedding(userId)) redirect("/onboarding");
  const data = await listTasks(userId);
  const query = await searchParams;
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  return <Tasks data={data} today={today} initialAction={query.edit || (query.new === "1" ? "new" : "")} />;
}
