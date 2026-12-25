import { useEffect, useRef, useState } from "react";
import type { DaySummary } from "../types";
import { nf, toGo } from "../format";
import { HourlyBars } from "./HourlyBars";
import { Ring } from "./Ring";

// Count up to `target` over ~700ms with an ease-out curve.
function useCountUp(target: number): number {
  // Start at 0 so the count animates up on mount (and on each re-open, since
  // the dashboard is re-keyed when the panel is opened).
  const [value, setValue] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    const from = fromRef.current;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(from + (target - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return value;
}

export function Hero({ day }: { day: DaySummary }) {
  const count = useCountUp(day.steps);
  return (
    <section className="sw-card sw-hero">
      <div className="sw-hero-top">
        <div>
          <div className="sw-steps">{nf(count)}</div>
          <div className="sw-steps-sub">of {nf(day.goal)} steps</div>
          <div className={`sw-togo${day.steps >= day.goal ? " done" : ""}`}>{toGo(day)}</div>
        </div>
        <Ring pct={day.steps / day.goal} size={104} stroke={11} />
      </div>
      {day.steps > 0 && <HourlyBars day={day} />}
    </section>
  );
}
