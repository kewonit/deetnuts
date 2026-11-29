import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { exams } from "../lib/timekeeper/exams";
import manifest from "../data/timekeeper-migration/manifest.json";
import { handleRequest } from "../timekeeper-compat/worker.mjs";

const origin = "https://www.deetnuts.com";
const path = "/exam-countdown";
const fixture = {
  version: 1,
  countdowns: [
    {
      id: "source-timer",
      title: "Imported exam",
      description: "Revision",
      targetDate: "2030-05-01T09:30",
      createdAt: "2026-10-09T00:00:00Z",
      color: "pink",
    },
  ],
  theme: "ocean",
  avatarSeed: "test-avatar",
};

async function mockMap(page: Page) {
  let studying = false;
  const rpcCalls: { path: string; body: Record<string, unknown> | null }[] = [];
  await page.route("**/api/exam-countdown/config", (route) =>
    route.fulfill({
      json: {
        url: "https://ivmobluuegkikmbwbfhe.supabase.co",
        anonKey: "sb_publishable_test_only",
      },
    }),
  );
  await page.route(
    "https://ivmobluuegkikmbwbfhe.supabase.co/**",
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/auth/")) {
        const exp = Math.floor(Date.now() / 1000) + 3600;
        const token = `header.${Buffer.from(JSON.stringify({ exp, sub: "11111111-1111-4111-8111-111111111111", role: "authenticated" })).toString("base64url")}.signature`;
        await route.fulfill({
          json: {
            access_token: token,
            refresh_token: "test-refresh",
            expires_in: 3600,
            token_type: "bearer",
            user: {
              id: "11111111-1111-4111-8111-111111111111",
              aud: "authenticated",
              is_anonymous: true,
              app_metadata: {},
              user_metadata: {},
              created_at: new Date().toISOString(),
            },
          },
        });
        return;
      }
      rpcCalls.push({
        path: url.pathname,
        body: route.request().postDataJSON(),
      });
      if (url.pathname.endsWith("upsert_study_session")) studying = true;
      if (url.pathname.endsWith("end_study_session")) studying = false;
      const student = {
        id: "fixture-session",
        latitude: 28.61,
        longitude: 77.2,
        city: "Delhi",
        state: "Delhi",
        avatar_seed: "fixture-avatar",
        exam_slug: "jee-main",
        exam_name: "<script>unsafe</script>",
        subject: "Physics",
        started_at: new Date().toISOString(),
      };
      await route.fulfill({
        json: url.pathname.endsWith("get_active_study_sessions")
          ? studying
            ? [student]
            : []
          : "fixture-session",
      });
    },
  );
  await page.routeWebSocket(
    "wss://ivmobluuegkikmbwbfhe.supabase.co/**",
    (socket) => {
      socket.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        const topic = Array.isArray(message) ? message[2] : message.topic;
        const event = Array.isArray(message) ? message[3] : message.event;
        const payload = Array.isArray(message) ? message[4] : message.payload;
        if (["phx_join", "heartbeat", "phx_leave"].includes(event)) {
          const reply = {
            status: "ok",
            response: {
              postgres_changes: (payload?.config?.postgres_changes ?? []).map(
                (binding: object, index: number) => ({ ...binding, id: index }),
              ),
            },
          };
          socket.send(
            JSON.stringify(
              Array.isArray(message)
                ? [message[0], message[1], topic, "phx_reply", reply]
                : {
                    topic,
                    event: "phx_reply",
                    ref: message.ref,
                    payload: reply,
                  },
            ),
          );
        }
      });
    },
  );
  await page.route("https://ipinfo.io/json", (route) =>
    route.fulfill({
      json: { loc: "19.0760,72.8777", city: "Mumbai", region: "Maharashtra" },
    }),
  );
  await page.route(/https:\/\/api\.dicebear\.com\//, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#eee"/></svg>',
    }),
  );
  return rpcCalls;
}

test.beforeEach(async ({ page }) => {
  await page.route(
    /https:\/\/(www\.googletagmanager\.com|.*google-analytics\.com)\//,
    (route) => route.fulfill({ contentType: "text/javascript", body: "" }),
  );
  await mockMap(page);
});

