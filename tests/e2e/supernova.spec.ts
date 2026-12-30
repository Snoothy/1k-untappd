import { test, expect, type Page } from "@playwright/test";
import live from "../../src/data/live-config.json" with { type: "json" };

const site = "/1k-untappd/";
const liveUrl = live.progressUrl;

test.beforeEach(async ({ page }) => {
  await page.route(liveUrl, route => route.fulfill({status: 503, json: {error: "test fallback"}}));
});
const data = {
  username: "Snoothy",
  displayName: "Snoothy",
  current: 987,
  target: 1000,
  source: "scraped",
  updatedAt: "2026-10-05T17:00:00Z",
};

async function loaded(page: Page) {
  await page.goto(site);
  await expect(page.locator("[data-supernova]")).toHaveAttribute(
    "data-mounted",
    "true",
  );
  await expect(page.locator(".sn-controls")).toHaveCount(0);
}

test("renders real data on the server even with JavaScript disabled", async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    baseURL: "http://127.0.0.1:4321",
  });
  const page = await context.newPage();
  const response = await page.request.get(`${site}progress.json`);
  const snapshot = await response.json();
  await page.goto(site);
  await expect(page.locator(".sn-count")).toHaveText(
    snapshot.current.toLocaleString("en-US"),
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(".sn-controls")).toHaveCount(0);
  await context.close();
});

