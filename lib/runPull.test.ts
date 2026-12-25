import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mirror = vi.hoisted(() => vi.fn());
vi.mock("./sheets", () => ({ mirrorBoardToSheet: mirror }));
vi.mock("./pipeline", () => ({
  buildBoard: async () => ({ rows: [], dates: [], generatedAt: "x" }),
}));
vi.mock("./store", () => ({
  getStore: () => ({ saveBoard: async () => {}, latestBoard: async () => null }),
}));

import { GET as cron } from "@/app/api/cron/pull/route";
import { GET as pageData } from "@/app/api/data/route";
import { POST as refresh } from "@/app/api/refresh/route";

const pull = (query = "") => cron(new Request(`http://x/api/cron/pull${query}`));
const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  mirror.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-12-25T19:00:20Z"); // 2 PM EST
});
afterEach(() => vi.useRealTimers());

describe("the Google Sheet is written only by the scheduled 2 PM pull", () => {
  it("writes once a day, in winter and summer", async () => {
    for (const day of ["2026-12-25", "2026-07-14"]) {
      mirror.mockReset();
      for (const hour of ["18", "19"]) {
        at(`${day}T${hour}:00:20Z`);
        expect((await pull()).status).toBe(200);
      }
      expect(mirror).toHaveBeenCalledTimes(1);
    }
  });

  it("is not touched by opening the site, Refresh now, or a forced pull", async () => {
    for (const res of [await pageData(), await refresh(), await pull("?force=1")]) {
      expect(res.status).toBe(200);
    }
    expect(mirror).not.toHaveBeenCalled();
  });
});
