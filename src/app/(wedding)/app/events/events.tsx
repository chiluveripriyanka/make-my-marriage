"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { eventDateLabel, eventLocalTime, eventSchema, eventTimeLabel, eventTypes, type EventView } from "@/server/events/schema";

function Modal({ title, children, onClose, busy, compact = false }: { title: string; children: ReactNode; onClose: () => void; busy: boolean; compact?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => { dialog?.close(); }; }, []);
  return <dialog ref={ref} className={`event-modal ${compact ? "compact" : ""}`} aria-labelledby="event-dialog-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
    <header><div><span className="event-eyebrow">{compact ? "Itinerary management" : "Ceremony specification"}</span><h2 id="event-dialog-title">{title}</h2></div><button type="button" className="event-close" aria-label="Close dialog" disabled={busy} onClick={onClose}>×</button></header>{children}
  </dialog>;
}

function EventForm({ event, onClose, onSaved }: { event?: EventView; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string[] | undefined>>({});
  const errorRef = useRef<HTMLParagraphElement>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(""); setFields({});
    const input = Object.fromEntries(new FormData(e.currentTarget));
    const result = eventSchema.safeParse(input);
    if (!result.success) { setFields(result.error.flatten().fieldErrors); setError("Please correct the highlighted fields."); requestAnimationFrame(() => errorRef.current?.focus()); return; }
    setBusy(true);
    try {
      const response = await fetch(event ? `/api/events/${event.id}` : "/api/events", { method: event ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(result.data) });
      const body = await response.json();
      if (!response.ok) { setFields(body.error?.details?.fieldErrors || {}); throw new Error(body.error?.message || "Unable to save event"); }
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save. Please try again."); requestAnimationFrame(() => errorRef.current?.focus()); }
    finally { setBusy(false); }
  }
  function field(name: string, label: string, type = "text", required = false, maxLength?: number) {
    const value = name === "startsAt" ? (event ? eventLocalTime(event.startsAt) : "") : name === "endsAt" ? (event?.endsAt ? eventLocalTime(event.endsAt) : "") : event?.[name as "name" | "venueName" | "address"] || "";
    return <label className="event-field">{label} {required ? <span className="event-required">*</span> : <small>(Optional)</small>}<input name={name} type={type} defaultValue={value} required={required} maxLength={maxLength} aria-invalid={!!fields[name]} aria-describedby={fields[name] ? `${name}-error` : undefined} />{fields[name] && <span className="event-field-error" id={`${name}-error`}>{fields[name]?.[0]}</span>}</label>;
  }
  return <Modal title={event ? "Edit Event" : "Create Event"} onClose={onClose} busy={busy}>
    <p>Define ceremony timings, venue location, and notes for your family.</p><span className="event-timezone">◷ Timezone: Asia/Kolkata (IST · GMT+5:30)</span>
    <form onSubmit={submit} onChange={() => { setFields({}); setError(""); }}><fieldset disabled={busy}>
      {field("name", "Event Name", "text", true, 120)}
      <label className="event-field">Event Type <span className="event-required">*</span><select name="type" defaultValue={event?.type || "WEDDING"} required>{eventTypes.map(type => <option key={type} value={type}>{type.charAt(0) + type.slice(1).toLowerCase()}</option>)}</select></label>
      <div className="event-form-grid">{field("startsAt", "Start Date & Time", "datetime-local", true)}{field("endsAt", "End Date & Time", "datetime-local")}</div>
      <p className="event-help">For overnight ceremonies, select the following day as the end date. End time must be later than the start.</p>
      {field("venueName", "Venue Name", "text", false, 180)}{field("address", "Address", "text", false, 500)}
      <label className="event-field">Notes & Ceremony Details <small>(Optional · up to 500 characters)</small><textarea name="description" rows={4} maxLength={500} defaultValue={event?.description || ""} /></label>
    </fieldset>
    {error && <p className="event-error" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}
    <footer className="event-modal-actions"><button type="button" className="dash-button" disabled={busy} onClick={onClose}>Cancel</button><button className="dash-button primary" disabled={busy}>{busy ? "Saving…" : event ? "Save Changes" : "Create Event"}</button></footer></form>
  </Modal>;
}

function DeleteEvent({ event, onClose, onDeleted }: { event: EventView; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/events/${event.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Unable to delete event");
      onDeleted();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to delete. Please try again."); }
    finally { setBusy(false); }
  }
  return <Modal title="Delete Ceremony?" onClose={onClose} busy={busy} compact><p>This ceremony will be removed from your wedding itinerary and upcoming events. Existing records will be preserved.</p><div className="event-delete-preview"><span className="event-eyebrow">Selected ceremony</span><h3>{event.name}</h3><p>▦ {eventTimeLabel(event.startsAt)}</p><p>⌖ {event.venueName || "Venue to be confirmed"}</p></div>{error && <p className="event-error" role="alert">{error}</p>}<footer className="event-modal-actions"><button className="dash-button" disabled={busy} onClick={onClose} autoFocus>Keep Event</button><button className="dash-button primary" disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete Event"}</button></footer></Modal>;
}

export default function Events({ events, initialAction }: { events: EventView[]; initialAction: string }) {
  const router = useRouter();
  const initialEvent = events.find(e => e.id === initialAction);
  const [form, setForm] = useState<EventView | "new" | null>(initialAction === "new" ? "new" : initialEvent || null);
  const [removing, setRemoving] = useState<EventView | null>(null);
  const [message, setMessage] = useState(initialAction && initialAction !== "new" && !initialEvent ? "This event is unavailable or has been deleted." : "");
  function close() { setForm(null); setRemoving(null); if (initialAction) router.replace("/app/events", { scroll: false }); }
  function saved(text: string) { close(); setMessage(text); router.refresh(); }
  const groups = new Map<string, EventView[]>();
  for (const event of events) { const date = eventLocalTime(event.startsAt).slice(0, 10); groups.set(date, [...(groups.get(date) || []), event]); }
  return <main className="events-page"><header className="events-hero"><div><span className="event-eyebrow">Planning · Master ceremonies</span><div className="events-title"><h1>Wedding Events</h1><span className="event-pill">{events.length} Scheduled {events.length === 1 ? "Ceremony" : "Ceremonies"}</span></div><p className="events-subtitle">Every celebration, beautifully planned.</p><p className="event-timezone">◷ All timings shown in India Standard Time (Asia/Kolkata)</p></div><button className="dash-button primary" onClick={() => setForm("new")}>＋ Add Event</button></header>
    {message && <div className="event-feedback" role="status">{message}<button aria-label="Dismiss message" onClick={() => setMessage("")}>×</button></div>}
    {!events.length ? <section className="events-empty"><div className="events-empty-art" aria-hidden="true">✧<span>♧</span>✧</div><span className="event-eyebrow">Shubh aarambh</span><h2>Your celebrations start here.</h2><p>Add your ceremonies—from an intimate Mehendi to the sacred Vivah and grand Reception. Bring dates, timings, and venues together for your family.</p><button className="dash-button primary" onClick={() => setForm("new")}>＋ Add Your First Event</button><small>All event schedules use Asia/Kolkata (IST).</small></section> : <div className="events-itinerary">{Array.from(groups.entries()).map(([date, dayEvents], day) => <section key={date} className="event-day"><header><span aria-hidden="true">▦</span><div><h2>{eventDateLabel(dayEvents[0].startsAt)}</h2><p>DAY {day + 1} · {dayEvents.length} {dayEvents.length === 1 ? "CEREMONY" : "CEREMONIES"}</p></div></header>{dayEvents.map(event => {
      const overnight = !!event.endsAt && eventLocalTime(event.endsAt).slice(0, 10) !== date;
      return <article className="event-card" key={event.id}><div className="event-card-name"><span className={`event-pill ${event.type === "WEDDING" ? "wine" : ""}`}>✧ {event.type}</span>{overnight && <span className="event-pill overnight">☾ Overnight · ends on another day</span>}<h3>{event.name}</h3><div className="event-ornament" aria-hidden="true">{event.type === "SANGEET" ? "♫" : event.type === "HALDI" ? "☼" : "♧"}</div></div><div className="event-card-details"><div className={overnight ? "event-time overnight-time" : "event-time"}><strong>◷ {eventTimeLabel(event.startsAt)}</strong>{event.endsAt && <strong>Ends: {eventTimeLabel(event.endsAt)}</strong>}</div><div className="event-venue"><strong>⌖ {event.venueName || "Venue to be confirmed"}</strong>{event.address && <p>{event.address}</p>}</div>{event.description && <div className="event-notes"><span className="event-eyebrow">Ceremony notes</span><p>{event.description}</p></div>}</div><div className="event-card-actions"><button className="dash-button" aria-label={`Edit ${event.name}`} onClick={() => setForm(event)}>✎ Edit</button><button className="dash-button" aria-label={`Delete ${event.name}`} onClick={() => setRemoving(event)}>Delete</button></div></article>;
    })}</section>)}</div>}
    {form && <EventForm event={form === "new" ? undefined : form} onClose={close} onSaved={() => saved(form === "new" ? "Event created." : "Event updated.")} />}
    {removing && <DeleteEvent event={removing} onClose={close} onDeleted={() => saved("Event removed from the itinerary.")} />}
  </main>;
}
