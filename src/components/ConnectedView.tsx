import type { DaySummary, WeekSummary } from "../types";
import { Hero } from "./Hero";
import { MetricCards } from "./MetricCards";
import { WeekStrip } from "./WeekStrip";

export function ConnectedView({
  day,
  week,
  selected,
  onSelect,
}: {
  day: DaySummary;
  week: WeekSummary;
  selected: number;
  onSelect: (i: number) => void;
}) {
  return (
    <div className="sw-body">
      <Hero day={day} />
      {day.isToday && day.steps === 0 ? (
        <p className="sw-card sw-inline-note">
          No steps yet today. They show up here once your phone syncs with Google Health.
        </p>
      ) : (
        <MetricCards day={day} />
      )}
      <WeekStrip week={week} selected={selected} onSelect={onSelect} />
    </div>
  );
}