test("every mapped destination has static content, correct canonical and one scoped CSP", async ({
  request,
}) => {
  for (const destination of Object.values(manifest.redirects)) {
    const response = await request.get(destination, {
      headers: { Host: "www.deetnuts.com" },
    });
    expect(response.status(), destination).toBe(200);
    const html = await response.text();
    expect(html, destination).toContain(
      `rel="canonical" href="${origin}${destination}"`,
    );
    expect(html, destination).not.toMatch(
      /<meta name="robots" content="[^"]*noindex/,
    );
    expect(response.headers()["x-robots-tag"] ?? "").not.toContain("noindex");
    const csp = response.headers()["content-security-policy"];
    expect(csp).toContain("api.dicebear.com");
    expect(csp).toContain("ivmobluuegkikmbwbfhe.supabase.co");
    expect(csp.split("default-src")).toHaveLength(2);
    const exam = exams.find((item) =>
      destination.endsWith(`/exams/${item.slug}`),
    );
    if (exam) {
      const escapeHtml = (value: string) =>
        value
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;")
          .replaceAll("'", "&#x27;");
      expect(
        html.includes(escapeHtml(exam.name)),
        `${destination}: exam name`,
      ).toBe(true);
      expect(
        html.includes(escapeHtml(exam.fullName)),
        `${destination}: full name`,
      ).toBe(true);
      expect(
        html.includes('data-testid="exam-dates"'),
        `${destination}: schedule`,
      ).toBe(true);
      if (exam.discontinued) {
        // A discontinued exam points to its replacement instead of counting down.
        expect(html, `${destination}: title`).toMatch(
          /<title>[^<]+: Admission Through [^<]+ \| TimeKeeper<\/title>/,
        );
        expect(html, `${destination}: status`).toContain("No longer held");
        expect(html, `${destination}: no timer`).not.toContain(
          'data-unit="days"',
        );
        expect(html, `${destination}: replacement`).toContain(
          `href="${path}/exams/${exam.discontinued.replacedBy}"`,
        );
        continue;
      }
      // A fixed date, never a day count that goes stale in search results.
      expect(html, `${destination}: title`).toMatch(
        /<title>[^<]* \d{4} Countdown: Days Left (Until|\(Expected) \d{1,2} [A-Z][a-z]{2,3} \d{4}\)? \| TimeKeeper<\/title>/,
      );
      expect(html, `${destination}: heading`).toMatch(
        /<h1[^>]*>[^<]* \d{4}(<!-- -->)? Countdown<\/h1>/,
      );
      expect(html, `${destination}: prerendered days`).toMatch(
        /data-unit="days">\d+</,
      );
      expect(html, `${destination}: dates table`).toContain(
        'data-testid="exam-dates"',
      );
      expect(html, `${destination}: share image`).toContain(
        'property="og:image"',
      );
      expect(html, `${destination}: prerendered digits`).not.toContain(">--<");
    }
  }
  const boards = await (
    await request.get(`${path}/category/board-exams`)
  ).text();
  expect(boards).toMatch(/Class 10 board exams \d{4}/);
  expect(boards).toMatch(/Class 12 board exams \d{4}/);
  expect(await (await request.get(`${path}/exams/jee-main`)).text()).toContain(
    'data-testid="exam-pattern"',
  );
  const wallpaper = await request.get(`${path}/exams/jee-main/wallpaper`);
  expect(wallpaper.headers()["content-type"]).toBe("image/png");
  const png = await wallpaper.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
  for (const exam of exams)
    for (const slug of exam.relatedExams)
      expect(
        exams.some((item) => item.slug === slug),
        `${exam.slug} relates to ${slug}`,
      ).toBe(true);
  expect((await request.get(`${path}/exams/does-not-exist`)).status()).toBe(
    404,
  );
  expect((await request.get(`${path}/category/does-not-exist`)).status()).toBe(
    404,
  );
  const sitemap = await request.get(`${path}/sitemap.xml`);
  expect((await sitemap.text()).match(/<loc>/g)).toHaveLength(101);
  expect(await (await request.get("/sitemap-index.xml")).text()).toContain(
    `${origin}${path}/sitemap.xml`,
  );
  const robots = (await request.get(path)).headers()["x-robots-tag"] ?? "";
  if (process.env.PLAYWRIGHT_BASE_URL === origin)
    expect(robots).not.toContain("noindex");
  else expect(robots).toContain("noindex");
  for (const asset of [
    "favicon.svg",
    "icon-192.png",
    "icon-512.png",
    "fonts/inter.woff2",
    "fonts/playfair-italic.woff2",
    "manifest.webmanifest",
    "sw.js",
  ])
    expect((await request.get(`${path}/${asset}`)).status(), asset).toBe(200);
  expect(
    (await request.get("/")).headers()["content-security-policy"],
  ).not.toContain("supabase.co");
});