test("plays the finale, restores the latest real count, and supports full screen", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await loaded(page);
  const original = await page.locator(".sn-count").innerText();
  await page.keyboard.press("f");
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement?.id))
    .toBe("supernova");
  await page.keyboard.press("f");
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
  await page.keyboard.press("s");
  await expect(page.locator(".sn-count")).toHaveText(original);
  await page.keyboard.press("Space");
  await expect(page.locator(".sn-demo")).toHaveText("FINALE PREVIEW");
  await expect(page.locator(".sn-count")).toHaveText("997");
  await expect(page.locator(".sn-count")).toHaveText("1,000", {
    timeout: 25_000,
  });
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "1000",
  );
  await page.screenshot({
    path: "test-results/supernova-finale.png",
    fullPage: true,
  });
  await page.keyboard.press("Space");
  await expect(page.locator(".sn-count")).toHaveText(original);
  await page.screenshot({
    path: "test-results/supernova-desktop.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("refreshes immediately and every 30 seconds, restoring the latest real count after previews", async ({ page }) => {
  let response = { ...data, updatedAt: "2026-10-05T18:30:00Z" };
  let requests = 0;
  await page.unroute(liveUrl);
  await page.route(liveUrl, route => { requests++; return route.fulfill({ json: response }); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({time: new Date("2026-10-05T18:30:00Z")});
  await loaded(page);
  await expect(page.locator(".sn-count")).toHaveText("987");
  await expect(page.locator(".sn-demo")).toHaveText("LIVE UPDATES");
  expect(requests).toBe(1);
  await page.keyboard.press("Space");
  await expect(page.locator(".sn-count")).toHaveText("1,000");
  response = { ...data, current: 992, updatedAt: "2026-10-05T18:30:30Z" };
  await page.clock.fastForward(30_100);
  await expect.poll(() => requests).toBe(2);
  await page.keyboard.press("Space");
  await expect(page.locator(".sn-count")).toHaveText("992");
  response = { ...data, current: 800, source: "fallback", updatedAt: "2026-10-05T18:31:00Z" };
  await page.clock.fastForward(30_100);
  await expect(page.locator(".sn-demo")).toHaveText("RECONNECTING");
  await expect(page.locator(".sn-count")).toHaveText("992");
  response = { ...data, current: 1043, updatedAt: "2026-10-05T18:32:00Z" };
  await page.clock.fastForward(60_100);
  await expect(page.locator(".sn-count")).toHaveText("1,043");
  await expect(page.locator(".sn-demo")).toHaveText("LIVE UPDATES");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1000");
  await page.clock.fastForward(20_000);
  await expect(page.locator(".sn-count")).toHaveText("1,043");
});

for (const motion of ["no-preference", "reduce"] as const) {
  test(`a live goal crossed during finale preview is honored once on return (${motion})`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await page.emulateMedia({ reducedMotion: motion });
    let response = { ...data, current: 999, updatedAt: "2026-10-05T18:30:00Z" };
    await page.unroute(liveUrl);
    await page.route(liveUrl, route => route.fulfill({ json: response }));
    await page.clock.install({ time: new Date("2026-10-05T18:29:00Z") });
    await page.clock.pauseAt(new Date("2026-10-05T18:30:00Z"));
    await loaded(page);
    await page.clock.runFor(100);
    const root = page.locator("#supernova");
    const counter = page.locator(".sn-count");
    const source = page.locator(".sn-demo");
    const bar = page.getByRole("progressbar");
    await expect(counter).toHaveText("999");
    await expect(source).toHaveText("LIVE UPDATES");

    await page.keyboard.press("Space");
    // Let the simulated count reach its goal and finish its own impact first.
    await page.clock.runFor(11_200);
    await expect(counter).toHaveText("1,000");
    await expect(root).not.toHaveAttribute("data-increment-phase");
    response = { ...response, current: 1001, updatedAt: "2026-10-05T18:30:30Z" };
    const incoming = page.waitForResponse(liveUrl);
    await page.clock.fastForward(19_000);
    await (await incoming).finished();
    await page.clock.runFor(100);
    await expect(source).toHaveText("FINALE PREVIEW");
    await expect(counter).toHaveText("1,000");

    // Only the finale draws a hollow radial gradient for the blast front.
    // Observe it separately from the ordinary counter pulse, after preview has settled.
    const blast = await page.locator(".sn-canvas").evaluateHandle((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      const gradient = ctx.createRadialGradient.bind(ctx);
      const frames = { drawn: 0 };
      ctx.createRadialGradient = (...args) => {
        if (args[2] > 0) frames.drawn++;
        return gradient(...args);
      };
      return frames;
    });
    await page.keyboard.press("Space");
    await page.clock.runFor(80);
    await expect(source).toHaveText("LIVE UPDATES");
    await expect(counter).toHaveText("1,001");
    await expect(root).toHaveClass(/sn-completed/);
    await expect(bar).toHaveAttribute("aria-valuenow", "1000");
    await expect(bar).toHaveAttribute("aria-valuetext", "1,001 of 1,000 unique beers");
    expect(await root.getAttribute("data-increment-phase")).toBe(motion === "reduce" ? null : "impact");
    expect(await blast.evaluate(frames => frames.drawn > 0)).toBe(motion === "no-preference");
    await expect(page.locator(".sn-announcement")).toContainText("Legend unlocked.");
    if (motion === "reduce") await expect(root).toHaveClass(/sn-paused/);
    const still = motion === "reduce" ? await page.screenshot() : null;
    await page.clock.runFor(2_600);
    if (still) expect((await page.screenshot()).equals(still)).toBe(true);
    await expect(root).not.toHaveAttribute("data-increment-phase");
    const settledFrames = await blast.evaluate(frames => frames.drawn);
    if (motion === "reduce") expect(settledFrames).toBe(0);

    // An identical poll and another visit to preview must not replay the real finale.
    const duplicate = page.waitForResponse(liveUrl);
    await page.clock.fastForward(30_100);
    await (await duplicate).finished();
    await page.clock.runFor(100);
    await expect(root).not.toHaveAttribute("data-increment-phase");
    await page.keyboard.press("Space");
    await page.keyboard.press("Space");
    await page.clock.runFor(100);
    await expect(counter).toHaveText("1,001");
    await expect(root).not.toHaveAttribute("data-increment-phase");
    expect(await blast.evaluate(frames => frames.drawn)).toBe(settledFrames);
    await expect(page.locator(".sn-announcement")).not.toContainText("Legend unlocked.");
  });
}

test("backs off after failures and pauses while offline or hidden", async ({ page, context }) => {
  let requests = 0;
  let fail = false;
  await page.unroute(liveUrl);
  await page.route(liveUrl, route => {
    requests++;
    return fail
      ? route.fulfill({status: 429, headers: {
        "Retry-After": "120",
        "Access-Control-Expose-Headers": "Retry-After",
      }, json: {error: "retry later"}})
      : route.fulfill({json: {...data, updatedAt: "2026-10-05T18:30:00Z"}});
  });
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.clock.install({time: new Date("2026-10-05T18:30:00Z")});
  await loaded(page);
  await expect(page.locator(".sn-count")).toHaveText("987");
  fail = true;
  await page.clock.fastForward(30_100);
  await expect(page.locator(".sn-demo")).toHaveText("RECONNECTING");
  const afterFailure = requests;
  await page.clock.fastForward(60_000);
  await page.clock.runFor(50);
  expect(requests).toBe(afterFailure);
  await page.clock.fastForward(61_000);
  await expect.poll(() => requests).toBe(afterFailure + 1);
  await context.setOffline(true);
  await expect(page.locator(".sn-demo")).toHaveText("OFFLINE · LAST UPDATE");
  const beforeOffline = requests;
  await page.clock.fastForward(300_000);
  expect(requests).toBe(beforeOffline);
  await expect(page.locator(".sn-count")).toHaveText("987");
  fail = false;
  await page.unroute(liveUrl);
  await page.route(liveUrl, route => { requests++; return route.fulfill({json: {...data, current: 988, updatedAt: "2026-10-05T18:37:31Z"}}); });
  await context.setOffline(false);
  await expect(page.locator(".sn-count")).toHaveText("988");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {configurable: true, get: () => true});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const beforeHidden = requests;
  await page.clock.fastForward(90_000);
  expect(requests).toBe(beforeHidden);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {configurable: true, get: () => false});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => requests).toBe(beforeHidden + 1);
});

