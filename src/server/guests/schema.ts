import { z } from "zod";

export const guestSides = ["BRIDE", "GROOM", "BOTH"] as const;
export const sideLabels = { BRIDE: "Bride’s Side", GROOM: "Groom’s Side", BOTH: "Both Sides" };
const fields = z.object({
  name: z.string().trim().min(1, "Enter the guest’s full name").max(120, "Name must be 120 characters or fewer"),
  phone: z.string().trim().max(30).refine(value => !value || (/^\+?[\d\s().-]+$/.test(value) && value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15), "Enter a phone number with 7–15 digits, optionally including a country code"),
  email: z.union([z.literal(""), z.string().email("Enter a valid email address").max(254)]).transform(value => value.toLowerCase()),
  side: z.enum(guestSides, { error: "Choose Bride’s Side, Groom’s Side, or Both Sides" }),
  familyGroup: z.string().trim().max(120, "Family / group must be 120 characters or fewer"),
  invitedEventIds: z.array(z.string().regex(/^[a-f\d]{24}$/i).transform(value => value.toLowerCase())).max(100).refine(ids => new Set(ids).size === ids.length, "Choose each event only once"),
}).strict();
export const guestSchema = fields.extend({
  phone: fields.shape.phone.default(""),
  email: z.string().trim().pipe(fields.shape.email).default(""),
  familyGroup: fields.shape.familyGroup.default(""),
  invitedEventIds: fields.shape.invitedEventIds.default([]),
});
export const guestUpdateSchema = fields.extend({ email: z.string().trim().pipe(fields.shape.email) }).partial().refine(data => Object.keys(data).length > 0, "Provide a guest change");
export type GuestInput = z.infer<typeof guestSchema>;
export type GuestView = GuestInput & { id: string };
export type GuestEvent = { id: string; name: string; startsAt: string; venueName: string };
export type GuestWorkspace = { guests: GuestView[]; events: GuestEvent[] };
export type GuestSummary = { total: number; bride: number; groom: number; both: number };
export function summarizeGuests(guests: Pick<GuestView, "side">[]): GuestSummary {
  return guests.reduce((summary, guest) => {
    summary.total++;
    summary[guest.side === "BRIDE" ? "bride" : guest.side === "GROOM" ? "groom" : "both"]++;
    return summary;
  }, { total: 0, bride: 0, groom: 0, both: 0 });
}
export function filterGuests(guests: GuestView[], query: string, side: string, eventId: string) {
  const term = query.trim().toLowerCase();
  const phoneTerm = /^[+\d\s().-]+$/.test(term) ? term.replace(/\D/g, "") : "";
  return guests.filter(g => (!side || g.side === side) && (!eventId || (eventId === "none" ? !g.invitedEventIds.length : g.invitedEventIds.includes(eventId))) &&
    (!term || [g.name, g.phone, g.email, g.familyGroup].some(value => value.toLowerCase().includes(term)) || (phoneTerm && g.phone.replace(/\D/g, "").includes(phoneTerm))));
}
