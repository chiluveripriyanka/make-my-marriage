"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { priorities, statuses, statusLabels, taskDateLabel, taskSchema, type TaskView, type TaskWorkspace } from "@/server/tasks/schema";
import { TaskCompletion, taskRequest } from "./task-controls";

export default function Tasks({ data, today, initialAction }: { data: TaskWorkspace; today: string; initialAction: string }) {
  const router = useRouter();
  const [tab, setTab] = useState("all");
  const [filters, setFilters] = useState({ event: "", member: "", priority: "", status: "" });
  const [page, setPage] = useState(1);
  const [action, setAction] = useState(initialAction);
  const [removing, setRemoving] = useState<TaskView | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => { setAction(initialAction); }, [initialAction]);
  const completed = data.tasks.filter(t => t.status === "COMPLETED").length;
  const mine = data.tasks.filter(t => t.assignedMembershipId === data.currentMembershipId).length;
  const filtered = data.tasks.filter(t => (tab !== "mine" || t.assignedMembershipId === data.currentMembershipId) && (tab !== "completed" || t.status === "COMPLETED") && (!filters.event || (filters.event === "none" ? !t.eventId : t.eventId === filters.event)) && (!filters.member || (filters.member === "none" ? !t.assignedMembershipId : t.assignedMembershipId === filters.member)) && (!filters.priority || t.priority === filters.priority) && (!filters.status || t.status === filters.status));
  const pageCount = Math.max(1, Math.ceil(filtered.length / 8));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * 8, currentPage * 8);
  const editing = data.tasks.find(t => t.id === action);
  function close() { setAction(""); setRemoving(null); if (initialAction) router.replace("/app/tasks", { scroll: false }); }
  function saved(message: string) { close(); setNotice(message); router.refresh(); }
  function clear() { setFilters({ event: "", member: "", priority: "", status: "" }); setPage(1); }
  const progress = data.tasks.length ? Math.round(completed / data.tasks.length * 100) : 0;
  return <main className="tasks-page">
    <div className="tasks-kicker">Planning • Wedding Tasks</div>
    <header className="tasks-heading"><div><h1>Wedding Tasks</h1><p>Every little detail, taken care of.</p></div><button className="task-primary" onClick={() => setAction("new")}>＋ Add Task</button></header>
    {notice && <div className="tasks-notice" role="status">{notice}<button aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}
    {action && action !== "new" && !editing && <p role="alert">This task is no longer available. <button onClick={close}>Dismiss</button></p>}
    <section className="tasks-overview" aria-label="Task overview"><div role="tablist" aria-label="Task views">{[["all", "All Tasks", data.tasks.length], ["mine", "My Tasks", mine], ["completed", "Completed", completed]].map(([value, label, count]) => <button key={value} role="tab" aria-selected={tab === value} onClick={() => { setTab(String(value)); setPage(1); }}>{label} <small>({count})</small></button>)}</div><div className="tasks-progress"><div><b>Preparation Progress</b><strong>{completed} / {data.tasks.length} ({progress}%)</strong></div><progress value={completed} max={data.tasks.length || 1} aria-label="Preparation progress" /></div></section>
    <section className="tasks-filters" aria-label="Filter tasks">
      <select aria-label="Filter by event" value={filters.event} onChange={e => { setFilters({ ...filters, event: e.target.value }); setPage(1); }}><option value="">All Events</option><option value="none">No event</option>{data.events.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
      <select aria-label="Filter by assignee" value={filters.member} onChange={e => { setFilters({ ...filters, member: e.target.value }); setPage(1); }}><option value="">All Assignees</option><option value="none">Unassigned</option>{data.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      <select aria-label="Filter by priority" value={filters.priority} onChange={e => { setFilters({ ...filters, priority: e.target.value }); setPage(1); }}><option value="">All Priorities</option>{priorities.map(p => <option key={p}>{p}</option>)}</select>
      <select aria-label="Filter by status" value={filters.status} onChange={e => { setFilters({ ...filters, status: e.target.value }); setPage(1); }}><option value="">All Statuses</option>{statuses.map(s => <option key={s} value={s}>{statusLabels[s]}</option>)}</select>
      <button onClick={clear}>↻ Clear Filters</button><span>Today: {taskDateLabel(today)} · IST</span>
    </section>
    {!visible.length ? <section className="tasks-empty"><span aria-hidden="true">☷</span><h2>{!data.tasks.length ? "A beautiful wedding starts with a little planning." : "No tasks match this view."}</h2><p>{!data.tasks.length ? "Bring the details together. Create a task and share the preparations with your wedding team." : "Try another view or clear your filters to see more tasks."}</p>{!data.tasks.length ? <button className="task-primary" onClick={() => setAction("new")}>＋ Add Your First Task</button> : <button className="task-primary" onClick={() => { clear(); setTab("all"); }}>Show All Tasks</button>}</section> : <section className="tasks-list" aria-label="Wedding task list"><div className="tasks-table-scroll"><table><thead><tr><th><span className="task-sr-only">Complete</span></th><th>Task Description</th><th>Related Event</th><th>Assignee</th><th>Due Date</th><th>Priority</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visible.map(task => {
      const member = data.members.find(m => m.id === task.assignedMembershipId);
      const event = data.events.find(e => e.id === task.eventId);
      const overdue = task.status !== "COMPLETED" && task.dueDate && task.dueDate < today;
      return <tr key={task.id} className={task.status === "COMPLETED" ? "task-completed" : overdue ? "task-overdue" : ""}><td><TaskCompletion task={task} /></td><td><strong className="task-title">{task.title}</strong>{task.description && <p>{task.description}</p>}</td><td>{event ? <span className="task-event">♧ {event.name}</span> : <em>{task.eventId ? "Event unavailable" : "No event"}</em>}</td><td>{member ? <div className="task-member"><span aria-hidden="true">{member.name.split(" ").map(n => n[0]).slice(0, 2).join("")}</span><div>{member.name}<small>{member.role === "ADMIN" ? "Admin" : "Manager"}{member.id === data.currentMembershipId ? " / You" : ""}</small></div></div> : <em>{task.assignedMembershipId ? "Member unavailable" : "Unassigned"}</em>}</td><td><span className={overdue ? "task-due-overdue" : ""}>{taskDateLabel(task.dueDate)}{overdue && <small>⚠ Overdue</small>}</span></td><td><span className={`task-priority ${task.priority.toLowerCase()}`}>{task.priority}</span></td><td><span className={`task-status ${task.status.toLowerCase()}`}>{statusLabels[task.status]}</span></td><td><div className="task-actions"><button onClick={() => setAction(task.id)} aria-label={`Edit ${task.title}`}>✎</button><button onClick={() => setRemoving(task)} aria-label={`Delete ${task.title}`}>⌫</button></div></td></tr>;
    })}</tbody></table></div><div className="tasks-pagination"><span>Showing {(currentPage - 1) * 8 + 1}–{Math.min(currentPage * 8, filtered.length)} of {filtered.length} wedding {filtered.length === 1 ? "task" : "tasks"}</span><div><button aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>‹</button><span>Page {currentPage} of {pageCount}</span><button aria-label="Next page" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>›</button></div></div></section>}
    {(action === "new" || editing) && <TaskModal key={action} data={data} task={editing} onClose={close} onSaved={saved} />}
    {removing && <TaskModal data={data} task={removing} deleting onClose={close} onSaved={saved} />}
  </main>;
}

