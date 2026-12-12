import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { AuthProvider } from "../context/AuthProvider";
import { fakeApi, queriesTo } from "./fakeApi";

const user = (role: string) => ({ id: "usr-1", email: `${role}@penguwave.io`, role, status: "active" });
const hostile = '<img src="x" onerror="window.hacked=1">';
const event = {
  id: "evt-1", timestamp: "2025-02-18T14:32:01Z", severity: "HIGH", title: "Alert", description: hostile,
  assetHostname: "web-01", assetIp: "10.0.0.1", sourceIp: "203.0.113.9", tags: [],
};

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function signedInAs(role: string) {
  localStorage.setItem("token", "t");
  return fakeApi({
    "GET /api/auth/me": [200, user(role)],
    "GET /api/events": [200, [event]],
    "GET /api/events/evt-1": [200, event],
    "PATCH /api/users/usr-1": [200, user("admin")],
    "GET /api/users": [200, [user("admin")]],
  });
}

describe("access", () => {
  it.each(["/", "/events", "/users", "/nope"])("shows only the login form at %s when signed out", (path) => {
    const fetchMock = fakeApi({});
    open(path);
    expect(screen.getByRole("button", { name: "Sign In" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats a rejected stored token as signed out", async () => {
    localStorage.setItem("token", "stale");
    fakeApi({ "GET /api/auth/me": [401, { error: "Authentication required" }] });
    open("/events");
    expect(await screen.findByRole("button", { name: "Sign In" })).toBeTruthy();
  });

  it.each(["analyst", "viewer"])("redirects a %s away from /users", async (role) => {
    const fetchMock = signedInAs(role);
    open("/users");
    expect(await screen.findByText("Security Events")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Users" })).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/api/users"))).toBe(false);
  });

  it("gives an admin the users page, with no password column", async () => {
    signedInAs("admin");
    open("/users");
    expect(await screen.findByRole("cell", { name: "admin@penguwave.io" })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Password" })).toBeNull();
  });

  it.each([
    ["role", () => fireEvent.change(screen.getByRole("combobox", { name: /Role of/ }), { target: { value: "viewer" } }), { role: "viewer" }],
    ["status", () => fireEvent.click(screen.getByRole("button", { name: "Disable" })), { status: "disabled" }],
  ])("changes a user's %s with PATCH", async (_, act, body) => {
    const fetchMock = signedInAs("admin");
    open("/users");
    await screen.findByRole("cell", { name: "admin@penguwave.io" });
    act();
    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => init.method === "PATCH");
      expect(patch?.[0]).toBe("http://api.test/api/users/usr-1");
      expect(JSON.parse(patch?.[1].body as string)).toEqual(body);
    });
  });

  it("shows the server's message when login fails", async () => {
    fakeApi({ "POST /api/auth/login": [401, { error: "Invalid email or password" }] });
    open("/events");
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), { target: { value: "a@b.io" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Invalid email or password");
  });
});