test("the idle particle field builds for the last three counts and clears at the goal", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  const start = Date.parse("2026-10-05T18:30:00Z");
  let current = 996;
  await page.unroute(liveUrl);
  await page.route(liveUrl, route => route.fulfill({
    json: { ...data, current, updatedAt: new Date(start + (current - 996) * 30_000).toISOString() },
  }));
  await page.clock.install({ time: new Date(start - 60_000) });
  await page.clock.pauseAt(new Date(start));
  await loaded(page);
  await page.clock.runFor(100);
  const root = page.locator("#supernova");
  const counter = page.locator(".sn-count");
  const canvas = page.locator(".sn-canvas");
  // Measure visible Canvas pixels outside the limb, excluding the two bright contacts.
  const density = () => canvas.evaluate((canvas: HTMLCanvasElement) => {
    const core = document.querySelector<HTMLElement>(".sn-core")!;
    const { width, height } = canvas;
    const cx = core.offsetLeft, cy = core.offsetTop;
    const innerRadius = core.offsetWidth * .55;
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    let lit = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3] > 70 &&
            (x - cx) ** 2 + (y - cy) ** 2 > innerRadius ** 2) lit++;
      }
    }
    return lit;
  });
  await expect(counter).toHaveText("996");
  const baseline = await density();
  let previous = baseline;
  for (current = 997; current <= 1000; current++) {
    const incoming = page.waitForResponse(liveUrl);
    await page.clock.fastForward(30_100);
    await (await incoming).finished();
    await page.clock.runFor(100);
    await expect(counter).toHaveText(String(current - 1));
    await expect(root).not.toHaveClass(/sn-completed/);
    // Advance in bounded steps so both the flight and its transient glow have ended.
    const steps = current === 1000 ? 160 : 51;
    for (let i = 0; i < steps; i++) await page.clock.fastForward(100);
    await expect(counter).toHaveText(current.toLocaleString("en-US"));
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(current));
    await expect(root).not.toHaveAttribute("data-increment-phase");
    if (current === 1000) {
      await expect(root).toHaveClass(/sn-completed/);
      expect(await density()).toBeLessThan(baseline * 1.3);
      break;
    }
    await expect(root).not.toHaveClass(/sn-completed/);
    const idle = await density();
    await page.clock.runFor(600);
    expect(Math.min(idle, await density()), `steady sparks at ${current}`).toBeGreaterThan(previous * 1.15);
    previous = idle;
    if (current === 999) {
      await page.keyboard.press("Space");
      await page.clock.runFor(100);
      await expect(counter).toHaveText("997");
      expect(await density()).toBeLessThan(idle * .7);
      await page.keyboard.press("Space");
      await page.clock.runFor(100);
      await expect(counter).toHaveText("999");
      expect(await density()).toBeGreaterThan(idle * .8);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(root).toHaveClass(/sn-paused/);
      const still = await page.screenshot();
      await page.clock.runFor(900);
      expect((await page.screenshot()).equals(still)).toBe(true);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await expect(root).not.toHaveClass(/sn-paused/);
    }
  }
});

