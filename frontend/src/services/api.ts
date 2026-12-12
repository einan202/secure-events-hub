import { SecurityEvent, User } from "../types";

const TOKEN_KEY = "token";
const TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const hasToken = () => localStorage.getItem(TOKEN_KEY) !== null;
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

let onUnauthorized = () => {};
export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

/** The only place that calls fetch: base URL, token, timeout and errors. */
async function request<T>(path: string, method = "GET", body?: unknown): Promise<{ data: T; headers: Headers }> {
  const baseUrl = import.meta.env.VITE_API_URL;
  if (!baseUrl) throw new ApiError("VITE_API_URL is not set. See .env.example.", 0);

  const headers: Record<string, string> = {};
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    throw new ApiError(
      timedOut ? "The server did not answer in time. The change may still have been applied." : "Cannot reach the server.",
      0,
    );
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // A 401 on a signed-in request means the session ended.
    if (res.status === 401 && token) {
      clearToken();
      onUnauthorized();
    }
    throw new ApiError(data?.error ?? "Request failed.", res.status);
  }
  return { data: data as T, headers: res.headers };
}

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  return (await request<T>(path, method, body)).data;
}

type Session = { token: string; user: Pick<User, "id" | "email" | "role"> & { mustChangePassword?: boolean } };

async function startSession(path: string, body: unknown) {
  const data = await api<Session>(path, "POST", body);
  localStorage.setItem(TOKEN_KEY, data.token);
  return data.user;
}

export function login(email: string, password: string) {
  clearToken();
  return startSession("/api/auth/login", { email, password });
}

export const changePassword = (currentPassword: string, newPassword: string) =>
  startSession("/api/auth/change-password", { currentPassword, newPassword });

export async function logout() {
  try {
    await api("/api/auth/logout", "POST");
  } finally {
    clearToken();
  }
}

export const getMe = () => api<User>("/api/auth/me");
export type EventQuery = { severity?: string; search?: string; limit?: number; offset?: number };

/** The events that match, one page of them if a limit is given, and how many match in all. */
export async function getEvents(query: EventQuery = {}) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") params.set(name, String(value));
  }
  const qs = params.toString();
  const { data, headers } = await request<SecurityEvent[]>(`/api/events${qs ? `?${qs}` : ""}`);
  const total = headers.get("X-Total-Count");
  return { events: data, total: total === null ? data.length : Number(total) };
}
export const getEvent = (id: string) => api<SecurityEvent>(`/api/events/${encodeURIComponent(id)}`);
export const getUsers = () => api<User[]>("/api/users");
export const createUser = (user: { email: string; password: string; role: string }) =>
  api<User>("/api/users", "POST", user);
export const updateUser = (id: string, changes: { role?: string; status?: string }) =>
  api<User>(`/api/users/${encodeURIComponent(id)}`, "PATCH", changes);
export const resetPassword = (id: string) =>
  api<User>(`/api/users/${encodeURIComponent(id)}/reset-password`, "POST");
export const deleteUser = (id: string) => api(`/api/users/${encodeURIComponent(id)}`, "DELETE");
