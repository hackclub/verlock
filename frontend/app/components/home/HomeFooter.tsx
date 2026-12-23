import type { SessionUser } from "../../lib/types";

export function HomeFooter({ user }: { user: SessionUser | null }) {
  return (
    <footer className="home-footer">
      <span>Airlock Private Beta</span>
      <span className="dot" />
      <span>Made with love by Carlos</span>
      {user && (
        <span className="footer-login">
          <span className="dot" />
          <span>
            Logged in as <strong>{user.name || user.email}</strong> ({user.slack_id})
            {user.is_admin && (
              <>
                {" "}
                <a className="admin-link" href="/admin">
                  (Admin dashboard)
                </a>
              </>
            )}
          </span>
        </span>
      )}
    </footer>
  );
}
