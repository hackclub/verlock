export type Role = "member" | "admin";

export type RequestStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled";

export interface SessionUser {
  slack_id: string;
  name: string;
  email?: string | null;
  role: Role;
  is_admin: boolean;
  [key: string]: unknown;
}

export interface MeResponse {
  status: "authenticated";
  user: SessionUser;
}

export interface Requester {
  slack_id: string;
  name?: string | null;
  email?: string | null;
}

export interface SlackDelivery {
  ok: boolean;
  error: string | null;
  skipped: boolean;
}

export interface AccessRequest {
  id: string;
  requester: Requester;
  program: string;
  sponsor: string;
  note?: string | null;
  status: RequestStatus;
  created_at: string;
  timeout_at: string;
  decided_at?: string | null;
  decided_by?: string | null;
  decided_by_source?: string | null;
  grant_days?: number | null;
  grant_expires_at?: string | null;
  granted?: boolean | null;
  reject_reason?: string | null;
  renewal?: boolean | null;
  expired: boolean;
  approve_url: string;
  slack?: { sponsor_dm: SlackDelivery; requester_dm: SlackDelivery };
}

export interface MinimalRequest {
  id: string;
  status: RequestStatus;
  expired: boolean;
}

export interface RequestViewer {
  can_decide: boolean;
  is_requester: boolean;
  is_sponsor: boolean;
  reason: string | null;
  reauth_url?: string;
}

export type RequestView = (AccessRequest | MinimalRequest) & {
  viewer: RequestViewer;
};

export interface AccessState {
  slack_id: string;
  name: string;
  email: string | null;
  role: Role | null;
  expires_at: string | null;
  expired: boolean;
  hq: boolean;
  request: AccessRequest | null;
  cooldown_until: string | null;
  can_request: boolean;
  reason: string | null;
}

export interface ProgramOptions {
  programs: string[];
  default_days: number;
  durations: number[];
}

export interface CreateRequestBody {
  program: string;
  sponsor: string;
  note?: string;
}

export type DecisionBody =
  | { decision: "approve"; days: number }
  | { decision: "reject"; reason?: string };

export interface Person {
  slack_id: string;
  role: Role;
  granted_at?: string;
  granted_by?: string;
  granted_via?: string;
  expires_at?: string;
  email?: string;
  program?: string;
  expired: boolean;
}

export interface NewPersonBody {
  slack_id: string;
  role: Role;
  days?: number;
}

export type PersonUpdate =
  | { role: Role }
  | { extend_days: number }
  | { expires_at: string | null };

export interface Sandbox {
  name: string;
  status: string;
  region: string;
  memory: string;
  vcpus: string;
  image: string;
  created: string;
  expires: string;
  owner?: string | null;
  repo_url?: string | null;
}

export interface HqMember {
  slack_id: string;
  added_by: string;
  added_at: string;
}

export interface HqState {
  members: HqMember[];
  seen: Record<string, string>;
}

export interface CachetProfile {
  type: "user";
  displayName?: string;
  realName?: string;
  pronouns?: string;
  imageUrl?: string;
}
