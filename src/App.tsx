import { useCallback, useEffect, useRef, useState } from "react";
import { useHealth } from "./hooks/useHealth";
import { useUpdate, useUpdateRequest } from "./hooks/useUpdate";
import { hidePanel, useEscape } from "./hooks/usePanelWindow";
import { useOpenSignal } from "./useOpenSignal";
import { dayTitle } from "./format";
import { Panel } from "./components/Panel";
import { Header } from "./components/Header";
import { Settings } from "./components/Settings";
import { NewsSheet, UpdateBar, UpdateSheet } from "./components/Update";
import { ConnectedView } from "./components/ConnectedView";
import { ReconnectState } from "./components/states/ReconnectState";
import { ErrorState } from "./components/states/ErrorState";

function Loading() {
  return (
    <div className="sw-body">
      <div className="sw-empty">
        <span className="sw-spin" />
      </div>
    </div>
  );
}

export default function App() {
  const {
    status,
    week,
    selected,
    selectedDay,
    setSelected,
    selectToday,
    syncing,
    error,
    connect,
    disconnect,
    refreshNow,
    applyGoal,
  } = useHealth();

  const [showSettings, setShowSettings] = useState(false);
  const openSettings = () => setShowSettings(true);
  const openSignal = useOpenSignal();

  const update = useUpdate();
  const { seen } = update;
  const [sheet, setSheet] = useState<"update" | "news" | null>(null);
  const openUpdate = useCallback(() => {
    setSheet("update");
    seen();
  }, [seen]);
  const openNews = useCallback(() => {
    setSheet("news");
    seen();
  }, [seen]);
  const closeSheet = () => setSheet(null);
  useUpdateRequest(openUpdate);

  // A new version shows itself once, as the panel opens: never while someone is
  // already reading it, and never while it's hidden.
  const offer = useRef(false);
  offer.current = update.status.offer;
  useEffect(() => {
    if (openSignal > 0 && offer.current) openUpdate();
  }, [openSignal, openUpdate]);

  const frame = {
    bar: <UpdateBar update={update} onOpen={openUpdate} onNews={openNews} />,
    sheet:
      sheet === "news" ? (
        <NewsSheet onClose={closeSheet} />
      ) : sheet === "update" && update.status.phase !== "none" ? (
        <UpdateSheet update={update} onClose={closeSheet} />
      ) : null,
  };

  // Every open starts on today, whichever day was being looked at last time.
  useEffect(() => selectToday(), [openSignal, selectToday]);

  useEscape(
    useCallback(() => {
      if (sheet) setSheet(null);
      else if (showSettings) setShowSettings(false);
      else hidePanel();
    }, [sheet, showSettings]),
  );

  if (!status) {
    return (
      <Panel {...frame}>
        <Header status={null} syncing />
        <Loading />
      </Panel>
    );
  }

  // Settings is reachable from any connected/reconnect state via the gear.
  if (showSettings) {
    return (
      <Panel {...frame}>
        <Settings
          status={status}
          onBack={() => setShowSettings(false)}
          onReconnect={connect}
          onDisconnect={disconnect}
          onActiveModeChange={refreshNow}
          onGoalChange={applyGoal}
          update={update}
          onUpdate={openUpdate}
          onNews={openNews}
        />
      </Panel>
    );
  }

  if (status.state === "reconnect") {
    return (
      <Panel {...frame}>
        <Header status={status} syncing={syncing} onSettings={openSettings} />
        <ReconnectState
          onConnect={connect}
          busy={syncing}
          detail={status.lastSyncedDetail}
          error={error}
        />
      </Panel>
    );
  }

  if (!week || !selectedDay) {
    // Connected, but the data request failed: show the real error and let the
    // user retry, rather than spinning forever with the cause hidden.
    if (error) {
      return (
        <Panel {...frame}>
          <Header
            status={status}
            syncing={syncing}
            onRefresh={refreshNow}
            onSettings={openSettings}
          />
          <ErrorState onRetry={refreshNow} onReconnect={connect} busy={syncing} error={error} />
        </Panel>
      );
    }
    return (
      <Panel {...frame}>
        <Header status={status} syncing={syncing} onRefresh={refreshNow} onSettings={openSettings} />
        <Loading />
      </Panel>
    );
  }

  return (
    <Panel key={openSignal} {...frame}>
      <Header
        title={dayTitle(selectedDay)}
        status={status}
        syncing={syncing}
        onRefresh={refreshNow}
        onSettings={openSettings}
      />
      <ConnectedView day={selectedDay} week={week} selected={selected} onSelect={setSelected} />
    </Panel>
  );
}