test("a live increment flies out, returns, and changes the number on impact", async ({ page }) => {
  let response = { ...data, current: 999, updatedAt: "2026-10-05T18:30:00Z" };
  await page.unroute(liveUrl);
  await page.route(liveUrl, route => route.fulfill({ json: response }));
  await page.clock.install({ time: new Date("2026-10-05T18:29:00Z") });
  await page.clock.pauseAt(new Date("2026-10-05T18:30:00Z"));
  await loaded(page);
  await page.clock.runFor(100);
  await expect(page.locator(".sn-count")).toHaveText("999");
  response = { ...response, current: 1000, updatedAt: "2026-10-05T18:30:30Z" };
  const incoming = page.waitForResponse(liveUrl);
  await page.clock.fastForward(30_100);
  await incoming;
  await page.clock.runFor(100);
  await expect(page.locator("#supernova")).toHaveAttribute("data-increment-phase", "outbound");
  await page.clock.runFor(450);
  await expect(page.locator(".sn-count")).toHaveText("999");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "999");
  await page.screenshot({ path: "test-results/increment-launch.png" });
  await page.clock.runFor(800);
  await expect(page.locator("#supernova")).toHaveAttribute("data-increment-phase", "return");
  await expect(page.locator(".sn-count")).toHaveText("999");
  await page.screenshot({ path: "test-results/increment-return.png" });
  await page.clock.runFor(950);
  await expect(page.locator(".sn-count")).toHaveText("1,000");
  await expect(page.locator("#supernova")).toHaveAttribute("data-increment-phase", "impact");
  await expect(page.locator("#supernova")).toHaveClass(/sn-completed/);
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1000");
  expect(await page.locator(".sn-count").evaluate(el => Number(getComputedStyle(el).getPropertyValue("--sn-count-scale")))).toBeGreaterThan(1.05);
  await page.screenshot({ path: "test-results/increment-impact.png" });
  await page.clock.runFor(3000);
  await expect(page.locator("#supernova")).not.toHaveAttribute("data-increment-phase");
  await page.clock.fastForward(30_100);
  await expect(page.locator(".sn-count")).toHaveText("1,000");
  await expect(page.locator("#supernova")).not.toHaveAttribute("data-increment-phase");
});

test("pausing a star in flight settles immediately on the confirmed count", async ({ page }) => {
  let response = { ...data, current: 987, updatedAt: "2026-10-05T18:30:00Z" };
  await page.unroute(liveUrl);
  await page.route(liveUrl, route => route.fulfill({ json: response }));
  await page.clock.install({ time: new Date("2026-10-05T18:29:00Z") });
  await page.clock.pauseAt(new Date("2026-10-05T18:30:00Z"));
  await loaded(page);
  await page.clock.runFor(100);
  await expect(page.locator(".sn-count")).toHaveText("987");
  response = { ...response, current: 988, updatedAt: "2026-10-05T18:30:30Z" };
  const incoming = page.waitForResponse(liveUrl);
  await page.clock.fastForward(30_100);
  await incoming;
  await page.clock.runFor(100);
  await expect(page.locator("#supernova")).toHaveAttribute("data-increment-phase", "outbound");
  await expect(page.locator(".sn-count")).toHaveText("987");
  await page.keyboard.press("p");
  await page.clock.runFor(50);
  await expect(page.locator(".sn-count")).toHaveText("988");
  await expect(page.locator("#supernova")).not.toHaveAttribute("data-increment-phase");
  await page.keyboard.press("p");
  await page.clock.runFor(3000);
  await expect(page.locator(".sn-count")).toHaveText("988");
  await expect(page.locator("#supernova")).not.toHaveAttribute("data-increment-phase");
});

test("ten touch taps replay the burst without changing progress and reset the tap counter", async ({ browser }) => {
  const context = await browser.newContext({
    hasTouch: true, viewport: { width: 390, height: 844 }, baseURL: "http://127.0.0.1:4321",
  });
  const page = await context.newPage();
  await page.route(liveUrl, route => route.fulfill({ json: { ...data, current: 999, updatedAt: "2026-10-05T18:30:00Z" } }));
  await page.clock.install({ time: new Date("2026-10-05T18:29:00Z") });
  await page.clock.pauseAt(new Date("2026-10-05T18:30:00Z"));
  await loaded(page);
  await page.clock.runFor(100);
  const counter = page.locator(".sn-count"), root = page.locator("#supernova");
  await expect(counter).toHaveText("999");
  for (let i = 0; i < 9; i++) await counter.tap();
  await page.clock.runFor(100);
  await expect(root).not.toHaveAttribute("data-increment-phase");
  await counter.tap();
  await page.clock.runFor(100);
  await expect(root).toHaveAttribute("data-increment-phase", "outbound");
  await expect(counter).toHaveText("999");
  await page.clock.runFor(2200);
  await expect(root).toHaveAttribute("data-increment-phase", "impact");
  await expect(counter).toHaveText("999");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "999");
  await expect(root).not.toHaveClass(/sn-completed/);
  await expect(page.locator(".sn-demo")).toHaveText("LIVE UPDATES");
  expect(await counter.evaluate(el => Number(getComputedStyle(el).getPropertyValue("--sn-count-scale")))).toBeGreaterThan(1.05);
  await page.screenshot({ path: "test-results/increment-replay-mobile.png" });
  await page.clock.runFor(2600);
  for (let i = 0; i < 9; i++) await counter.tap();
  await page.clock.runFor(100);
  await expect(root).not.toHaveAttribute("data-increment-phase");
  await counter.tap();
  await page.clock.runFor(100);
  await expect(root).toHaveAttribute("data-increment-phase", "outbound");
  await expect(counter).toHaveText("999");
  await context.close();
});

