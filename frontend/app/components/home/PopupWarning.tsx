export function PopupWarning({ url }: { url: string }) {
  return (
    <div className="popup-warning">
      <strong>Popup Blocked!</strong> The session is ready, but your browser
      blocked the window.
      <br />
      <a className="popup-open" href={url} target="_blank" rel="noopener noreferrer">
        Open Session
      </a>
      <br />
      <br />
      <small>Please allow popups for this site to open sessions automatically.</small>
    </div>
  );
}
