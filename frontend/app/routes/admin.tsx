import { useState } from "react";
import { useRevalidator } from "react-router";
import type { Route } from "./+types/admin";
import { HqSection } from "../components/admin/HqSection";
import { PeopleSection } from "../components/admin/PeopleSection";
import { RequestsSection } from "../components/admin/RequestsSection";
import { SandboxesSection } from "../components/admin/SandboxesSection";
import { ApiError, getMe, loginUrl } from "../lib/api";
import "../styles/admin.css";

const FORBIDDEN = "Admin access is required to manage Verlock.";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Verlock Admin" }];
}

export async function clientLoader() {
  try {
    const { user } = await getMe();
    if (!user.is_admin) return { user: null, denial: FORBIDDEN, canLogin: false };
    return { user, denial: null, canLogin: false };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return {
        user: null,
        denial: "Log in with an admin account to manage Verlock.",
        canLogin: true,
      };
    }
    if (error instanceof ApiError && error.status === 403) {
      return { user: null, denial: FORBIDDEN, canLogin: false };
    }
    const denial = error instanceof Error ? error.message : FORBIDDEN;
    return { user: null, denial, canLogin: false };
  }
}

export default function Admin({ loaderData }: Route.ComponentProps) {
  const { user, denial, canLogin } = loaderData;
  const revalidator = useRevalidator();
  const [peopleReload, setPeopleReload] = useState(0);

  return (
    <main className="page wide admin">
      <header className="admin-header">
        <div>
          <h1>Admin dashboard</h1>
          <p className="muted">Review workspaces and manage access.</p>
        </div>
        <a href="/">Back to Airlock</a>
      </header>
      {!user ? (
        <>
          <p role="status">{denial}</p>
          {canLogin && <a href={loginUrl()}>Log in with Hack Club</a>}
        </>
      ) : (
        <>
          <RequestsSection onGranted={() => setPeopleReload((n) => n + 1)} />
          <SandboxesSection />
          <HqSection />
          <PeopleSection
            currentSlackId={user.slack_id}
            reloadKey={peopleReload}
            onAccessChanged={() => void revalidator.revalidate()}
          />
        </>
      )}
    </main>
  );
}