function TaskModal({ data, task, deleting = false, onClose, onSaved }: { data: TaskWorkspace; task?: TaskView; deleting?: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = taskSchema.safeParse(form);
    if (!deleting && !parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true);
    try { await taskRequest(task ? `/api/tasks/${task.id}` : "/api/tasks", deleting ? "DELETE" : task ? "PATCH" : "POST", deleting ? undefined : parsed.data); onSaved(deleting ? "Task deleted." : task ? "Task updated." : "Task created."); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to save task"); }
    finally { setBusy(false); }
  }
  const staleEvent = task?.eventId && !data.events.some(e => e.id === task.eventId);
  const staleMember = task?.assignedMembershipId && !data.members.some(m => m.id === task.assignedMembershipId);
  return <dialog className="task-dialog" ref={dialog} aria-labelledby="task-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}><form onSubmit={submit}><header><div><span className="tasks-kicker">Wedding preparations</span><h2 id="task-dialog-title">{deleting ? "Delete Task?" : task ? "Edit Task" : "Add Task"}</h2></div><button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}>×</button></header>
    {deleting ? <><p>This will permanently delete this task for all family members.</p><div className="task-delete-preview"><h3>{task?.title}</h3><p>{data.events.find(e => e.id === task?.eventId)?.name || "No active event"} · {data.members.find(m => m.id === task?.assignedMembershipId)?.name || "No active assignee"}</p><span>{task?.priority} priority · {taskDateLabel(task?.dueDate || "")}</span></div><p className="task-help">The related ceremony and wedding member will stay unchanged.</p></> : <fieldset disabled={busy}>
      <label>Task title <span>*</span><input name="title" required maxLength={120} defaultValue={task?.title} placeholder="e.g. Confirm the Mehendi artist" autoFocus /></label>
      <label>Description<textarea name="description" maxLength={1000} rows={3} defaultValue={task?.description} placeholder="Add helpful details for your team" /></label>
      <div className="task-form-grid"><label>Related event<select name="eventId" defaultValue={task?.eventId || ""}><option value="">No event</option>{staleEvent && <option value={task!.eventId}>Event unavailable (keep existing)</option>}{data.events.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label><label>Assign to<select name="assignedMembershipId" defaultValue={task?.assignedMembershipId || ""}><option value="">Unassigned</option>{staleMember && <option value={task!.assignedMembershipId}>Member unavailable (keep existing)</option>}{data.members.map(m => <option key={m.id} value={m.id}>{m.name}{m.id === data.currentMembershipId ? " (You)" : ""}</option>)}</select></label><label>Due date<input type="date" name="dueDate" min="1900-01-01" max="9999-12-31" defaultValue={task?.dueDate} /></label><label>Priority<select name="priority" defaultValue={task?.priority || "MEDIUM"}>{priorities.map(p => <option key={p}>{p}</option>)}</select></label><label>Status<select name="status" defaultValue={task?.status || "TODO"}>{statuses.map(s => <option key={s} value={s}>{statusLabels[s]}</option>)}</select></label></div>
      {(staleEvent || staleMember) && <p className="task-help">An existing event or member is no longer available. You can keep the historical link, clear it, or choose a new one.</p>}
    </fieldset>}
    {error && <p className="task-error" role="alert">{error}</p>}
    <div className="task-modal-actions"><button type="button" disabled={busy} onClick={onClose}>{deleting ? "Keep Task" : "Cancel"}</button><button className="task-primary" disabled={busy} type="submit">{busy ? "Saving…" : deleting ? "Delete Task" : task ? "Save Changes" : "Create Task"}</button></div>
  </form></dialog>;
}
