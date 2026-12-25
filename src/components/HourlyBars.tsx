import { useState } from "react";
import type { DaySummary } from "../types";
import { hourLabel, nf } from "../format";

const HEIGHT = 54;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const TICKS = [0, 6, 12, 18];

// The shape of the day on a fixed midnight-to-midnight axis, so a bar's position
// always means the same time. Hours still to come stay as a flat baseline.
// Pointing at an hour swaps the axis for its count.
export function HourlyBars({ day }: { day: DaySummary }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const byHour = new Map(day.hourly.map((h) => [h.hour, h.steps]));
  const max = Math.max(1, ...byHour.values());
  const now = day.isToday ? Math.max(...byHour.keys()) : -1;
  const readout = hovered !== null ? byHour.get(hovered) : undefined;

  return (
    <div onMouseLeave={() => setHovered(null)}>
      <div className="sw-hours" role="img" aria-label={`Steps by hour, busiest hour ${nf(max)}`}>
        {HOURS.map((hour) => {
          const steps = byHour.get(hour) ?? 0;
          const cls = `sw-hour${steps === 0 ? " empty" : ""}${hour === now ? " now" : ""}`;
          return (
            <div key={hour} className={cls} onMouseEnter={() => setHovered(hour)}>
              <i style={{ height: Math.max(3, Math.round((steps / max) * HEIGHT)) }} />
            </div>
          );
        })}
      </div>
      <div className="sw-axis">
        {hovered !== null && readout !== undefined ? (
          <span className="readout">
            {hourLabel(hovered)} to {hourLabel((hovered + 1) % 24)}: {nf(readout)} steps
          </span>
        ) : (
          TICKS.map((hour) => (
            <span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>
              {hourLabel(hour)}
            </span>
          ))
        )}
      </div>
    </div>
  );
}
