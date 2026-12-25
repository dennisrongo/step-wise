import type { DaySummary } from "./types";

export const nf = (n: number): string => Math.round(n).toLocaleString("en-US");

/** Minutes as "52m", "2h" or "1h 5m". */
export const fmtSleep = (min: number): string => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h > 0 && `${h}h`, (m > 0 || h === 0) && `${m}m`].filter(Boolean).join(" ");
};

/** Hour of day (0..23) as "12 AM", "2 PM". */
export const hourLabel = (hour: number): string =>
  `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? "AM" : "PM"}`;

/** "Today", or "Friday, Dec 18" for a past day. */
export function dayTitle(day: DaySummary): string {
  if (day.isToday) return "Today";
  // Split by hand: `new Date("YYYY-MM-DD")` is UTC and can land a day early.
  const [y, m, d] = day.date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

export function toGo(day: DaySummary): string {
  const left = day.goal - day.steps;
  if (left <= 0) return "Goal reached";
  return `${nf(left)} ${day.isToday ? "to go" : "short of goal"}`;
}

export interface Trend {
  dir: "up" | "down" | "flat";
  good: boolean;
  label: string;
}

/** Change vs. the day before; null when there's nothing to compare. */
export function trend(
  delta: number | null,
  goodUp: boolean,
  fmt: (x: number) => string,
  eps: number,
): Trend | null {
  if (delta === null) return null;
  if (Math.abs(delta) < eps) return { dir: "flat", good: true, label: "" };
  const up = delta > 0;
  return { dir: up ? "up" : "down", good: up === goodUp, label: fmt(Math.abs(delta)) };
}