test("fits a mobile screen and honors reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await loaded(page);
  await expect(page.locator("#supernova")).toHaveClass(/sn-paused/);
  await page.keyboard.press("p");
  await expect(page.locator("#supernova")).not.toHaveClass(/sn-paused/);
  await page.keyboard.press("p");
  await expect(page.locator("#supernova")).toHaveClass(/sn-paused/);
  await page.keyboard.press("Space");
  await expect(page.locator(".sn-count")).toHaveText("1,000");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/supernova-mobile.png",
    fullPage: true,
  });
});

test("keeps the counter and labels clear of the rim across screen sizes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.unroute(liveUrl);
  await page.route(liveUrl, route => route.fulfill({
    json: { ...data, current: 999, updatedAt: new Date().toISOString() },
  }));
  await loaded(page);
  await expect(page.locator(".sn-demo")).toHaveText("LIVE UPDATES");
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[1920, 1080], [1024, 768], [390, 844], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height });
    for (const value of ["999", "1,000"]) {
      await expect(page.locator(".sn-count")).toHaveText(value);
      const layout = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const core = box(".sn-core");
        const centerX = core.left + core.width / 2, centerY = core.top + core.height / 2;
        const withinDisk = [".sn-count", "#progress-title", ".sn-unit"].every(selector => {
          const rect = box(selector);
          const dx = Math.max(rect.right - centerX, centerX - rect.left);
          const dy = Math.max(rect.bottom - centerY, centerY - rect.top);
          return Math.hypot(dx, dy) < core.width / 2;
        });
        return {
          withinDisk,
          unclipped: document.documentElement.scrollWidth === innerWidth &&
            document.documentElement.scrollHeight === innerHeight,
          footerClear: core.bottom < box(".sn-progress").top,
          labelsClear: box("#progress-title").bottom < box(".sn-count").top &&
            box(".sn-count").bottom < box(".sn-unit").top,
        };
      });
      expect(layout, `${value} at ${width}×${height}`).toEqual({
        withinDisk: true, unclipped: true, footerClear: true, labelsClear: true,
      });
      await page.keyboard.press("Space");
    }
  }
});

test.describe("touch projector controls", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("pauses, resumes and toggles full screen without changing the count", async ({ page }) => {
    await loaded(page);
    const count = await page.locator(".sn-count").innerText();
    await page.getByRole("button", { name: "Pause motion" }).tap();
    await expect(page.locator("#supernova")).toHaveClass(/sn-paused/);
    await page.getByRole("button", { name: "Resume motion" }).tap();
    await expect(page.locator("#supernova")).not.toHaveClass(/sn-paused/);
    await page.getByRole("button", { name: "Enter full screen" }).tap();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe("supernova");
    await page.getByRole("button", { name: "Exit full screen" }).tap();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
    await expect(page.locator(".sn-count")).toHaveText(count);
    await expect(page.locator("#supernova")).not.toHaveAttribute("data-increment-phase");
    await expect(page.getByRole("link", { name: "Open Snoothy on Untappd" }))
      .toHaveAttribute("href", "https://untappd.com/user/Snoothy");
  });
});

test("the public progress API is readable from the GitHub Pages origin", async ({ page }) => {
  await page.unroute(liveUrl);
  await page.goto("https://snoothy.github.io/1k-untappd/");
  const result = await page.evaluate(async url => {
    const response = await fetch(url, {cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(10_000)});
    return {status: response.status, data: await response.json()};
  }, liveUrl);
  expect([200, 503]).toContain(result.status);
  if (result.status === 200) {
    expect(result.data.username).toBe("Snoothy");
    expect(result.data.source).toBe("scraped");
    expect(Number.isSafeInteger(result.data.current)).toBe(true);
    expect(result.data.current).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(Date.parse(result.data.updatedAt))).toBe(true);
  } else {
    expect(result.data.stale).toBe(true);
    expect(result.data.current).toBeUndefined();
  }
  console.log("Live progress API:", JSON.stringify(result));
});