describe("temporary password", () => {
  const temporary = { ...user("viewer"), mustChangePassword: true };
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("shows only the new password form, then the app after the change", async () => {
    localStorage.setItem("token", "t");
    fakeApi({
      "GET /api/auth/me": [200, temporary],
      "POST /api/auth/change-password": [200, { token: "t2", user: user("viewer") }],
      "GET /api/events": [200, [event]],
    });
    open("/events");
    expect(await screen.findByRole("button", { name: "Set password" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    fill("Current password", "Temp#12345");
    fill("New password", "Chosen#456");
    fill("Repeat new password", "Chosen#456");
    fireEvent.click(screen.getByRole("button", { name: "Set password" }));
    expect(await screen.findByText("Security Events")).toBeTruthy();
    expect(localStorage.getItem("token")).toBe("t2");
  });

  it.each([
    ["a weak password", "abc", "Your new password does not meet all the requirements yet."],
    ["the temporary one again", "Temp#12345", "Choose a password that differs from the current one."],
  ])("explains %s without sending it", async (_, next, message) => {
    localStorage.setItem("token", "t");
    const fetchMock = fakeApi({ "GET /api/auth/me": [200, temporary] });
    open("/events");
    await screen.findByRole("button", { name: "Set password" });
    fill("Current password", "Temp#12345");
    fill("New password", next);
    fill("Repeat new password", next);
    fireEvent.click(screen.getByRole("button", { name: "Set password" }));
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ticks off each requirement as it is typed", async () => {
    localStorage.setItem("token", "t");
    fakeApi({ "GET /api/auth/me": [200, temporary] });
    open("/events");
    await screen.findByRole("button", { name: "Set password" });
    expect(screen.getAllByText("(missing)")).toHaveLength(5);
    fill("New password", "abc");
    expect(screen.getAllByText("(missing)")).toHaveLength(4);
    fill("New password", "Chosen#456");
    expect(screen.getAllByText("(done)")).toHaveLength(5);
  });

  it("does not send anything when the two new passwords differ", async () => {
    localStorage.setItem("token", "t");
    const fetchMock = fakeApi({ "GET /api/auth/me": [200, temporary] });
    open("/events");
    await screen.findByRole("button", { name: "Set password" });
    fill("Current password", "Temp#12345");
    fill("New password", "Chosen#456");
    fill("Repeat new password", "Chosen#457");
    fireEvent.click(screen.getByRole("button", { name: "Set password" }));
    expect(screen.getByRole("alert").textContent).toBe("The new passwords do not match.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("deleting a user needs a confirmation", () => {
  const second = { id: "usr-9", email: "second@penguwave.io", role: "viewer", status: "active" };

  function openUsers() {
    localStorage.setItem("token", "t");
    const fetchMock = fakeApi({
      "GET /api/auth/me": [200, user("admin")],
      "GET /api/users": [200, [user("admin"), second]],
      "DELETE /api/users/usr-9": [200, { message: "User deleted" }],
    });
    open("/users");
    return fetchMock;
  }
  const deletes = (fetchMock: ReturnType<typeof openUsers>) =>
    fetchMock.mock.calls.filter(([, init]) => init.method === "DELETE");

  it("sends nothing on the first click, only asks", async () => {
    const fetchMock = openUsers();
    fireEvent.click(await screen.findByRole("button", { name: "Delete second@penguwave.io" }));
    expect(screen.getByText("Delete this user?")).toBeTruthy();
    expect(deletes(fetchMock)).toHaveLength(0);
  });

  it("deletes only after Yes, delete, and reloads the list", async () => {
    const fetchMock = openUsers();
    fireEvent.click(await screen.findByRole("button", { name: "Delete second@penguwave.io" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(deletes(fetchMock)).toHaveLength(1));
    expect(deletes(fetchMock)[0][0]).toBe("http://api.test/api/users/usr-9");
    await waitFor(() => expect(screen.queryByText("Delete this user?")).toBeNull());
  });

  it("deletes nothing when cancelled, and can be asked again", async () => {
    const fetchMock = openUsers();
    fireEvent.click(await screen.findByRole("button", { name: "Delete second@penguwave.io" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Delete this user?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete second@penguwave.io" }));
    expect(screen.getByText("Delete this user?")).toBeTruthy();
    expect(deletes(fetchMock)).toHaveLength(0);
  });

  it("asks about one user at a time", async () => {
    openUsers();
    fireEvent.click(await screen.findByRole("button", { name: "Delete second@penguwave.io" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete admin@penguwave.io" }));
    expect(screen.getAllByText("Delete this user?")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "Confirm deleting admin@penguwave.io" })).toBeTruthy();
  });
});

describe("an admin resets another user's password", () => {
  const second = { id: "usr-9", email: "second@penguwave.io", role: "viewer", status: "active" };
  const reset = "POST /api/users/usr-9/reset-password";

  function openUsers(reply: [number, unknown] = [200, second]) {
    localStorage.setItem("token", "t");
    const fetchMock = fakeApi({
      "GET /api/auth/me": [200, user("admin")],
      "GET /api/users": [200, [user("admin"), second]],
      [reset]: reply,
    });
    open("/users");
    return fetchMock;
  }
  const posts = (fetchMock: ReturnType<typeof openUsers>) =>
    fetchMock.mock.calls.filter(([, init]) => init.method === "POST");
  const ask = async () =>
    fireEvent.click(await screen.findByRole("button", { name: "Reset password of second@penguwave.io" }));

  it("offers it for other users only", async () => {
    openUsers();
    await screen.findByRole("button", { name: "Reset password of second@penguwave.io" });
    expect(screen.queryByRole("button", { name: "Reset password of admin@penguwave.io" })).toBeNull();
  });

  it("asks first, and never asks the admin for a password", async () => {
    const fetchMock = openUsers();
    await ask();
    expect(screen.getByRole("group", { name: "Confirm resetting second@penguwave.io" })).toBeTruthy();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(posts(fetchMock)).toHaveLength(0);
  });

  it("resets after Yes, reset, sends no password and says so", async () => {
    const fetchMock = openUsers();
    await ask();
    fireEvent.click(screen.getByRole("button", { name: "Yes, reset" }));
    expect((await screen.findByRole("status")).textContent).toContain("second@penguwave.io will be asked");
    expect(posts(fetchMock)[0][0]).toBe("http://api.test/api/users/usr-9/reset-password");
    expect(posts(fetchMock)[0][1].body).toBeUndefined();
  });

  it("sends nothing when cancelled", async () => {
    const fetchMock = openUsers();
    await ask();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Require a new password?")).toBeNull();
    expect(posts(fetchMock)).toHaveLength(0);
  });

  it("shows the server's message when refused", async () => {
    openUsers([404, { error: "User not found" }]);
    await ask();
    fireEvent.click(screen.getByRole("button", { name: "Yes, reset" }));
    expect((await screen.findByRole("alert")).textContent).toBe("User not found");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("events table controls", () => {
  const calm = { ...event, id: "evt-2", severity: "MEDIUM", title: "Calm", description: "ok" };

  function openEvents() {
    localStorage.setItem("token", "t");
    const fetchMock = fakeApi({
      "GET /api/auth/me": [200, user("analyst")],
      // Answers like the server: only the events of the requested severity.
      "GET /api/events": (url) => {
        const severity = url.searchParams.get("severity");
        const matching = [event, calm].filter((e) => !severity || e.severity === severity);
        return [200, matching, { "X-Total-Count": String(matching.length) }];
      },
      "GET /api/events/evt-1": [200, event],
    });
    open("/events");
    return fetchMock;
  }

  it("filters by severity with the buttons, which the server applies", async () => {
    const fetchMock = openEvents();
    await screen.findByRole("cell", { name: "Calm" });
    fireEvent.click(screen.getByRole("button", { name: "High" }));
    await waitFor(() => expect(screen.queryByRole("cell", { name: "Calm" })).toBeNull());
    expect(screen.getByRole("button", { name: "High" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("cell", { name: "Alert" })).toBeTruthy();
    expect(queriesTo(fetchMock, "/api/events").at(-1)).toEqual({ severity: "HIGH", limit: "10", offset: "0" });
    fireEvent.click(screen.getByRole("button", { name: "Medium" }));
    await waitFor(() => expect(screen.queryByRole("cell", { name: "Alert" })).toBeNull());
    expect(screen.getByRole("cell", { name: "Calm" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3)); // header and two events
    expect(queriesTo(fetchMock, "/api/events").at(-1)).toEqual({ limit: "10", offset: "0" });
  });

  it("opens an event from its title button, which keyboards and screen readers can reach", async () => {
    openEvents();
    const title = await screen.findByRole("button", { name: "Alert" });
    fireEvent.click(title);
    expect(await screen.findByRole("heading", { name: "Alert" })).toBeTruthy();
    expect(title.getAttribute("aria-expanded")).toBe("true");
  });

  it("closes the details with Escape and returns focus to the title button", async () => {
    openEvents();
    const title = await screen.findByRole("button", { name: "Alert" });
    fireEvent.click(title);
    await screen.findByRole("button", { name: "Close" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Close" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it("returns focus to the title button after the Close button too", async () => {
    openEvents();
    const title = await screen.findByRole("button", { name: "Alert" });
    fireEvent.click(title);
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it("ignores other keys", async () => {
    openEvents();
    fireEvent.click(await screen.findByRole("button", { name: "Alert" }));
    await screen.findByRole("button", { name: "Close" });
    fireEvent.keyDown(document, { key: "a" });
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });
});

describe("error messages go away once the user edits a field", () => {
  it("on the sign-in form", async () => {
    fakeApi({ "POST /api/auth/login": [401, { error: "Invalid email or password" }] });
    open("/events");
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), { target: { value: "a@b.io" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "Right#123" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("on the new-password screen", async () => {
    localStorage.setItem("token", "t");
    fakeApi({ "GET /api/auth/me": [200, { ...user("viewer"), mustChangePassword: true }] });
    open("/events");
    await screen.findByRole("button", { name: "Set password" });
    for (const [label, value] of [["Current password", "Temp#12345"], ["New password", "abc"], ["Repeat new password", "abc"]]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Set password" }));
    expect(screen.getByRole("alert").textContent).toContain("does not meet all the requirements");
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "Chosen#456" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("rate limit and server errors", () => {
  const blocked = "Too many login attempts. Try again later.";

  it("shows the block message on the login form", async () => {
    fakeApi({ "POST /api/auth/login": [429, { error: blocked }] });
    open("/events");
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), { target: { value: "a@b.io" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect((await screen.findByRole("alert")).textContent).toBe(blocked);
    expect(localStorage.getItem("token")).toBeNull();
  });

  it.each([
    [400, "Current password is incorrect"],
    [429, "Too many attempts. Try again later."],
  ])("stays on the password form after a %s answer", async (status, message) => {
    localStorage.setItem("token", "t");
    fakeApi({
      "GET /api/auth/me": [200, { ...user("viewer"), mustChangePassword: true }],
      "POST /api/auth/change-password": [status, { error: message }],
    });
    open("/events");
    await screen.findByRole("button", { name: "Set password" });
    for (const [label, value] of [["Current password", "Wrong#123"], ["New password", "Chosen#456"], ["Repeat new password", "Chosen#456"]]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Set password" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(localStorage.getItem("token")).toBe("t");
  });
});

describe("what each role sees of an event", () => {
  async function openEvent(role: string) {
    signedInAs(role);
    open("/events");
    fireEvent.click(await screen.findByRole("cell", { name: "Alert" }));
    await screen.findByRole("button", { name: "Close" });
  }

  it.each(["admin", "analyst"])("gives a %s IPs, raw data and export", async (role) => {
    await openEvent(role);
    expect(screen.getByRole("columnheader", { name: "Source IP" })).toBeTruthy();
    expect(screen.getByText("Raw Event Data")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Export Events/ })).toBeTruthy();
    expect(document.body.textContent).toContain("203.0.113.9");
  });

  it("gives a viewer none of them", async () => {
    // Even if a response carried IPs, the screen must not show them.
    await openEvent("viewer");
    expect(screen.queryByRole("columnheader", { name: "Source IP" })).toBeNull();
    expect(screen.queryByText("Raw Event Data")).toBeNull();
    expect(screen.queryByRole("button", { name: /Export Events/ })).toBeNull();
    expect(document.body.textContent).not.toContain("203.0.113.9");
    expect(document.body.textContent).not.toContain("10.0.0.1");
  });
});

describe("markup in data is shown as text", () => {
  it("in an event description", async () => {
    signedInAs("analyst");
    open("/events");
    fireEvent.click(await screen.findByRole("cell", { name: "Alert" }));
    expect(await screen.findByText(hostile)).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("in the search box", async () => {
    signedInAs("analyst");
    open("/events");
    await screen.findByRole("cell", { name: "Alert" });
    fireEvent.change(screen.getByPlaceholderText("Search events..."), { target: { value: hostile } });
    expect(await screen.findByText(hostile, { selector: "strong" })).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("paging", () => {
  const many = Array.from({ length: 25 }, (_, i) => ({
    ...event, id: `evt-${i + 1}`, title: `Event ${i + 1}`, severity: i % 2 ? "HIGH" : "MEDIUM",
  }));
  const countOf = (severity: string) => many.filter((e) => e.severity === severity).length;

  /** A server that pages: the same slicing and total header as the real one. */
  const pagedReply = (items: typeof many) => (url: URL): [number, unknown, Record<string, string>] => {
    const severity = url.searchParams.get("severity");
    const matching = items.filter((e) => !severity || e.severity === severity);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? matching.length);
    return [200, matching.slice(offset, offset + limit), { "X-Total-Count": String(matching.length) }];
  };

  function openPaged(items = many) {
    localStorage.setItem("token", "t");
    const fetchMock = fakeApi({ "GET /api/auth/me": [200, user("analyst")], "GET /api/events": pagedReply(items) });
    open("/events");
    return fetchMock;
  }
  const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

  it("shows the first page and how many events there are in all", async () => {
    openPaged();
    expect(await screen.findByText("Showing 1–10 of 25")).toBeTruthy();
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(11); // header and ten events
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("moves forward and back, and stops at the last page", async () => {
    const fetchMock = openPaged();
    await screen.findByText("Showing 1–10 of 25");
    next();
    expect(await screen.findByText("Showing 11–20 of 25")).toBeTruthy();
    expect(queriesTo(fetchMock, "/api/events").at(-1)).toEqual({ limit: "10", offset: "10" });
    next();
    expect(await screen.findByText("Showing 21–25 of 25")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(6);
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("Showing 11–20 of 25")).toBeTruthy();
  });

  it("starts again from the first page when the severity changes", async () => {
    const fetchMock = openPaged();
    await screen.findByText("Showing 1–10 of 25");
    next();
    await screen.findByText("Showing 11–20 of 25");
    fireEvent.click(screen.getByRole("button", { name: "Medium" }));
    expect(await screen.findByText(`Showing 1–10 of ${countOf("MEDIUM")}`)).toBeTruthy();
    expect(queriesTo(fetchMock, "/api/events").at(-1)).toEqual({ severity: "MEDIUM", limit: "10", offset: "0" });
  });

  it("sends the search after a pause, not for every key, and starts from the first page", async () => {
    const fetchMock = openPaged();
    await screen.findByText("Showing 1–10 of 25");
    next();
    await screen.findByText("Showing 11–20 of 25");
    const box = screen.getByPlaceholderText("Search events...");
    fireEvent.change(box, { target: { value: "E" } });
    fireEvent.change(box, { target: { value: "Event 2" } });
    await screen.findByText("Showing results for:", { exact: false });
    const searches = queriesTo(fetchMock, "/api/events").map((q) => q.search).filter(Boolean);
    expect(searches).toEqual(["Event 2"]);
    expect(queriesTo(fetchMock, "/api/events").at(-1)).toMatchObject({ search: "Event 2", offset: "0" });
  });

  it("shows no paging controls when everything fits on one page", async () => {
    openPaged(many.slice(0, 5));
    await screen.findByRole("cell", { name: "Event 1" });
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
  });

  it("exports everything that matches the filters, not only the page on screen", async () => {
    const createObjectURL = vi.fn(() => "blob:export");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const fetchMock = openPaged();
    await screen.findByText("Showing 1–10 of 25");
    fireEvent.click(screen.getByRole("button", { name: "Medium" }));
    await screen.findByText(`Showing 1–10 of ${countOf("MEDIUM")}`);

    fireEvent.click(screen.getByRole("button", { name: /Export Events/ }));

    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
    expect(queriesTo(fetchMock, "/api/events").at(-1)).toEqual({ severity: "MEDIUM" }); // no limit, no offset
    const exported = JSON.parse(await (createObjectURL.mock.calls[0] as unknown as [Blob])[0].text());
    expect(exported).toHaveLength(countOf("MEDIUM"));
  });

  it("keeps describing the rows on screen until the next page has arrived", async () => {
    localStorage.setItem("token", "t");
    let releaseSecondPage = () => {};
    const held = new Promise<void>((resolve) => (releaseSecondPage = resolve));
    const reply = pagedReply(many);
    fakeApi({
      "GET /api/auth/me": [200, user("analyst")],
      "GET /api/events": async (url) => {
        if (url.searchParams.get("offset") === "10") await held;
        return reply(url);
      },
    });
    open("/events");
    await screen.findByText("Showing 1–10 of 25");

    next(); // the answer is held back
    await waitFor(() => expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByText("Showing 1–10 of 25")).toBeTruthy();
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Event 1" })).toBeTruthy();

    releaseSecondPage();
    expect(await screen.findByText("Showing 11–20 of 25")).toBeTruthy();
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Event 11" })).toBeTruthy();
  });

  it("ignores a slow answer to an older request", async () => {
    localStorage.setItem("token", "t");
    let releaseHigh = () => {};
    const heldHigh = new Promise<void>((resolve) => (releaseHigh = resolve));
    const reply = pagedReply(many);
    fakeApi({
      "GET /api/auth/me": [200, user("analyst")],
      "GET /api/events": async (url) => {
        if (url.searchParams.get("severity") === "HIGH") await heldHigh;
        return reply(url);
      },
    });
    open("/events");
    await screen.findByText("Showing 1–10 of 25");
    fireEvent.click(screen.getByRole("button", { name: "High" })); // answer held back
    fireEvent.click(screen.getByRole("button", { name: "Medium" }));
    await screen.findByText(`Showing 1–10 of ${countOf("MEDIUM")}`);

    releaseHigh();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getByText(`Showing 1–10 of ${countOf("MEDIUM")}`)).toBeTruthy();
    expect(screen.queryByText(`Showing 1–10 of ${countOf("HIGH")}`)).toBeNull();
  });
});
