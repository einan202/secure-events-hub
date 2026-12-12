import { describe, expect, it, vi } from "vitest";
import {
  changePassword, createUser, deleteUser, getEvent, getEvents, getMe, getUsers, login, logout, setUnauthorizedHandler, updateUser,
} from "../services/api";
import { fakeApi } from "./fakeApi";

describe("getEvents", () => {
  it("sends only the parameters that are set", async () => {
    const fetchMock = fakeApi({ "GET /api/events": [200, []] });
    await getEvents({ severity: "HIGH", search: "", limit: 10, offset: 0 });
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test/api/events?severity=HIGH&limit=10&offset=0");
  });

  it("encodes what was searched for", async () => {
    const fetchMock = fakeApi({ "GET /api/events": [200, []] });
    await getEvents({ search: "a&b=c #1" });
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("search")).toBe("a&b=c #1");
  });

  it("returns the events and the total the server reports", async () => {
    fakeApi({ "GET /api/events": [200, [{ id: "evt-1" }], { "X-Total-Count": "42" }] });
    expect(await getEvents({ limit: 1 })).toEqual({ events: [{ id: "evt-1" }], total: 42 });
  });

  it("falls back to the length of the list when the server reports no total", async () => {
    fakeApi({ "GET /api/events": [200, [{ id: "evt-1" }, { id: "evt-2" }]] });
    expect((await getEvents()).total).toBe(2);
  });
});

describe("api wrapper", () => {
  it("uses the base URL from the environment and sends the token", async () => {
    localStorage.setItem("token", "abc");
    const fetchMock = fakeApi({ "GET /api/events": [200, []] });
    await getEvents();
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test/api/events");
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ Authorization: "Bearer abc" });
  });

  it("fails clearly, without any request, when VITE_API_URL is missing", async () => {
    vi.stubEnv("VITE_API_URL", "");
    const fetchMock = fakeApi({});
    await expect(getEvents()).rejects.toThrow("VITE_API_URL is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const newUser = { email: "a@b.io", password: "Right#123", role: "viewer" };
  it.each([
    ["POST", "/api/auth/login", () => login("a@b.io", "pw"), { email: "a@b.io", password: "pw" }],
    ["POST", "/api/auth/logout", () => logout(), undefined],
    ["POST", "/api/auth/change-password", () => changePassword("a", "b"), { currentPassword: "a", newPassword: "b" }],
    ["GET", "/api/auth/me", () => getMe(), undefined],
    ["GET", "/api/events", () => getEvents(), undefined],
    ["GET", "/api/events/evt-1", () => getEvent("evt-1"), undefined],
    ["GET", "/api/users", () => getUsers(), undefined],
    ["POST", "/api/users", () => createUser(newUser), newUser],
    ["PATCH", "/api/users/usr-1", () => updateUser("usr-1", { status: "disabled" }), { status: "disabled" }],
    ["DELETE", "/api/users/usr-1", () => deleteUser("usr-1"), undefined],
  ])("calls %s %s as the contract says", async (method, path, call, body) => {
    const fetchMock = fakeApi({ [`${method} ${path}`]: [200, {}] });
    await call();
    const [url, init] = fetchMock.mock.calls[0];
    expect([init.method, url]).toEqual([method, `http://api.test${path}`]);
    expect(init.body && JSON.parse(init.body as string)).toEqual(body);
  });

  it("does not store a token when login fails", async () => {
    fakeApi({ "POST /api/auth/login": [401, { error: "Invalid email or password" }] });
    await expect(login("a@b.io", "x")).rejects.toThrow("Invalid email or password");
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("ends the session when a signed-in request gets 401", async () => {
    localStorage.setItem("token", "expired");
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);
    fakeApi({ "GET /api/events": [401, { error: "Authentication required" }] });
    await expect(getEvents()).rejects.toThrow();
    expect(signedOut).toHaveBeenCalledOnce();
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("forgets the token on logout even if the server is unreachable", async () => {
    localStorage.setItem("token", "abc");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(logout()).rejects.toThrow("Cannot reach the server.");
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("warns that a timed-out change may still have happened", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("slow", "TimeoutError")));
    await expect(getEvents()).rejects.toThrow("may still have been applied");
  });

  it("handles an error response that is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>502</html>", { status: 502 })));
    await expect(getEvents()).rejects.toThrow("Request failed.");
  });
});
