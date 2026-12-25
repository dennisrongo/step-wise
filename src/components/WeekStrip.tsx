import type { CSSProperties } from "react";
import type { WeekSummary } from "../types";
import { nf } from "../format";

// Last 7 days against the goal: the dashed line is the goal, and days that
// reached it are solid. Selecting a day swaps the hero + metrics.
export function WeekStrip({
  week,
  selected,
  onSelect,
}: {
  week: WeekSummary;
  selected: number;
  onSelect: (i: number) => void;
}) {
  const goal = week.days[week.days.length - 1]?.goal ?? 0;
  const max = Math.max(1, goal, ...week.days.map((d) => d.steps));
  const met = week.days.filter((d) => d.steps >= d.goal).length;
  return (
    <section className="sw-card sw-week-card">
      <div className="sw-week-head">
        Last 7 days
        <span>
          Goal reached on {met} of {week.days.length}
        </span>
      </div>
      <div className="sw-week">
        <div className="sw-goal-line" style={{ "--goal": goal / max } as CSSProperties} />
        {week.days.map((d, i) => (
          <button
            key={d.date}
            type="button"
            className={`sw-day${i === selected ? " sel" : ""}${d.steps >= d.goal ? " met" : ""}`}
            onClick={() => onSelect(i)}
            aria-pressed={i === selected}
            aria-label={`${d.isToday ? "Today" : d.label}, ${nf(d.steps)} steps`}
            title={`${nf(d.steps)} steps`}
          >
            <div className="sw-day-track">
              <div
                className="sw-day-bar"
                style={{ height: `${(d.steps / max) * 100}%` }}
              />
            </div>
            <div className="sw-day-lbl">{d.label}</div>
          </button>
        ))}
      </div>
    </section>
  );
}
