"use client";

import { useCallback, useRef, useState } from "react";
import type { ApiCall } from "./Inspector";

/** Calls our own API routes and keeps a log of each call for the inspector panel. */
export function useApiLog() {
  const [calls, setCalls] = useState<ApiCall[]>([]);
  const callId = useRef(0);

  const callApi = useCallback(async (label: string, route: string, body: unknown) => {
    const id = ++callId.current;
    try {
      const res = await fetch(route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      setCalls((prev) => [{ id, label, route, ok: Boolean(json.ok), debug: json.debug, error: json.error }, ...prev]);
      return json as { ok: boolean; data: unknown; error?: string };
    } catch {
      setCalls((prev) => [{ id, label, route, ok: false, error: "Could not reach the app server." }, ...prev]);
      return { ok: false, data: null, error: "Could not reach the app server." };
    }
  }, []);

  /** Empty the log. Calls made afterwards are listed as usual. */
  const clearCalls = useCallback(() => setCalls([]), []);

  return { calls, callApi, clearCalls };
}