test("mobile and desktop navigation retain theme scope and return to existing Deetnuts pages", async ({
  page,
}) => {
  await page.goto("/");
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("link", { name: "Exam countdown", exact: true })
      .click();
  } else {
    await page
      .locator(".site-nav")
      .getByRole("link", { name: "Exam countdown", exact: true })
      .click();
  }
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "All Exams",
  );
  const initialRootTheme = await page
    .locator("html")
    .getAttribute("data-theme");
  if ((page.viewportSize()?.width ?? 0) < 1024)
    await page
      .getByRole("button", { name: "Open TimeKeeper navigation" })
      .click();
  for (const theme of ["light", "dark", "ocean", "valentine", "cupcake"]) {
    await page
      .getByRole("button", {
        name: `${theme[0].toUpperCase()}${theme.slice(1)} theme`,
        exact: true,
      })
      .click();
    await expect(page.locator(".timekeeper")).toHaveAttribute(
      "data-theme",
      theme,
    );
    expect(await page.locator("html").getAttribute("data-theme")).toBe(
      initialRootTheme,
    );
  }
  if ((page.viewportSize()?.width ?? 0) < 1024)
    await page
      .getByRole("button", { name: "Close TimeKeeper navigation" })
      .click();
  await page.reload();
  await expect(page.locator(".timekeeper")).toHaveAttribute(
    "data-theme",
    "cupcake",
  );
  const widths = await page.evaluate(() => ({
    viewport: innerWidth,
    content: document.body.scrollWidth,
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport + 1);
  await page.getByRole("link", { name: "← Deetnuts", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".timekeeper")).toHaveCount(0);
  await page.goto("/jee-main/colleges/assam-university/cutoffs/2025");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Assam University",
  );
});

