"use client";

import { useEffect, useState } from "react";
import { backend, backendConfigured } from "./backend";
import { DEFAULT_FEE_SCHEDULE, parseFeeSchedule, type FeeSchedule } from "./fees";

let cached: Promise<FeeSchedule> | undefined;

/** The published fee schedule; falls back to the illustrative default when no backend is configured or it is unreachable. */
function loadSchedule(): Promise<FeeSchedule> {
  cached ??= (async () => {
    if (!backendConfigured()) return DEFAULT_FEE_SCHEDULE;
    const result = await backend().rpc("current_fee_schedule");
    if (result.error) throw result.error;
    return parseFeeSchedule(result.data);
  })().catch(() => {
    cached = undefined;
    return DEFAULT_FEE_SCHEDULE;
  });
  return cached;
}

export function useFeeSchedule(): FeeSchedule {
  const [schedule, setSchedule] = useState<FeeSchedule>(DEFAULT_FEE_SCHEDULE);
  useEffect(() => {
    let live = true;
    void loadSchedule().then((value) => { if (live) setSchedule(value); });
    return () => { live = false; };
  }, []);
  return schedule;
}
