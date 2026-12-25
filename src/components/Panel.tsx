import { useEffect, useRef, type ReactNode } from "react";

/** The panel's frame: a view, a bar below it and a sheet that covers both. */
export function Panel({
  children,
  bar,
  sheet,
}: {
  children: ReactNode;
  bar?: ReactNode;
  sheet?: ReactNode;
}) {
  // Out of reach of the keyboard and of screen readers while a sheet is open.
  // React 18 has no `inert` prop.
  const view = useRef<HTMLDivElement>(null);
  const covered = Boolean(sheet);
  useEffect(() => {
    view.current?.toggleAttribute("inert", covered);
  }, [covered]);

  return (
    <div className="sw-panel">
      <div className="sw-view" ref={view}>
        {children}
        {bar}
      </div>
      {sheet}
    </div>
  );
}
