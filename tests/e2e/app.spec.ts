import { test, expect } from "@playwright/test";
const state = {
  signal: {
    timestamp: "2026-01-01T00:00:00Z",
    score: null,
    confidence: 0,
    components: [],
    provisional: true,
  },
  surprise: null,
  mix: [],
  weather: [],
  history: [],
  rates: [],
  sources: [
    {
      sourceId: "miso",
      status: "STALE",
      sourceTimestamp: "2026-01-01T00:00:00Z",
      lastSuccess: null,
      ingestedAt: null,
      cadence: 300,
      latency: 100,
      error: null,
      accepted: 1,
      rejected: 0,
    },
  ],
  events: [
    {
      id: "fixture-only",
      title: "MISO Grid Stress Event",
      status: "ACTIVE",
      startTime: "2026-01-01T00:00:00Z",
      confidence: 0.7,
      severity: "MODERATE",
      evidence: [{ kind: "HYPOTHESIS", text: "Test fixture only" }],
      timeline: [
        { timestamp: "2026-01-01T00:00:00Z", text: "ACTIVE: Grid Stress 70" },
      ],
    },
  ],
};
test.beforeEach(async ({ page }) => {
  await page.route("**/api/state", (route) => route.fulfill({ json: state }));
});
test("overview and region load with stale source visible", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("STALE", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "MISO Region" }).click();
  await expect(
    page.getByRole("heading", { name: "Midcontinent ISO" }),
  ).toBeVisible();
  await page.getByText("Explain this score").click();
  await expect(
    page.getByText("Available weights are renormalized.", { exact: false }),
  ).toBeVisible();
});
test("event inspection and source transparency", async ({ page }) => {
  await page.goto("/events");
  await page.getByText("MISO Grid Stress Event").click();
  await expect(
    page.getByText("Test fixture only", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText("ACTIVE: Grid Stress 70", { exact: false }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Data Sources" }).click();
  await expect(
    page.getByRole("columnheader", { name: "Latency" }),
  ).toBeVisible();
});
test("map route exposes geographic limits", async ({ page }) => {
  await page.goto("/map");
  await expect(
    page.getByLabel("Interactive Illinois and Midwest map"),
  ).toBeVisible();
  await expect(
    page.getByText("Current footprint unverified", { exact: false }),
  ).toBeVisible();
});
