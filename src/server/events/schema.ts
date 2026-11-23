import { z } from "zod";

export const eventTypes = ["ENGAGEMENT", "MEHENDI", "HALDI", "SANGEET", "WEDDING", "RECEPTION", "CUSTOM"] as const;
export const eventTimeZone = "Asia/Kolkata";
// Input is a wall-clock time in IST, never in the browser's local timezone.
const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Enter a valid date and time").refine(value => {
  const d = new Date(`${value}:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 16) === value && +value.slice(0, 4) >= 1900;
}, "Enter a valid calendar date and time");
export const eventSchema = z.object({
  name: z.string().trim().min(1, "Enter an event name").max(120),
  type: z.enum(eventTypes),
  startsAt: localDateTime,
  endsAt: z.union([localDateTime, z.literal("")]).optional().default(""),
  venueName: z.string().trim().max(180).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  description: z.string().trim().max(500).optional().default(""),
}).strict().refine(data => !data.endsAt || data.endsAt > data.startsAt, {
  path: ["endsAt"], message: "End date and time must be later than the start",
});
export type EventInput = z.infer<typeof eventSchema>;
export function eventDates(data: EventInput) {
  return { ...data, startsAt: new Date(`${data.startsAt}:00+05:30`), endsAt: data.endsAt ? new Date(`${data.endsAt}:00+05:30`) : null };
}
export type EventView = {
  id: string; name: string; type: typeof eventTypes[number]; startsAt: string;
  endsAt: string | null; venueName: string; address: string; description: string;
};
export function eventLocalTime(iso: string) {
  return new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 16);
}
export function eventDateLabel(iso: string) {
  const d = new Date(`${eventLocalTime(iso)}:00Z`);
  return `${weekdays[d.getUTCDay()]}, ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function eventTimeLabel(iso: string) {
  const d = new Date(`${eventLocalTime(iso)}:00Z`);
  const hour = d.getUTCHours();
  return `${d.getUTCDate()} ${months[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}, ${String(hour % 12 || 12).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}
// Explicit labels avoid ICU differences between Node and browsers during hydration.
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
