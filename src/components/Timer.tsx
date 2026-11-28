"use client";

import { useEffect, useState } from "react";
import { elapsedSeconds, formatTimer } from "@/lib/rules";

/**
 * A running timer computed from a persisted timestamp. `serverNow` is the server's clock when the page was rendered, so the
 * timer is right even if the browser's clock is off, and it is identical after a reload (nothing is kept in the browser).
 */
export function Timer({ since, serverNow, targetSeconds, className = "" }: { since: string; serverNow: number; targetSeconds?: number; className?: string }) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const offset = Date.now() - serverNow;
    const id = setInterval(() => setNow(Date.now() - offset), 1000);
    return () => clearInterval(id);
  }, [serverNow]);
  const seconds = elapsedSeconds(new Date(since), new Date(now));
  const late = targetSeconds != null && seconds > targetSeconds;
  return <span className={`font-mono tabular-nums ${late ? "font-bold text-danger" : ""} ${className}`} data-testid="timer" data-seconds={seconds}>{formatTimer(seconds)}</span>;
}
