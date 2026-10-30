"use client";

import { useEffect, useState } from "react";
import { MAPS_KEY, loadMapsLibs, type MapsLibs } from "./google-maps";

type LoadState = { status: "idle" } | { status: "loading" } | { status: "ready"; libs: MapsLibs } | { status: "error" };

/**
 * Loads Google Maps once the pane is visible; never loads without a key. A failed load is retried
 * when the pane is shown again (phone tab) or by `retry`. Google reports a rejected key by calling
 * the global `gm_authFailure`; the handler lives only while this hook is mounted.
 */
export function useMapsLibs(visible: boolean): { lib: LoadState; authFailed: boolean; retry: () => void } {
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [authFailed, setAuthFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const wanted = visible && MAPS_KEY !== "";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    const w = window as unknown as { gm_authFailure?: () => void };
    w.gm_authFailure = () => alive && setAuthFailed(true);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starting a load
    setState((s) => (s.status === "ready" ? s : { status: "loading" }));
    loadMapsLibs(MAPS_KEY).then(
      (libs) => alive && setState({ status: "ready", libs }),
      () => alive && setState({ status: "error" }),
    );
    return () => {
      alive = false;
      delete w.gm_authFailure;
    };
  }, [wanted, attempt]);
  const retry = () => setAttempt((n) => n + 1);
  return { lib: state, authFailed, retry };
}
