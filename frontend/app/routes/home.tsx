import { useSearchParams } from "react-router";
import type { Route } from "./+types/home";
import { HomeFooter } from "../components/home/HomeFooter";
import { LoginCard } from "../components/home/LoginCard";
import { SessionPanel } from "../components/home/SessionPanel";
import type { MeResponse, SessionUser } from "../lib/types";
import "../styles/home.css";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Airlock" }];
}

async function fetchUser(): Promise<SessionUser | null> {
  try {
    const response = await fetch("/api/v1/me", { credentials: "same-origin" });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<MeResponse>;
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function clientLoader() {
  return { user: await fetchUser() };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { user } = loaderData;
  const [params] = useSearchParams();

  return (
    <div className="home">
      {user ? <SessionPanel initialRepo={params.get("r") || null} /> : <LoginCard />}
      <HomeFooter user={user} />
    </div>
  );
}