test("custom countdowns create, edit, persist, import idempotently and export recovery data", async ({
  page,
}) => {
  await page.goto(`${path}/countdown`);
  await page
    .getByRole("button", { name: "Create Countdown", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Event Title").fill("Local exam");
  await dialog.getByLabel("Description").fill("My notes");
  await dialog.getByLabel("Target Date & Time").fill("2030-05-01T09:30");
  await dialog
    .getByRole("button", { name: "Create Countdown", exact: true })
    .click();
  await expect(page.getByTestId("custom-countdown")).toHaveCount(1);
  await page.reload();
  await expect(page.getByTestId("custom-countdown")).toContainText(
    "Local exam",
  );
  await page
    .getByRole("button", { name: "Create Countdown", exact: true })
    .click();
  await expect(dialog.getByLabel("Event Title")).toHaveValue("");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const file = {
    name: "recovery.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  };
  await page.getByLabel("Import countdown JSON").setInputFiles(file);
  await expect(page.getByTestId("custom-countdown")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Edit Imported exam", exact: true })
    .click();
  await dialog.getByLabel("Event Title").fill("Edited import");
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click();
  await page.getByLabel("Import countdown JSON").setInputFiles(file);
  await expect(page.getByTestId("custom-countdown")).toHaveCount(2);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export countdowns" }).click();
  expect((await download).suggestedFilename()).toBe(
    "timekeeper-countdowns.json",
  );
  page.once("dialog", (confirm) => confirm.accept());
  await page
    .getByRole("button", { name: "Delete Local exam", exact: true })
    .click();
  await expect(page.getByTestId("custom-countdown")).toHaveCount(1);
});

test("import receiver clears the private fragment and redeems once", async ({
  page,
}) => {
  let redemptions = 0;
  await page.route("**/api/exam-countdown/migration/redeem", (route) => {
    redemptions++;
    return route.fulfill({ json: fixture });
  });
  await page.goto(`${path}/import#ticket=${"a".repeat(43)}`);
  await expect(page.getByRole("status")).toContainText("1 countdown imported");
  expect(new URL(page.url()).hash).toBe("");
  expect(redemptions).toBe(1);
  await page.reload();
  expect(redemptions).toBe(1);
  await page.getByRole("link", { name: "Open my countdowns" }).click();
  await expect(page.getByTestId("custom-countdown")).toContainText(
    "Imported exam",
  );
  await expect(page.locator(".timekeeper")).toHaveAttribute(
    "data-theme",
    "ocean",
  );
});

test("old-origin helper transfers only saved preferences and retains the original browser data", async ({
  page,
}) => {
  await page.addInitScript((data) => {
    if (
      location.hostname === "timekeeper.edbn.me" &&
      !localStorage.getItem("timekeeper-countdowns")
    ) {
      localStorage.setItem(
        "timekeeper-countdowns",
        JSON.stringify(data.countdowns),
      );
      localStorage.setItem("timekeeper-theme", data.theme!);
      localStorage.setItem(
        "timekeeper_avatar_seed",
        JSON.stringify(data.avatarSeed),
      );
      localStorage.setItem("timekeeper-auth", "PRIVATE_TEST_TOKEN");
    }
  }, fixture);
  let transferred: unknown;
  await page.route("https://timekeeper.edbn.me/**", async (route) => {
    const response = await handleRequest(
      new Request(route.request().url()),
      { ROLLOUT_PHASE: "serve" },
      async () => new Response("", { status: 404 }),
    );
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
  await page.route("https://www.deetnuts.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/exam-countdown/migration") {
      const headers = {
        "Access-Control-Allow-Origin": "https://timekeeper.edbn.me",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      };
      if (route.request().method() === "OPTIONS")
        await route.fulfill({ status: 204, headers });
      else {
        transferred = route.request().postDataJSON();
        await route.fulfill({ headers, json: { token: "a".repeat(43) } });
      }
    } else if (url.pathname.endsWith("/migration/redeem"))
      await route.fulfill({ json: transferred });
    else if (process.env.PLAYWRIGHT_BASE_URL === origin)
      await route.fallback();
    else
      await route.fulfill({
        response: await route.fetch({
          url: `${process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3107"}${url.pathname}${url.search}`,
        }),
      });
  });
  await page.goto("https://timekeeper.edbn.me/migrate-to-deetnuts");
  await page.getByRole("button", { name: "Transfer to Deetnuts" }).click();
  await expect(page.getByRole("status")).toContainText("1 countdown imported", {
    timeout: 20_000,
  });
  expect(transferred).toEqual(fixture);
  expect(new URL(page.url()).hash).toBe("");
  await page.goto("https://timekeeper.edbn.me/migrate-to-deetnuts");
  expect(
    await page.evaluate(() => localStorage.getItem("timekeeper-countdowns")),
  ).toBe(JSON.stringify(fixture.countdowns));
  expect(
    await page.evaluate(() => localStorage.getItem("timekeeper-auth")),
  ).toBe("PRIVATE_TEST_TOKEN");
  await page.unrouteAll({ behavior: "wait" });
});

test("timer session selection, fullscreen, sharing and unsupported PiP fallback work", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "documentPictureInPicture", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, "pictureInPictureEnabled", {
      configurable: true,
      value: false,
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as Window & { sharedUrl?: string }).sharedUrl = value;
        },
      },
    });
  });
  await page.goto(`${path}/exams/jee-main`);
  const countdown = page.getByRole("region", { name: "Exam countdown" });
  await expect(
    countdown.getByTestId("countdown-digits").first(),
  ).not.toContainText("--");
  await countdown
    .getByRole("button", { name: "Session 2", exact: true })
    .click();
  await expect(
    countdown.getByRole("button", { name: "Session 2", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await countdown.getByRole("button", { name: "Pop-Out", exact: true }).click();
  await expect(countdown.getByRole("status")).toContainText("not supported");
  await countdown
    .getByRole("button", { name: "Fullscreen", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "JEE Main fullscreen countdown" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Exit Fullscreen · ESC", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "JEE Main fullscreen countdown" }),
  ).toBeHidden();
  await page
    .getByRole("button", { name: "Share This Exam", exact: true })
    .click();
  expect(
    await page.evaluate(
      () => (window as Window & { sharedUrl?: string }).sharedUrl,
    ),
  ).toBe(page.url());
});

test("document PiP follows session changes and closes when leaving the feature", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (
      text,
      x,
      y,
      maxWidth,
    ) {
      if (y === 92) this.canvas.dataset.session = text;
      if (maxWidth === undefined) fillText.call(this, text, x, y);
      else fillText.call(this, text, x, y, maxWidth);
    };
    Object.defineProperty(window, "documentPictureInPicture", {
      configurable: true,
      value: {
        requestWindow: async () =>
          window.open("about:blank", "timekeeper-test-pip"),
      },
    });
  });
  await page.goto(`${path}/exams/jee-main`);
  const popupEvent = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Pop-Out", exact: true }).click();
  const popup = await popupEvent;
  await expect(popup.locator("canvas")).toHaveAttribute(
    "data-session",
    "Session 1",
  );
  await page.getByRole("button", { name: "Session 2", exact: true }).click();
  await expect(popup.locator("canvas")).toHaveAttribute(
    "data-session",
    "Session 2",
  );
  await page.getByRole("link", { name: "← Deetnuts", exact: true }).click();
  await expect.poll(() => popup.isClosed()).toBe(true);
});

