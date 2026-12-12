import { vi } from "vitest";

type Reply = [status: number, body: unknown, headers?: Record<string, string>];
/** A fixed reply, or a function that answers by the request (its query string, for instance). */
type Route = Reply | ((url: URL) => Reply | Promise<Reply>);

/** Replaces fetch. Routes are keyed "METHOD /path"; anything else is a 404. */
export function fakeApi(routes: Record<string, Route>) {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const parsed = new URL(url);
    const route = routes[`${init.method} ${parsed.pathname}`];
    const [status, body, headers] = typeof route === "function" ? await route(parsed) : (route ?? [404, { error: "Not found" }]);
    return new Response(JSON.stringify(body), { status, headers });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The query strings of the requests made to one path, in order. */
export function queriesTo(fetchMock: ReturnType<typeof fakeApi>, path: string) {
  return fetchMock.mock.calls
    .map(([url]) => new URL(url))
    .filter((url) => url.pathname === path)
    .map((url) => Object.fromEntries(url.searchParams));
}
