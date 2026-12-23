"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  progressOf,
  type SavedPlanDetail,
  type SavedPlanSummary,
} from "@/lib/saved-study-plans";
import { notifyTasksChanged } from "@/lib/task-utils";

const JSON_HEADERS = { "Content-Type": "application/json" };

async function readError(response: Response, fallback: string) {
  const payload: unknown = await response.json().catch(() => null);
  const message = (payload as { error?: unknown } | null)?.error;
  return typeof message === "string" ? message : fallback;
}

/** The library: every saved plan, with optimistic delete. */
export function useSavedPlans() {
  const [plans, setPlans] = useState<SavedPlanSummary[]>([]);
  const [limit, setLimit] = useState(50);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/study-plans", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response, "We couldn't load your saved plans."));
      const payload = (await response.json()) as { plans: SavedPlanSummary[]; limit?: number };
      setPlans(payload.plans);
      if (payload.limit) setLimit(payload.limit);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't load your saved plans.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const retry = useCallback(() => {
    setIsLoading(true);
    void load();
  }, [load]);

  const remove = useCallback(
    async (id: string) => {
      const before = plans;
      setPlans((current) => current.filter((plan) => plan.id !== id));
      const response = await fetch(`/api/study-plans/${id}`, { method: "DELETE" }).catch(() => null);
      if (!response || (!response.ok && response.status !== 404)) {
        setPlans(before);
        throw new Error("We couldn't delete that plan. Please try again.");
      }
    },
    [plans],
  );

  return { plans, limit, isLoading, error, retry, remove };
}

export type SyncState = "idle" | "saving" | "error";

/** One saved plan: loads it, and keeps ticks, renames and "added to Tasks" in step with the server. */
export function useSavedPlan(planId: string) {
  const [plan, setPlan] = useState<SavedPlanDetail | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [error, setError] = useState("");
  const [sync, setSync] = useState<SyncState>("idle");

  const latest = useRef<SavedPlanDetail | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const failed = useRef(false);

  const commit = useCallback((next: SavedPlanDetail) => {
    latest.current = next;
    setPlan(next);
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch(`/api/study-plans/${planId}`, { cache: "no-store" });
      if (response.status === 404) {
        setStatus("missing");
        return;
      }
      if (!response.ok) throw new Error(await readError(response, "We couldn't open this plan."));
      const payload = (await response.json()) as { plan: SavedPlanDetail };
      commit(payload.plan);
      setStatus("ready");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't open this plan.");
      setStatus("error");
    }
  }, [planId, commit]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const retry = useCallback(() => {
    setStatus("loading");
    void load();
  }, [load]);

  /** Updates the screen at once, then saves in order so quick taps never overwrite each other. */
  const setCompleted = useCallback(
    (completed: string[]) => {
      const current = latest.current;
      if (!current) return;
      const { done, nextUp } = progressOf(current.plan, new Set(completed));
      commit({ ...current, completed, doneCount: done, nextUp });

      failed.current = false;
      pending.current += 1;
      setSync("saving");
      queue.current = queue.current.then(async () => {
        try {
          const response = await fetch(`/api/study-plans/${planId}`, {
            method: "PATCH",
            headers: JSON_HEADERS,
            body: JSON.stringify({ completed }),
            keepalive: true,
          });
          if (!response.ok) throw new Error("save failed");
        } catch {
          failed.current = true;
        }
        pending.current -= 1;
        if (pending.current === 0) setSync(failed.current ? "error" : "idle");
      });
    },
    [planId, commit],
  );

  const toggleTasks = useCallback(
    (keys: string[], value: boolean) => {
      const current = latest.current;
      if (!current) return;
      const next = new Set(current.completed);
      for (const key of keys) {
        if (value) next.add(key);
        else next.delete(key);
      }
      setCompleted([...next]);
    },
    [setCompleted],
  );

  const retrySync = useCallback(() => {
    if (latest.current) setCompleted(latest.current.completed);
  }, [setCompleted]);

  const rename = useCallback(
    async (title: string) => {
      const current = latest.current;
      const clean = title.trim().slice(0, 100);
      if (!current || !clean || clean === current.title) return;
      commit({ ...current, title: clean });
      const response = await fetch(`/api/study-plans/${planId}`, {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({ title: clean }),
      }).catch(() => null);
      if (!response?.ok) {
        if (latest.current) commit({ ...latest.current, title: current.title });
        throw new Error("We couldn't rename this plan.");
      }
    },
    [planId, commit],
  );

  const addToTasks = useCallback(async () => {
    const response = await fetch(`/api/study-plans/${planId}/tasks`, { method: "POST" }).catch(() => null);
    if (!response) throw new Error("We couldn't add the tasks. Check your connection and try again.");
    if (!response.ok) throw new Error(await readError(response, "We couldn't add the tasks."));
    const data = (await response.json()) as { count: number };
    if (latest.current) commit({ ...latest.current, addedToTasks: true });
    notifyTasksChanged();
    return data.count;
  }, [planId, commit]);

  const remove = useCallback(async () => {
    const response = await fetch(`/api/study-plans/${planId}`, { method: "DELETE" }).catch(() => null);
    if (!response || (!response.ok && response.status !== 404))
      throw new Error("We couldn't delete this plan. Please try again.");
  }, [planId]);

  return { plan, status, error, sync, retry, retrySync, toggleTasks, rename, addToTasks, remove };
}