test("timer expiry and feature service-worker caches stay in the browser", async ({
  page,
}) => {
  const target = new Date("2030-05-01T09:30:00Z");
  await page.clock.install({ time: new Date(target.getTime() - 2000) });
  await page.addInitScript(
    (data) =>
      localStorage.setItem("timekeeper-countdowns", JSON.stringify(data)),
    [{ ...fixture.countdowns[0], targetDate: target.toISOString() }],
  );
  await page.goto(`${path}/countdown`);
  await expect(page.getByTestId("countdown-digits").first()).toBeVisible();
  await page.clock.fastForward(3000);
  await expect(
    page
      .getByTestId("custom-countdown")
      .getByRole("status")
      .filter({ visible: true }),
  ).toContainText("Countdown Ended");
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await navigator.serviceWorker.getRegistrations()).map(
          (registration) => new URL(registration.scope).pathname,
        ),
      ),
    )
    .toEqual([path]);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    return Promise.all(
      keys
        .filter((key) => key.startsWith("deetnuts-exam-countdown-"))
        .map(async (key) =>
          (await (await caches.open(key)).keys()).map(
            (request) => new URL(request.url).pathname,
          ),
        ),
    );
  });
  expect(cached.flat()).toHaveLength(3);
  expect(
    cached
      .flat()
      .every(
        (url) =>
          url.startsWith(`${path}/fonts/`) || url === `${path}/favicon.svg`,
      ),
  ).toBe(true);
});

test("India map renders locally, fits the visible area and resets after zooming", async ({
  page,
}) => {
  const externalTiles: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("basemaps.cartocdn.com"))
      externalTiles.push(request.url());
  });
  const outlineResponse = page.waitForResponse((response) =>
    response.url().endsWith("/exam-countdown/maps/india-outline.geojson"),
  );
  await page.goto(`${path}/study-map`);
  expect((await outlineResponse).status()).toBe(200);
  const outline = page.locator(".tk-india-outline");
  await expect(outline).toBeVisible();
  await expect(page.locator(".leaflet-control-attribution")).toContainText(
    "DataMeet",
  );
  // India must sit inside the map and clear of the floating list.
  const assertFits = () =>
    expect(async () => {
      const country = await outline.boundingBox();
      const viewport = await page.locator(".tk-map-canvas").boundingBox();
      expect(country).not.toBeNull();
      expect(viewport).not.toBeNull();
      expect(country!.x).toBeGreaterThanOrEqual(viewport!.x);
      expect(country!.y).toBeGreaterThanOrEqual(viewport!.y);
      expect(country!.x + country!.width).toBeLessThanOrEqual(
        viewport!.x + viewport!.width,
      );
      expect(country!.y + country!.height).toBeLessThanOrEqual(
        viewport!.y + viewport!.height,
      );
      const layout = await page.locator(".tk-map").getAttribute("data-layout");
      if (layout === "overlay") {
        const panel = await page.locator(".tk-map-panel").boundingBox();
        expect(country!.x).toBeGreaterThanOrEqual(panel!.x + panel!.width);
      }
    }).toPass();
  await assertFits();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByRole("button", { name: "Show India", exact: true }).click();
  await assertFits();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".tk-map")).toHaveAttribute(
    "data-layout",
    "stacked",
  );
  await assertFits();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator(".tk-map")).toHaveAttribute(
    "data-layout",
    "overlay",
  );
  await assertFits();
  await page.getByRole("button", { name: "Fullscreen study map" }).click();
  await expect(page.locator(".tk-map:fullscreen")).toBeVisible();
  await assertFits();
  await page.getByRole("button", { name: "Fullscreen study map" }).click();
  await expect(page.locator(".tk-map:fullscreen")).toHaveCount(0);
  await assertFits();
  expect(externalTiles).toEqual([]);
  expect(await page.locator(".leaflet-tile").count()).toBe(0);
});

