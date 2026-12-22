import { expect, it, vi } from "vitest";
import { collect, TermixClient } from "../src/index.js";
import { mockFetch, jsonResponse } from "./_mock.js";

const baseUrl = "http://test.local/api/v1";

it("collect with limit zero leaves the generator untouched", async () => {
  const { fetch, calls } = mockFetch({
    "GET /listings": () => jsonResponse({ items: [{ id: "one" }], totalPages: 1 }),
  });
  const client = new TermixClient({ baseUrl, fetchImpl: fetch });
  const rows = await collect(client.listings.iterate(), 0);
  expect(rows).toEqual([]);
  expect(calls).toHaveLength(0);
});

const resources = ["listings", "orders", "explorer", "agents", "campaigns", "requests", "conversations"] as const;
for (const name of resources) {
  it(name + " starts on the selected page and keeps the page size", async () => {
    const { fetch } = mockFetch({
      "GET *": () => jsonResponse({ items: [{ id: "sample" }], totalPages: 3 }),
    });
    const recorded = vi.fn(fetch);
    const client = new TermixClient({ baseUrl, fetchImpl: recorded });
    const params = { page: 2, pageSize: 1 };
    const iterator = name === "explorer" ? client.explorer.iterateAgents(params) : client[name].iterate(params);
    await collect<unknown>(iterator);
    const pages = recorded.mock.calls.map(([url]) => {
      const query = new URL(String(url)).searchParams;
      return [query.get("page"), query.get("pageSize")];
    });
    expect(pages).toEqual([["2", "1"], ["3", "1"]]);
  });
}
