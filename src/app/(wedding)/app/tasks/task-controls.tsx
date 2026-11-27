"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { TaskView } from "@/server/tasks/schema";
export async function taskRequest(path: string, method: string, body?: unknown) {
  const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error?.message || "Unable to save task. Please try again.");
  return result.data;
}
export function TaskCompletion({ task }: { task: TaskView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return <span className="task-completion"><input type="checkbox" aria-label={`Mark ${task.title} ${task.status === "COMPLETED" ? "pending" : "completed"}`} checked={task.status === "COMPLETED"} disabled={busy || pending} onChange={async () => {
    setBusy(true); setError("");
    try { await taskRequest(`/api/tasks/${task.id}`, "PATCH", { status: task.status === "COMPLETED" ? "TODO" : "COMPLETED" }); startTransition(() => router.refresh()); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to update task"); }
    finally { setBusy(false); }
  }} />{error && <small role="alert">{error}</small>}</span>;
}