test("study map keeps 12-15 examples across refreshes without counting them as students", async ({
  page,
}) => {
  // 20:00 IST, the evening peak.
  await page.clock.install({ time: new Date("2026-10-23T14:30:00Z") });
  await page.goto(`${path}/study-map`);
  await expect(page.locator(".tk-map")).toHaveAttribute("data-status", "Live");
  const rows = page.locator(".tk-person");
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(12);
  const count = await rows.count();
  expect(count).toBeLessThanOrEqual(15);
  // Every example is on the map, alone or in a group.
  const grouped = await page
    .locator(".tk-cluster-icon")
    .evaluateAll((items) =>
      items.reduce(
        (sum, item) =>
          sum + (item.getAttribute("aria-label")?.split(";").length ?? 0),
        0,
      ),
    );
  expect(
    (await page.locator(".leaflet-marker-icon .tk-avatar-demo").count()) +
      grouped,
  ).toBe(count);
  await expect(
    page.locator(".leaflet-marker-icon:has(.tk-avatar:not(.tk-avatar-demo))"),
  ).toHaveCount(0);
  await expect(page.locator(".tk-person[data-own]")).toHaveCount(0);
  await page
    .locator(".tk-person, .leaflet-marker-icon:has(.tk-pin)")
    .evaluateAll((items) =>
      items.forEach((item) => item.setAttribute("data-kept", "")),
    );
  const kept = await page.locator("[data-kept]").count();
  const refreshed = page.waitForResponse((response) =>
    response.url().endsWith("get_active_study_sessions"),
  );
  await page.getByRole("button", { name: "Refresh study map" }).click();
  await refreshed;
  await expect(page.locator("[data-kept]")).toHaveCount(kept);
  // A row opens the matching card on the map.
  const first = rows.first();
  const exam = await first.locator(".tk-person-name").textContent();
  await first.click();
  const popup = page.locator(".leaflet-popup-content");
  await expect(popup).toContainText(exam!);
  await expect(popup).toContainText(/Studying for \d+/);
  await expect(popup).not.toContainText("Example");
  // An exam filter keeps that exam's rows and dims everyone else.
  const chip = page
    .getByRole("group", { name: "Filter by exam" })
    .getByRole("button")
    .nth(1);
  const chosen = (await chip.textContent())!;
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  for (const name of await page.locator(".tk-person-name").allTextContents())
    expect(name).toBe(chosen);
  if ((await rows.count()) < count)
    await expect(page.locator(".tk-pin-dim").first()).toBeAttached();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(rows).toHaveCount(count);
});

test("students in the same place group together and open as a list", async ({
  page,
}) => {
  const student = (id: string, subject: string) => ({
    id,
    latitude: 25.2138,
    longitude: 75.8648,
    city: "Kota",
    state: "Rajasthan",
    avatar_seed: `${id}-avatar`,
    exam_slug: "jee-main",
    exam_name: "JEE Main",
    subject,
    started_at: new Date(Date.now() - 20 * 60_000).toISOString(),
  });
  await page.route(
    "https://ivmobluuegkikmbwbfhe.supabase.co/rest/v1/rpc/get_active_study_sessions",
    (route) =>
      route.fulfill({
        json: [student("kota-1", "Physics"), student("kota-2", "Chemistry")],
      }),
  );
  await page.goto(`${path}/study-map`);
  await expect(page.locator(".tk-map")).toHaveAttribute("data-status", "Live");
  // Illustrative sessions can share the group; it zooms in until only the
  // shared location is left, then lists everyone in it.
  const group = page.locator(
    '.tk-cluster-icon[aria-label*="Physics"][aria-label*="Chemistry"]',
  );
  const members = page.locator(".leaflet-popup-content .tk-popup-list li");
  await expect(group).toHaveCount(1);
  await expect(async () => {
    if (!(await members.count())) await group.press("Enter");
    await expect(members.first()).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 20_000 });
  expect(await members.count()).toBeGreaterThanOrEqual(2);
  const popup = page.locator(".leaflet-popup-content");
  await expect(popup).toContainText("Physics");
  await expect(popup).toContainText("Chemistry");
});

