import { LinkSlash } from "../icons";

export function ReconnectState({
  onConnect,
  busy,
  detail,
  error,
}: {
  onConnect: () => void;
  busy: boolean;
  detail: string | null;
  error: string | null;
}) {
  return (
    <div className="sw-body">
      <div className="sw-empty">
        <div className="sw-empty-ico">
          <LinkSlash />
        </div>
        <div className="sw-empty-title">
          {detail ? "Reconnect Google Health" : "Connect Google Health"}
        </div>
        <div className="sw-empty-body">
          {detail
            ? "Stepwise is signed out of your account. Sign in again to keep your steps up to date."
            : "Sign in with the Google account your phone syncs to, and today's steps show up here."}
        </div>
        <button type="button" className="btn primary wide" onClick={onConnect} disabled={busy}>
          {busy ? "Waiting for your browser…" : detail ? "Reconnect" : "Connect"}
        </button>
        {detail && <div className="sw-subnote">Last synced {detail}</div>}
        {error && <div className="sw-err">{error}</div>}
      </div>
    </div>
  );
}
