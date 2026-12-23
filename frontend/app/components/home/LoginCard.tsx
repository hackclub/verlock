export function LoginCard() {
  return (
    <div className="home-card">
      <h1>Verlock</h1>
      <p>Please log in with Hack Club to continue.</p>
      <button type="button" onClick={() => location.assign("/login")}>
        Login with Hack Club
      </button>
    </div>
  );
}
