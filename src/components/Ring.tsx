import { useEffect, useState } from "react";

/** Progress ring with the percentage inside. `pct` is a fraction of the goal and
 * may pass 1: the ring stays full while the number keeps going. Fills from empty
 * on mount. */
export function Ring({ pct, size, stroke }: { pct: number; size: number; stroke: number }) {
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const target = circumference * (1 - Math.min(Math.max(pct, 0), 1));
  // Start empty, then move to the target on the next frame so the CSS
  // transition on .sw-ring-prog animates it in.
  const [offset, setOffset] = useState(circumference);
  useEffect(() => {
    const id = requestAnimationFrame(() => setOffset(target));
    return () => cancelAnimationFrame(id);
  }, [target]);

  const circle = { cx: size / 2, cy: size / 2, r, fill: "none", strokeWidth: stroke };
  return (
    <div className="sw-ring">
      <svg width={size} height={size} aria-hidden="true">
        <circle className="sw-ring-track" {...circle} />
        {pct > 0 && (
          <circle
            className="sw-ring-prog"
            {...circle}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ strokeDasharray: circumference, strokeDashoffset: offset }}
          />
        )}
      </svg>
      <div className="sw-ring-pct">
        {/* Rounded down, so 100% always means the goal was reached. */}
        {Math.floor(pct * 100)}
        <small>%</small>
      </div>
    </div>
  );
}
