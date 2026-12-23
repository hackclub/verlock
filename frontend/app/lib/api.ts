import type {
  AccessRequest,
  AccessState,
  CreateRequestBody,
  DecisionBody,
  HqState,
  MeResponse,
  NewPersonBody,
  Person,
  PersonUpdate,
  ProgramOptions,
  RequestStatus,
  RequestView,
  Sandbox,
} from "./types";

export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;

  constructor(message: string, status: number, body: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.body = body;
  }

  get reauthUrl(): string | undefined {
    const url = this.body.reauth_url;
    return typeof url === "string" && url.startsWith("/") ? url : undefined;
  }
}

export function loginUrl(path = location.pathname + location.search) {
  return "/login?next=" + encodeURIComponent(path);
}

async function request<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const init: RequestInit = {
    method,
    cache: "no-store",
    credentials: "same-origin",
  };
  if (method !== "GET" && method !== "DELETE") {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(data ?? {});
  }
  const response = await fetch(path, init);
  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (response.ok) return body as T;
  const error = new ApiError(errorMessage(response.status, body), response.status, body);
  if (response.status === 401 && !error.reauthUrl) {
    location.assign(loginUrl());
  }
  throw error;
}

function errorMessage(status: number, body: Record<string, unknown>) {
  if (typeof body.detail === "string") return body.detail;
  if (status === 422) return "Check the form and try again.";
  return "The request failed. Please retry.";
}

const post = <T>(path: string, data?: unknown) => request<T>(path, "POST", data);
const patch = <T>(path: string, data: unknown) => request<T>(path, "PATCH", data);
const del = <T>(path: string) => request<T>(path, "DELETE");

const seg = encodeURIComponent;

export const getMe = () => request<MeResponse>("/api/v1/me");
export const stopSession = (name: string) =>
  post<{ status: "stopped" }>(`/api/v1/sessions/${seg(name)}/stop`);

export const getAccessState = () => request<AccessState>("/api/v1/access/me");
export const getPrograms = () => request<ProgramOptions>("/api/v1/access/programs");
export const createAccessRequest = (body: CreateRequestBody) =>
  post<AccessRequest>("/api/v1/access/requests", body);
export const getAccessRequest = (id: string) =>
  request<RequestView>(`/api/v1/access/requests/${seg(id)}`);
export const cancelAccessRequest = (id: string) =>
  post<AccessRequest>(`/api/v1/access/requests/${seg(id)}/cancel`);
export const resendAccessRequest = (id: string) =>
  post<AccessRequest>(`/api/v1/access/requests/${seg(id)}/resend`);
export const decideAccessRequest = (id: string, body: DecisionBody) =>
  post<AccessRequest>(`/api/v1/access/requests/${seg(id)}/decision`, body);

export const listSandboxes = () => request<Sandbox[]>("/api/v1/admin/sandboxes");

export const listPeople = () => request<Person[]>("/api/v1/admin/users");
export const addPerson = (body: NewPersonBody) =>
  post<{ status: "added"; user: Person }>("/api/v1/admin/users", body);
export const updatePerson = (slackId: string, body: PersonUpdate) =>
  patch<{ status: "updated"; role: string; expires_at?: string }>(
    `/api/v1/admin/users/${seg(slackId)}`,
    body,
  );
export const removePerson = (slackId: string) =>
  del<{ status: "deleted" }>(`/api/v1/admin/users/${seg(slackId)}`);

export const listRequests = (status?: RequestStatus | "") =>
  request<{ requests: AccessRequest[] }>(
    "/api/v1/admin/requests" + (status ? "?status=" + seg(status) : ""),
  );
export const adminDecideRequest = (id: string, body: DecisionBody) =>
  post<AccessRequest>(`/api/v1/admin/requests/${seg(id)}/decision`, body);
export const reassignRequest = (id: string, sponsor: string) =>
  patch<AccessRequest>(`/api/v1/admin/requests/${seg(id)}`, { sponsor });
export const listSponsors = () =>
  request<{ sponsors: { slack_id: string; source: string }[] }>("/api/v1/admin/sponsors");

export const getHq = () => request<HqState>("/api/v1/admin/hq");
export const addHqMember = (slackId: string) =>
  post<HqState>("/api/v1/admin/hq", { slack_id: slackId });
export const removeHqMember = (slackId: string) =>
  del<HqState>(`/api/v1/admin/hq/${seg(slackId)}`);
