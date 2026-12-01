import { redirect } from "next/navigation";
import { requireUser } from "../../access";
import { findWedding } from "@/server/weddings/service";
import { listGuests } from "@/server/guests/service";
import Guests from "./guests";
import "./guests.css";

export const metadata = { title: "Wedding Guests | Make My Marriage" };
export default async function GuestsPage({ searchParams }: { searchParams: Promise<{ new?: string; edit?: string }> }) {
  const userId = await requireUser();
  if (!await findWedding(userId)) redirect("/onboarding");
  const data = await listGuests(userId);
  const query = await searchParams;
  return <Guests data={data} initialAction={query.edit || (query.new === "1" ? "new" : "")} />;
}
