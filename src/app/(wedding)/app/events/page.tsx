import { redirect } from "next/navigation";
import { requireUser } from "../../access";
import { findWedding } from "@/server/weddings/service";
import { listEvents } from "@/server/events/service";
import Events from "./events";
import "./events.css";

export const metadata = { title: "Wedding Events | Make My Marriage" };
export default async function EventsPage({ searchParams }: { searchParams: Promise<{ new?: string; edit?: string }> }) {
  const userId = await requireUser();
  if (!await findWedding(userId)) redirect("/onboarding");
  const events = await listEvents(userId);
  const query = await searchParams;
  return <Events events={events} initialAction={query.edit || (query.new === "1" ? "new" : "")} />;
}
