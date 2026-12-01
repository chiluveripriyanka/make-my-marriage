"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { eventDateLabel } from "@/server/events/schema";
import { filterGuests, guestSchema, guestSides, sideLabels, summarizeGuests, type GuestView, type GuestWorkspace } from "@/server/guests/schema";

async function guestRequest(path: string, method: string, body?: unknown) {
  const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error?.message || "Unable to save this change. Please try again.");
  return result.data as { id: string };
}

export default function Guests({ data, initialAction }: { data: GuestWorkspace; initialAction: string }) {
  const router = useRouter();
  const [guests, setGuests] = useState(data.guests);
  const [query, setQuery] = useState("");
  const [side, setSide] = useState("");
  const [eventId, setEventId] = useState("");
  const [page, setPage] = useState(1);
  const [action, setAction] = useState(initialAction);
  const [removing, setRemoving] = useState<GuestView | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => { setGuests(data.guests); }, [data.guests]);
  useEffect(() => { setAction(initialAction); }, [initialAction]);
  const summary = summarizeGuests(guests);
  const filtered = filterGuests(guests, query, side, eventId);
  const pageCount = Math.max(1, Math.ceil(filtered.length / 8));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * 8, currentPage * 8);
  const editing = guests.find(g => g.id === action);
  const range = filtered.length ? `${(currentPage - 1) * 8 + 1}–${Math.min(currentPage * 8, filtered.length)}` : "0";
  const countLabel = `Showing ${range} of ${filtered.length} ${filtered.length === 1 ? "guest" : "guests"}`;
  function clear() { setQuery(""); setSide(""); setEventId(""); setPage(1); }
  function close() {
    setAction(""); setRemoving(null);
    if (initialAction) router.replace("/app/guests", { scroll: false });
  }
  function saved(guest: GuestView, removed: boolean) {
    setGuests(previous => removed ? previous.filter(g => g.id !== guest.id) : previous.some(g => g.id === guest.id) ? previous.map(g => g.id === guest.id ? guest : g) : [guest, ...previous]);
    setNotice(removed ? "Guest removed." : action === "new" ? "Guest added." : "Guest updated.");
    if (action === "new") clear();
    close(); router.refresh();
  }
  return <main className="guests-page">
    <div className="guest-kicker">Guests • Guest List</div>
    <header className="guests-heading">
      <div><h1>Wedding Guests</h1><p>Bring your loved ones together. Plan their place in every celebration.</p></div>
      <button className="guest-primary" onClick={() => setAction("new")}>＋ Add Guest</button>
    </header>
    {notice && <div className="guest-notice" role="status">{notice}<button aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}
    {action && action !== "new" && !editing && <p role="alert">This guest is no longer available. <button onClick={close}>Dismiss</button></p>}
    <section className="guest-stats" aria-label="Guest summary">
      {[
        { label: "Total Guests", count: summary.total, detail: "Individual people on your list", icon: "♧", color: "total" },
        { label: sideLabels.BRIDE, count: summary.bride, detail: "Bride’s family & friends", icon: "♧", color: "bride" },
        { label: sideLabels.GROOM, count: summary.groom, detail: "Groom’s family & friends", icon: "♔", color: "groom" },
        { label: sideLabels.BOTH, count: summary.both, detail: "Mutual friends & loved ones", icon: "∞", color: "both" },
      ].map(stat => <article key={stat.color} className={stat.color}><div><h2>{stat.label}</h2><span aria-hidden="true">{stat.icon}</span></div><strong>{stat.count}</strong><p>{stat.detail}</p></article>)}
    </section>
    <section className="guest-filters" aria-label="Search and filter guests">
      <div className="guest-filter-controls">
        <label className="guest-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search guests" placeholder="Search by name, phone, email, or family/group…" maxLength={254} value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} /></label>
        <select aria-label="Filter by side" value={side} onChange={e => { setSide(e.target.value); setPage(1); }}><option value="">All Sides</option>{guestSides.map(s => <option key={s} value={s}>{sideLabels[s]}</option>)}</select>
        <select aria-label="Filter by invited event" value={eventId} onChange={e => { setEventId(e.target.value); setPage(1); }}><option value="">All Events</option><option value="none">No events linked</option>{data.events.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
      </div>
      <div className="guest-filter-bottom"><button onClick={clear}>↻ Clear Search & Filters</button><span aria-live="polite">{countLabel}</span></div>
    </section>
    {!visible.length ? <section className="guest-empty">
      <div className="guest-empty-art" aria-hidden="true">{guests.length ? "⌕" : "♧"}</div>
      <h2>{guests.length ? "No guests match your search & filters." : "Your celebrations begin with the people you love."}</h2>
      <p>{guests.length ? "Try another name, phone number, or family/group, or clear your filters to see everyone." : "Build your wedding guest list person by person. Add family, friends, and loved ones, then choose their invited events."}</p>
      {guests.length ? <button className="guest-primary" onClick={clear}>Clear Search & Filters</button> : <button className="guest-primary" onClick={() => setAction("new")}>＋ Add Your First Guest</button>}
      {!guests.length && <div className="guest-empty-note">Each entry represents one person. Family/group labels help organize your list without adding extra guests.</div>}
    </section> : <section className="guest-list" aria-label="Wedding guest list">
      <table><thead><tr><th>Guest Name</th><th>Contact Details</th><th>Side</th><th>Family / Group</th><th>Invited Events</th><th>Actions</th></tr></thead>
        <tbody>{visible.map(guest => <tr key={guest.id}>
          <td><div className="guest-identity"><span className={`guest-avatar ${guest.side.toLowerCase()}`} aria-hidden="true">{guest.name.split(/\s+/).map(n => n[0]).slice(0, 2).join("")}</span><strong>{guest.name}</strong></div></td>
          <td><div className="guest-contact">{guest.phone ? <span>{guest.phone}</span> : <em>No phone</em>}{guest.email ? <span>{guest.email}</span> : <em>No email provided</em>}</div></td>
          <td><span className={`guest-side ${guest.side.toLowerCase()}`}>{sideLabels[guest.side]}</span></td>
          <td>{guest.familyGroup || <em>No group</em>}</td>
          <td><EventBadges guest={guest} events={data.events} /></td>
          <td><div className="guest-row-actions"><button aria-label={`Edit ${guest.name}`} onClick={() => setAction(guest.id)}>Edit</button><button className="guest-remove" aria-label={`Remove ${guest.name}`} onClick={() => setRemoving(guest)}>Remove</button></div></td>
        </tr>)}</tbody>
      </table>
      <div className="guest-pagination"><span>{countLabel}</span><div><button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>‹ Previous</button><span>Page {currentPage} of {pageCount}</span><button disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next ›</button></div></div>
    </section>}
    {!data.events.length && <p className="guest-event-help">You can link guests to ceremonies after you create events. <Link href="/app/events">Manage Events →</Link></p>}
    {(action === "new" || editing) && <GuestModal key={action} guest={editing} events={data.events} onClose={close} onSaved={saved} />}
    {removing && <GuestModal guest={removing} events={data.events} removing onClose={close} onSaved={saved} />}
  </main>;
}

