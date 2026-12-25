import type { DaySummary } from "../types";
import { fmtSleep, trend } from "../format";
import { ActiveIcon, ChevronDown, ChevronUp, DistanceIcon, HeartIcon, MoonIcon } from "./icons";

interface MetricDef {
  key: string;
  label: string;
  icon: JSX.Element;
  /** Value split into numbers and units, so units can be set smaller. */
  parts: (d: DaySummary) => [string, string][] | null;
  delta: (d: DaySummary) => number | null;
  deltaFormat: (x: number) => string;
  goodUp: boolean;
  eps: number;
}

export const METRICS: MetricDef[] = [
  {
    key: "hr",
    label: "Resting HR",
    icon: <HeartIcon />,
    parts: (d) => (d.restingHr === null ? null : [[`${d.restingHr}`, "bpm"]]),
    delta: (d) => d.restingHrDelta,
    deltaFormat: (x) => `${x} bpm`,
    goodUp: false,
    eps: 0.5,
  },
  {
    key: "sleep",
    label: "Sleep",
    icon: <MoonIcon />,
    parts: (d) =>
      d.sleepMinutes === null
        ? null
        : [
            [`${Math.floor(d.sleepMinutes / 60)}`, "h"],
            [`${d.sleepMinutes % 60}`, "m"],
          ],
    delta: (d) => d.sleepMinutesDelta,
    deltaFormat: fmtSleep,
    goodUp: true,
    eps: 0.5,
  },
  {
    key: "dist",
    label: "Distance",
    icon: <DistanceIcon />,
    parts: (d) => (d.distanceMi === null ? null : [[d.distanceMi.toFixed(1), "mi"]]),
    delta: (d) => d.distanceMiDelta,
    deltaFormat: (x) => `${x.toFixed(1)} mi`,
    goodUp: true,
    eps: 0.05,
  },
  {
    key: "active",
    label: "Active",
    icon: <ActiveIcon />,
    parts: (d) => (d.activeMinutes === null ? null : [[`${d.activeMinutes}`, "min"]]),
    delta: (d) => d.activeMinutesDelta,
    deltaFormat: fmtSleep,
    goodUp: true,
    eps: 0.5,
  },
];

function Trend({ m, day }: { m: MetricDef; day: DaySummary }) {
  const t = trend(m.delta(day), m.goodUp, m.deltaFormat, m.eps);
  if (!t) return <div className="sw-trend">Nothing to compare yet</div>;
  if (t.dir === "flat") return <div className="sw-trend">Same as the day before</div>;
  return (
    <div className="sw-trend">
      <b className={t.good ? "good" : "bad"}>
        {t.dir === "up" ? <ChevronUp /> : <ChevronDown />}
        <span className="sr-only">{t.dir}</span>
        {t.label}
      </b>
      <span>{day.isToday ? "vs. yesterday" : "vs. day before"}</span>
    </div>
  );
}

export function MetricCards({ day }: { day: DaySummary }) {
  return (
    <div className="sw-metrics">
      {METRICS.map((m) => {
        const parts = m.parts(day);
        return (
          <section className="sw-card sw-metric" key={m.key}>
            <div className="sw-metric-label">
              <span className={`hue-${m.key}`}>{m.icon}</span>
              {m.label}
            </div>
            <div className="sw-metric-val">
              {parts === null
                ? "—"
                : parts.map(([value, unit]) => (
                    <span key={unit}>
                      {value}
                      <small>{unit}</small>
                    </span>
                  ))}
            </div>
            {parts === null ? (
              <div className="sw-trend">No reading</div>
            ) : (
              <Trend m={m} day={day} />
            )}
          </section>
        );
      })}
    </div>
  );
}
