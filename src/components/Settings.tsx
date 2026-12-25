import { useState, type ReactNode } from "react";

import { openExternal } from "../openExternal";
import { getThemeMode, setThemeMode, type ThemeMode } from "../theme";
import { getActiveMode, setActiveMode, type ActiveMode } from "../activeMode";
import { clampGoal, getGoal, setGoal, GOAL_STEP, MIN_GOAL, MAX_GOAL } from "../goal";
import { useAppVersion } from "../hooks/useAppVersion";
import type { UpdateApi } from "../hooks/useUpdate";
import { useLaunchOnStartup } from "../hooks/useLaunchOnStartup";
import { nf } from "../format";
import type { SyncStatus } from "../types";
import { CloseButton } from "./Header";
import { checkedText, updateText } from "./Update";
import { BackIcon, ExternalIcon, MinusIcon, PlusIcon } from "./icons";
import { dragRegion } from "../platform";

const THEMES: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const ACTIVE_OPTS: { value: ActiveMode; label: string }[] = [
  { value: "full", label: "All activity" },
  { value: "intense", label: "Moderate and up" },
];
const ACTIVE_HELP: Record<ActiveMode, string> = {
  full: "Counts light, moderate and vigorous minutes.",
  intense: "Leaves out light activity.",
};

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h2 className="set-label">{label}</h2>
      <div className="sw-card">{children}</div>
    </section>
  );
}

/** One setting: name and explanation on the left, its control on the right. */
function Row({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <div>{title}</div>
        {sub && <div className="set-sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onPick,
  full = false,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onPick: (value: T) => void;
  /** Take a line of its own under the row's text. */
  full?: boolean;
}) {
  return (
    <div className={`seg${full ? " full" : ""}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onPick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Settings({
  status,
  onBack,
  onReconnect,
  onDisconnect,
  onActiveModeChange,
  onGoalChange,
  update,
  onUpdate,
  onNews,
}: {
  status: SyncStatus;
  onBack: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
  /** Called after the active-minutes preference changes, to re-fetch the week. */
  onActiveModeChange: () => void;
  /** Called after the step goal changes, with the new goal, to apply it to the
   * loaded week (no re-fetch needed — the goal is a client-side threshold). */
  onGoalChange: (goal: number) => void;
  update: UpdateApi;
  /** Show the new version. */
  onUpdate: () => void;
  /** Show what the running version brought. */
  onNews: () => void;
}) {
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode());
  const [activeMode, setActiveModeState] = useState<ActiveMode>(getActiveMode());
  const [goal, setGoalState] = useState<number>(getGoal());
  const version = useAppVersion();
  const launch = useLaunchOnStartup();

  const pickTheme = (m: ThemeMode) => {
    setThemeMode(m);
    setTheme(m);
  };
  const pickActive = (m: ActiveMode) => {
    if (m === activeMode) return;
    setActiveMode(m);
    setActiveModeState(m);
    onActiveModeChange();
  };
  const bumpGoal = (delta: number) => {
    const next = clampGoal(goal + delta);
    if (next === goal) return;
    setGoal(next);
    setGoalState(next);
    onGoalChange(next);
  };

  const { connected } = status;
  const hasUpdate = update.status.phase !== "none";

  return (
    <>
      <header className="sw-head set-head" {...dragRegion}>
        <button
          type="button"
          className="sw-icon-btn"
          onClick={onBack}
          aria-label="Back"
          title="Back"
        >
          <BackIcon />
        </button>
        <h1 className="sw-title sw-head-main" {...dragRegion}>
          Settings
        </h1>
        <CloseButton />
      </header>

      <div className="sw-body">
        <Group label="General">
          <Row title="Launch at login" sub="Start in the tray when you sign in">
            <button
              type="button"
              role="switch"
              aria-checked={launch.enabled}
              aria-label="Launch at login"
              className="tog"
              onClick={() => launch.toggle(!launch.enabled)}
            >
              <span />
            </button>
            {launch.error && (
              <div className="set-err" role="alert">
                Couldn't change this: {launch.error}
              </div>
            )}
          </Row>
          <Row title="Appearance">
            <Segmented label="Appearance" options={THEMES} value={theme} onPick={pickTheme} />
          </Row>
        </Group>

        <Group label="Activity">
          <Row title="Daily step goal">
            <div className="stepper" role="group" aria-label="Daily step goal">
              <button
                type="button"
                onClick={() => bumpGoal(-GOAL_STEP)}
                disabled={goal <= MIN_GOAL}
                aria-label={`Decrease goal by ${GOAL_STEP} steps`}
              >
                <MinusIcon />
              </button>
              {/* aria-live so screen readers announce the new value when the
                  buttons change it. */}
              <div aria-live="polite" aria-atomic="true">
                {nf(goal)}
                <span className="sr-only"> steps</span>
              </div>
              <button
                type="button"
                onClick={() => bumpGoal(GOAL_STEP)}
                disabled={goal >= MAX_GOAL}
                aria-label={`Increase goal by ${GOAL_STEP} steps`}
              >
                <PlusIcon />
              </button>
            </div>
          </Row>
          <Row title="Active minutes" sub={ACTIVE_HELP[activeMode]}>
            <Segmented
              full
              label="Active minutes"
              options={ACTIVE_OPTS}
              value={activeMode}
              onPick={pickActive}
            />
          </Row>
        </Group>

        <Group label="Google Health">
          <Row
            title={
              <>
                <span className={`sw-dot${connected ? "" : " warn"}`} />
                {connected ? "Connected" : "Not connected"}
              </>
            }
            sub={
              connected
                ? `Synced ${status.lastSyncedLabel ?? "just now"}`
                : "Connect to see your steps"
            }
          >
            <div className="set-actions">
              {connected ? (
                <>
                  <button className="btn" type="button" onClick={onReconnect}>
                    Switch account
                  </button>
                  <button className="btn danger" type="button" onClick={onDisconnect}>
                    Disconnect
                  </button>
                </>
              ) : (
                <button className="btn primary" type="button" onClick={onReconnect}>
                  Connect Google Health
                </button>
              )}
            </div>
          </Row>
        </Group>

        <Group label="About">
          <Row
            title={`Stepwise ${version ?? ""}`}
            sub={
              <span role="status">
                {hasUpdate
                  ? updateText(update.status)
                  : update.checking
                    ? "Checking…"
                    : (checkedText(update.checked) ?? "Looks for updates by itself")}
              </span>
            }
          >
            <div className="set-actions">
              <button className="btn" type="button" onClick={onNews}>
                What's new
              </button>
              {hasUpdate ? (
                <button className="btn primary" type="button" onClick={onUpdate}>
                  Show update
                </button>
              ) : (
                <button
                  className="btn"
                  type="button"
                  onClick={() => void update.check().then((found) => found && onUpdate())}
                  disabled={update.checking}
                >
                  Check for updates
                </button>
              )}
            </div>
          </Row>
          <Row title="Made by">
            <button
              className="link"
              type="button"
              onClick={() => void openExternal("https://dennisrongo.com")}
            >
              Dennis Rongo <ExternalIcon />
            </button>
          </Row>
          <Row title="Your data" sub="Read from Google Health and shown only on this device" />
        </Group>
      </div>
    </>
  );
}