function EventBadges({ guest, events }: { guest: GuestView; events: GuestWorkspace["events"] }) {
  return <div className="guest-event-badges">{guest.invitedEventIds.length ? guest.invitedEventIds.map(id => {
    const event = events.find(e => e.id === id);
    return <span key={id} className={event ? "" : "unavailable"}>{event?.name || "Event unavailable"}</span>;
  }) : <em>No events linked</em>}</div>;
}

function GuestModal({ guest, events, removing = false, onClose, onSaved }: { guest?: GuestView; events: GuestWorkspace["events"]; removing?: boolean; onClose: () => void; onSaved: (guest: GuestView, removed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [selectedEvents, setSelectedEvents] = useState(guest?.invitedEventIds || []);
  const unavailable = (guest?.invitedEventIds || []).filter(id => !events.some(e => e.id === id));
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    setError(""); setErrors({});
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = guestSchema.safeParse({ ...form, invitedEventIds: selectedEvents });
    if (!removing && !parsed.success) {
      const issues = Object.fromEntries(parsed.error.issues.map(issue => [String(issue.path[0]), issue.message]));
      setErrors(issues); setError("Please check the highlighted fields.");
      const field = event.currentTarget.elements.namedItem(String(parsed.error.issues[0].path[0]));
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    setBusy(true);
    try {
      const result = await guestRequest(guest ? `/api/guests/${guest.id}` : "/api/guests", removing ? "DELETE" : guest ? "PATCH" : "POST", removing ? undefined : parsed.data);
      onSaved(removing ? guest! : { ...parsed.data!, id: result.id }, removing);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save guest. Please try again."); }
    finally { setBusy(false); }
  }
  function toggleEvent(id: string) { setSelectedEvents(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id]); }
  const fieldError = (name: string) => errors[name] && <small className="guest-field-error" id={`guest-${name}-error`}>{errors[name]}</small>;
  return <dialog className={`guest-dialog ${removing ? "guest-dialog-remove" : ""}`} ref={dialog} aria-labelledby="guest-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={submit} noValidate>
      <header><div><span className="guest-kicker">Guest Directory • {removing ? "Removal" : "Single Entry Record"}</span><h2 id="guest-dialog-title">{removing ? "Remove Guest?" : guest ? "Edit Guest" : "Add New Guest"}</h2><p>{removing ? "Please confirm removal from your wedding guest list." : "Record contact details and the events this guest is invited to."}</p></div><button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}>×</button></header>
      <div className="guest-modal-body">
        {removing && guest ? <><div className="guest-remove-preview"><div><h3>{guest.name}</h3><span className={`guest-side ${guest.side.toLowerCase()}`}>{sideLabels[guest.side]}</span></div><p>{[guest.phone, guest.email].filter(Boolean).join(" · ") || "No contact details"}</p><p>Family / group: {guest.familyGroup || "No group"}</p><EventBadges guest={guest} events={events} /></div><p className="guest-info">Removing this person permanently deletes only their guest record. Other people in their family/group and your wedding events will stay unchanged.</p></> : <fieldset disabled={busy}>
          <label className="guest-field" htmlFor="guest-name">Full name <span aria-hidden="true">*</span></label><input id="guest-name" name="name" required autoFocus maxLength={120} defaultValue={guest?.name} placeholder="e.g. Rajesh Sharma" aria-invalid={!!errors.name} aria-describedby={errors.name ? "guest-name-error" : undefined} />{fieldError("name")}<p className="guest-field-help">Each entry represents one individual guest.</p>
          <fieldset className="guest-side-options"><legend>Side affiliation <span aria-hidden="true">*</span></legend><div>{guestSides.map(s => <label key={s}><input type="radio" name="side" value={s} required defaultChecked={guest?.side === s} /><span aria-hidden="true">{s === "BRIDE" ? "♡" : s === "GROOM" ? "♧" : "∞"}</span><strong>{sideLabels[s]}</strong><small>{s === "BOTH" ? "Mutual friends & loved ones" : `${s === "BRIDE" ? "Bride’s" : "Groom’s"} family & friends`}</small></label>)}</div>{fieldError("side")}</fieldset>
          <div className="guest-form-grid"><div><label className="guest-field" htmlFor="guest-phone">Phone number <small>(optional)</small></label><input id="guest-phone" name="phone" type="tel" maxLength={30} placeholder="e.g. +91 98201 44521" defaultValue={guest?.phone} aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "guest-phone-error" : undefined} />{fieldError("phone")}</div><div><label className="guest-field" htmlFor="guest-email">Email address <small>(optional)</small></label><input id="guest-email" name="email" type="email" maxLength={254} placeholder="name@example.com" defaultValue={guest?.email} aria-invalid={!!errors.email} aria-describedby={errors.email ? "guest-email-error" : undefined} />{fieldError("email")}</div></div>
          <label className="guest-field" htmlFor="guest-familyGroup">Family / group <small>(optional)</small></label><input id="guest-familyGroup" name="familyGroup" maxLength={120} defaultValue={guest?.familyGroup} placeholder="e.g. Sharma Family or College Friends" aria-invalid={!!errors.familyGroup} aria-describedby={errors.familyGroup ? "guest-familyGroup-error" : undefined} />{fieldError("familyGroup")}<p className="guest-field-help">A label to organize guests together. It does not add extra people to your count.</p>
          <fieldset className="guest-event-options"><legend>Invited events <small>(optional)</small></legend>
            {events.length > 0 && <div className="guest-event-toolbar"><span>{events.length} active {events.length === 1 ? "ceremony" : "ceremonies"}</span><div><button type="button" onClick={() => setSelectedEvents([...new Set([...selectedEvents, ...events.map(e => e.id)])])}>Select All</button><button type="button" onClick={() => setSelectedEvents([])}>Clear Selection</button></div></div>}
            {!events.length && <p className="guest-info">No events yet. Save this guest now and link ceremonies after creating them under Planning → Events.</p>}
            <div className="guest-event-options-list">{events.map(e => <label key={e.id}><input type="checkbox" checked={selectedEvents.includes(e.id)} onChange={() => toggleEvent(e.id)} /><span><strong>{e.name}</strong><small>{eventDateLabel(e.startsAt)}{e.venueName && ` · ${e.venueName}`}</small></span></label>)}{unavailable.map((id, i) => <label key={id} className="unavailable"><input type="checkbox" checked={selectedEvents.includes(id)} onChange={() => toggleEvent(id)} /><span><strong>Event unavailable {unavailable.length > 1 ? i + 1 : ""}</strong><small>This linked event was removed. Uncheck it to clear the link.</small></span></label>)}</div>{fieldError("invitedEventIds")}
          </fieldset>
          <p className="guest-info">Selecting events records who is invited. It does not send invitations. Invitation sending and RSVP tracking will be available in a later update.</p>
        </fieldset>}
        {error && <p className="guest-error" role="alert">{error}</p>}
      </div>
      <div className="guest-modal-actions"><button type="button" disabled={busy} onClick={onClose}>{removing ? "Keep Guest" : "Cancel"}</button><button className="guest-primary" type="submit" disabled={busy}>{busy ? removing ? "Removing…" : "Saving…" : removing ? "Remove Guest" : guest ? "Save Changes" : "Add Guest"}</button></div>
    </form>
  </dialog>;
}