test("study map connects, starts, restores and ends through the existing RPC contract without HTML injection", async ({
  page,
}) => {
  const calls = await mockMap(page);
  await page.goto(`${path}/study-map`);
  await expect(page.locator(".tk-map")).toHaveAttribute("data-status", "Live");
  await page.getByLabel("Exam", { exact: true }).selectOption("jee-main");
  await page.getByLabel("Subject", { exact: true }).selectOption("Physics");
  await expect(page.locator(".tk-dock-countdown")).toContainText(
    /\d+ days? left|Exam day|Under way/,
  );
  await page
    .getByRole("button", { name: "Start studying", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "End study session", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/^\d{2}:\d{2}$/);
  await expect(page.locator(".tk-dock-title")).toHaveText("Physics");
  const own = page.locator(
    ".leaflet-marker-icon:has(.tk-avatar:not(.tk-avatar-demo))",
  );
  await expect(own).toHaveCount(1);
  await expect(own.locator(".tk-pin-label")).toHaveText("You");
  await expect(page.locator(".tk-person[data-own]")).toContainText("You");
  const start = calls.find((call) =>
    call.path.endsWith("upsert_study_session"),
  );
  expect(start?.body?.p_exam_slug).toBe("jee-main");
  expect(start?.body?.p_subject).toBe("Physics");
  expect(start?.body?.p_latitude).not.toBe(19.076);
  if ((page.viewportSize()?.width ?? 0) < 640) {
    // Exercise Leaflet's keyboard popup interaction on touch-sized layouts.
    await own.press("Enter");
  } else {
    await own.click();
  }
  await expect(page.locator(".leaflet-popup-content")).toContainText(
    "<script>unsafe</script>",
  );
  expect(await page.locator(".leaflet-popup-content script").count()).toBe(0);
  // A reload returns to the session the server still shows.
  await page.reload();
  await expect(
    page.getByRole("button", { name: "End study session", exact: true }),
  ).toBeVisible();
  await expect(own).toHaveCount(1);
  await page
    .getByRole("button", { name: "End study session", exact: true })
    .click();
  await expect(own).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Start studying", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("timekeeper-study-session")),
  ).toBeNull();
  await page.getByRole("link", { name: "← Deetnuts", exact: true }).click();
  expect(calls.some((call) => call.path.endsWith("end_study_session"))).toBe(
    true,
  );
});

test("real browser redirects inherit fragments in a single hop", async ({
  page,
}) => {
  let redirects = 0;
  await page.route("https://timekeeper.edbn.me/**", async (route) => {
    redirects++;
    const response = await handleRequest(new Request(route.request().url()), {
      ROLLOUT_PHASE: "permanent",
    });
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: "",
    });
  });
  await page.route("https://www.deetnuts.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Redirect destination</title><p>Destination</p>",
    }),
  );
  await page.goto(
    "https://timekeeper.edbn.me/exams/jeemains/?session=2#revision",
  );
  expect(page.url()).toBe(`${origin}${path}/exams/jee-main?session=2#revision`);
  expect(redirects).toBe(1);
});

for (const surface of ["exams/jee-main", "study-map"])
  test(`${surface} is accessible in every theme`, async ({ page }) => {
    await page.goto(`${path}/${surface}`);
    await page
      .getByRole("heading", { name: "Live Study Map" })
      .first()
      .scrollIntoViewIfNeeded();
    await expect(page.locator(".tk-map-canvas")).toBeVisible();
    await expect(page.locator(".tk-map")).toHaveAttribute(
      "data-status",
      "Live",
    );
    // The study-map page keeps its theme choices in the navigation drawer.
    const menu = page.getByRole("button", {
      name: "Open TimeKeeper navigation",
    });
    if (surface === "study-map" && (await menu.isVisible())) await menu.click();
    for (const theme of ["Light", "Dark", "Ocean", "Valentine", "Cupcake"]) {
      await page
        .getByRole("button", { name: `${theme} theme`, exact: true })
        .filter({ visible: true })
        .click();
      const result = await new AxeBuilder({ page })
        .include(".timekeeper")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(
        result.violations.map(({ id, nodes }) => ({
          id,
          nodes: nodes.map(({ target, failureSummary }) => ({
            target,
            failureSummary,
          })),
        })),
      ).toEqual([]);
    }
  });
