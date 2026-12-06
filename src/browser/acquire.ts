import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, CDPSession, Page, Response, Route } from 'playwright';
import type { Limits, ScreenshotMode, Viewport } from '../config.ts';
import { MimicError } from '../errors.ts';
import {
  CollectorResultSchema,
  type CollectorOptions,
  type Capture,
  type CollectorResult,
  type RawCapture,
} from '../schemas/raw.ts';
import { sanitizeText } from '../utils/sanitize.ts';
import { SCHEMA_VERSION } from '../version.ts';
import { collectPage } from './collector.ts';
import { probeStates } from './states.ts';
import { loadPlaywright, setupCommands, type PlaywrightModule } from './playwright.ts';
import { startPolicyProxy, type PolicyProxy } from './proxy.ts';
import {
  createRequestGuard,
  validateTargetUrl,
  type PolicyOptions,
  type ValidatedTarget,
} from './url-policy.ts';

export interface AcquireOptions {
  urls: string[];
  viewports: Viewport[];
  screenshotMode: ScreenshotMode;
  /** Directory for screenshots; `null` disables writing them. */
  screenshotDir: string | null;
  limits: Limits;
  allowPrivate: boolean;
  /** Capture an additional dark rendering when stylesheets declare `prefers-color-scheme: dark`. */
  /** `class` renders a declared class-based dark theme by toggling it on `<html>` (opt-in). */
  darkMode: 'auto' | 'never' | 'always' | 'class';
  /**
   * Opt-in: measure hover, focus-visible and active styles of buttons, links and inputs on the
   * primary viewport by forcing the pseudo-classes through the DevTools protocol. No input events
   * are dispatched, so page scripts never see a hover, focus or click.
   */
  probeStates?: boolean;
  resolver?: PolicyOptions['resolver'];
  /** Inject a Playwright module (tests). */
  playwright?: PlaywrightModule;
  log?: (message: string) => void;
}

export interface AcquireResult {
  raw: RawCapture;
  screenshots: { page: number; viewport: string; colorScheme: 'light' | 'dark'; path: string }[];
}

const BLOCKED_RESOURCE_TYPES = new Set(['media']);

/** Caps for cross-origin stylesheet text kept in memory per page load (never written). */
const MAX_EXTERNAL_SHEETS = 40;
const MAX_EXTERNAL_SHEET_BYTES = 2_000_000;
const MAX_EXTERNAL_SHEETS_TOTAL_BYTES = 8_000_000;

type ExternalSheet = NonNullable<CollectorOptions['externalSheets']>[number];

/**
 * Keep the bodies of cross-origin stylesheets the page loads. The browser downloaded them
 * through the policy proxy and request guard already, so this opens no new network path; it only
 * reads responses the CSSOM hides from scripts because of CORS. Text stays in memory and is
 * handed to the collector, which parses it in a detached stylesheet. URLs and text are never
 * persisted.
 *
 * Sizes are tracked while the body streams (DevTools `Network.dataReceived`, decoded bytes), so
 * an oversized sheet is dropped before its body is ever copied into this process. Must be called
 * before navigation. The returned `collect` waits at most `waitMs` for bodies that finished
 * downloading and ignores sheets still in flight, then detaches.
 */
export async function captureExternalSheets(
  page: Page,
): Promise<(waitMs?: number) => Promise<ExternalSheet[]>> {
  const cdp = await page.context().newCDPSession(page);
  const tracked = new Map<string, { urls: string[]; bytes: number; ok: boolean }>();
  const pending: Promise<void>[] = [];
  const sheets: ExternalSheet[] = [];
  let total = 0;
  let open = true;

  cdp.on('Network.requestWillBeSent', (e) => {
    if (e.type !== 'Stylesheet') return;
    const known = tracked.get(e.requestId);
    // Redirects reuse the request id; `CSSStyleSheet.href` is the URL before redirects, so every
    // hop of the chain is kept.
    if (known) known.urls.push(e.request.url);
    else if (tracked.size < MAX_EXTERNAL_SHEETS * 4) {
      tracked.set(e.requestId, { urls: [e.request.url], bytes: 0, ok: false });
    }
  });
  cdp.on('Network.responseReceived', (e) => {
    const t = tracked.get(e.requestId);
    if (!t) return;
    let crossOrigin = false;
    try {
      crossOrigin = new URL(e.response.url).origin !== new URL(page.url()).origin;
    } catch {
      // Unparseable URL: not recovered.
    }
    const length = Number(
      e.response.headers['content-length'] ?? e.response.headers['Content-Length'],
    );
    if (
      e.response.status !== 200 ||
      !crossOrigin ||
      !/\btext\/css\b/i.test(e.response.mimeType) ||
      (Number.isFinite(length) && length > MAX_EXTERNAL_SHEET_BYTES)
    ) {
      tracked.delete(e.requestId);
      return;
    }
    t.ok = true;
  });
  cdp.on('Network.dataReceived', (e) => {
    const t = tracked.get(e.requestId);
    if (!t) return;
    t.bytes += e.dataLength;
    if (t.bytes > MAX_EXTERNAL_SHEET_BYTES) tracked.delete(e.requestId);
  });
  cdp.on('Network.loadingFailed', (e) => tracked.delete(e.requestId));
  cdp.on('Network.loadingFinished', (e) => {
    const t = tracked.get(e.requestId);
    tracked.delete(e.requestId);
    if (!t?.ok || !open || pending.length >= MAX_EXTERNAL_SHEETS) return;
    if (t.bytes + total > MAX_EXTERNAL_SHEETS_TOTAL_BYTES) return;
    total += t.bytes;
    pending.push(
      cdp
        .send('Network.getResponseBody', { requestId: e.requestId })
        .then(({ body, base64Encoded }) => {
          const text = base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
          // Second check in case the browser reported no progress events (e.g. a cache hit).
          if (Buffer.byteLength(text) > MAX_EXTERNAL_SHEET_BYTES) return;
          for (const href of t.urls) sheets.push({ href, text });
        })
        .catch(() => undefined),
    );
  });
  await cdp.send('Network.enable');

  return async (waitMs = 2000) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(pending),
      new Promise((done) => (timer = setTimeout(done, waitMs))),
    ]);
    clearTimeout(timer);
    open = false;
    const ready = [...sheets];
    await cdp.detach().catch(() => undefined);
    return ready;
  };
}

/** Screenshot file name: page 1 → `desktop.png`, page 2 → `page-2-desktop.png`. */
export function screenshotName(
  pageIndex: number,
  viewport: string,
  scheme: 'light' | 'dark',
): string {
  const prefix = pageIndex === 0 ? '' : `page-${pageIndex + 1}-`;
  const suffix = scheme === 'dark' ? '-dark' : '';
  return `${prefix}${viewport}${suffix}.png`;
}

/**
 * Layer 1: visit each URL at each viewport in an isolated context, capture screenshots and run
 * the collector. Raw results are returned; nothing is interpreted here.
 */
export async function acquire(options: AcquireOptions): Promise<AcquireResult> {
  const { limits } = options;
  const log = options.log ?? (() => undefined);
  if (options.urls.length === 0) throw new MimicError('INVALID_ARGUMENT', 'No URL given.');
  if (options.urls.length > limits.maxPages) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      `Too many URLs (${options.urls.length}); the limit is ${limits.maxPages}.`,
      'Raise --max-pages (at most 10) or run separate analyses.',
    );
  }

  const policy: PolicyOptions = { allowPrivate: options.allowPrivate };
  if (options.resolver) policy.resolver = options.resolver;
  const targets: ValidatedTarget[] = [];
  for (const u of options.urls) targets.push(await validateTargetUrl(u, policy));
  const origin = targets[0]?.url.origin;
  if (targets.some((t) => t.url.origin !== origin)) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      'All URLs in one analysis must share the same origin.',
      'Analyse each site separately. Blending multiple references is planned.',
    );
  }

  const pw = options.playwright ?? (await loadPlaywright()).module;
  const deadline = Date.now() + limits.totalTimeoutMs;
  const warnings: string[] = [];
  const screenshots: AcquireResult['screenshots'] = [];
  let blockedRequests = 0;
  const blockedHosts = new Set<string>();

  // Every browser connection (redirect hops included) goes through the policy proxy.
  const proxy: PolicyProxy = await startPolicyProxy({
    ...policy,
    allowLoopback: targets.every((t) => t.isLoopback),
  });
  let browser: Browser;
  try {
    browser = await pw.chromium.launch({
      // Full Chromium in new headless mode, not the headless shell: on Linux the shell sends
      // trusted pointerover/mouseover/mouseenter at (0, 0) after every navigation, so the
      // top-left element (often the logo or a skip link) was captured in its :hover state.
      // `playwright install chromium` installs both builds.
      channel: 'chromium',
      headless: true,
      timeout: limits.navigationTimeoutMs,
      proxy: { server: proxy.server, bypass: '<-loopback>' },
      args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic'],
    });
  } catch (error) {
    await proxy.close();
    const message = error instanceof Error ? error.message : String(error);
    if (/Executable doesn't exist|playwright install/i.test(message)) {
      throw new MimicError(
        'BROWSER_MISSING',
        'Chromium for Playwright is not installed.',
        `Run: ${setupCommands()[1] ?? 'npx playwright install chromium'}`,
        { cause: error },
      );
    }
    throw new MimicError('NAVIGATION_FAILED', `Could not launch Chromium: ${message}`, undefined, {
      cause: error,
    });
  }

  const budget = setTimeout(() => {
    void browser.close();
  }, limits.totalTimeoutMs);

  const pages: RawCapture['pages'] = [];
  try {
    for (const [pageIndex, target] of targets.entries()) {
      const guard = createRequestGuard(target, policy);
      const captures: Capture[] = [];
      let finalUrl = target.url.href;
      let status: number | null = null;

      for (const viewport of options.viewports) {
        if (Date.now() > deadline) throw budgetError(limits);
        log(
          `Capturing ${target.url.href} @ ${viewport.name} (${viewport.width}×${viewport.height})`,
        );
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
          isMobile: viewport.isMobile,
          hasTouch: viewport.isMobile,
          serviceWorkers: 'block',
          acceptDownloads: false,
          colorScheme: 'light',
          javaScriptEnabled: true,
          locale: 'en-US',
          permissions: [],
        });
        try {
          let requestCount = 0;
          await context.route('**/*', async (route: Route) => {
            const request = route.request();
            requestCount++;
            if (
              requestCount > limits.maxRequests ||
              BLOCKED_RESOURCE_TYPES.has(request.resourceType())
            ) {
              await route.abort('blockedbyclient').catch(() => undefined);
              return;
            }
            const decision = await guard(request.url());
            if (!decision.allowed) {
              blockedRequests++;
              try {
                blockedHosts.add(new URL(request.url()).host);
              } catch {
                /* ignore */
              }
              await route.abort('blockedbyclient').catch(() => undefined);
              return;
            }
            await route.continue().catch(() => undefined);
          });
          await context.routeWebSocket(/.*/, (ws) => {
            void ws.close();
          });
          context.on('page', (p) => {
            // Popups are never needed; only the first page is kept.
            if (context.pages().length > 1) void p.close();
          });

          const page = await context.newPage();
          page.on('dialog', (d) => void d.dismiss().catch(() => undefined));
          const externalSheets = await captureExternalSheets(page);
          page.setDefaultTimeout(limits.navigationTimeoutMs);

          const response = await navigate(page, target.url.href, limits, proxy);
          status = response?.status() ?? null;
          finalUrl = page.url();
          await verifyRedirects(response, finalUrl, guard);
          const proxyBlock = response?.headers()['x-mimic-blocked'];
          if (proxyBlock) {
            throw new MimicError(
              'URL_BLOCKED',
              `The page redirected to a blocked destination (${sanitizeText(proxyBlock, 120)}).`,
              'Mimic Design does not follow redirects into private networks.',
            );
          }
          if (status !== null && status >= 400) {
            throw new MimicError(
              'HTTP_ERROR',
              `${target.url.href} responded with HTTP ${status}.`,
              status === 401 || status === 403 || status === 429
                ? 'The site restricts access. Mimic Design does not bypass authentication or bot protection; use screenshots instead.'
                : 'Check the URL. Error pages are not analysed.',
            );
          }
          await settle(page, limits);

          const shots: Capture['screenshot'][] = [];
          const shotPath = await takeScreenshot(
            page,
            options,
            pageIndex,
            viewport,
            'light',
            screenshots,
          );
          shots.push(shotPath);
          const sheets = await externalSheets();
          const isPrimary = viewport === primaryOf(options.viewports);
          const data = await runCollector(
            page,
            limits,
            warnings,
            viewport.name,
            sheets,
            isPrimary && options.probeStates === true,
          );
          captures.push({ viewport, colorScheme: 'light', screenshot: shotPath, data });

          const wantDark =
            isPrimary &&
            (options.darkMode === 'always' ||
              (options.darkMode === 'auto' && data.stylesheets.prefersDark));
          const hasClassDark =
            data.stylesheets.classDarkRules > 0 ||
            data.customProperties.some((p) => p.scope === 'class-dark');
          if (isPrimary && options.darkMode === 'class') {
            if (!hasClassDark) {
              warnings.push(
                'No class-based dark theme was declared in the readable stylesheets, so --dark class captured nothing.',
              );
            } else {
              if (Date.now() > deadline) throw budgetError(limits);
              await evaluateInIsolatedWorld(page, ENABLE_DARK_CLASSES);
              await page.waitForTimeout(250);
              const darkShot = await takeScreenshot(
                page,
                options,
                pageIndex,
                viewport,
                'dark',
                screenshots,
              );
              const darkData = await runCollector(
                page,
                limits,
                warnings,
                `${viewport.name}-dark`,
                sheets,
              );
              captures.push({
                viewport,
                colorScheme: 'dark',
                themeTrigger: 'class',
                screenshot: darkShot,
                data: darkData,
              });
            }
          }
          if (wantDark) {
            if (Date.now() > deadline) throw budgetError(limits);
            await page.emulateMedia({ colorScheme: 'dark' });
            await page.waitForTimeout(250);
            const darkShot = await takeScreenshot(
              page,
              options,
              pageIndex,
              viewport,
              'dark',
              screenshots,
            );
            const darkData = await runCollector(
              page,
              limits,
              warnings,
              `${viewport.name}-dark`,
              sheets,
            );
            captures.push({ viewport, colorScheme: 'dark', screenshot: darkShot, data: darkData });
          }
        } finally {
          await context.close().catch(() => undefined);
        }
      }
      pages.push({ requestedUrl: target.url.href, finalUrl, status, captures });
    }
  } catch (error) {
    if (Date.now() > deadline && !(error instanceof MimicError)) throw budgetError(limits);
    throw error;
  } finally {
    clearTimeout(budget);
    await browser.close().catch(() => undefined);
    await proxy.close();
  }

  for (const b of proxy.blocked) blockedHosts.add(b.host);
  blockedRequests += proxy.blocked.length;
  if (blockedRequests > 0) {
    warnings.push(
      `${blockedRequests} request(s) were blocked by the network policy (hosts: ${[...blockedHosts]
        .slice(0, 5)
        .map((h) => sanitizeText(h, 80))
        .join(', ')}${blockedHosts.size > 5 ? ', …' : ''}).`,
    );
  }

  return {
    raw: {
      schemaVersion: SCHEMA_VERSION,
      acquisition: 'playwright',
      createdAt: new Date().toISOString(),
      pages,
      blockedRequests,
      warnings,
    },
    screenshots,
  };
}

function primaryOf(viewports: Viewport[]): Viewport | undefined {
  return (
    viewports.find((v) => v.name === 'desktop') ??
    [...viewports].sort((a, b) => b.width - a.width)[0]
  );
}

function budgetError(limits: Limits): MimicError {
  return new MimicError(
    'BUDGET_EXCEEDED',
    `The analysis exceeded its time budget of ${Math.round(limits.totalTimeoutMs / 1000)} s.`,
    'Use fewer viewports or pages, or raise --total-timeout.',
  );
}

async function navigate(
  page: Page,
  url: string,
  limits: Limits,
  proxy: PolicyProxy,
): Promise<Response | null> {
  const blockedBefore = proxy.blocked.length;
  try {
    return await page.goto(url, { waitUntil: 'load', timeout: limits.navigationTimeoutMs });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      /ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY/i.test(message) &&
      proxy.blocked.length > blockedBefore
    ) {
      throw new MimicError(
        'URL_BLOCKED',
        `Navigation to ${url} was blocked by the network policy (${proxy.blocked.at(-1)?.reason ?? 'blocked'}).`,
        'Mimic Design does not follow redirects into private networks.',
        { cause: error },
      );
    }
    if (/Download is starting/i.test(message)) {
      throw new MimicError(
        'DOWNLOAD_BLOCKED',
        `${url} triggers a file download instead of rendering a page.`,
        'Pass the URL of an HTML page.',
        { cause: error },
      );
    }
    if (/Timeout/i.test(message)) {
      throw new MimicError(
        'NAVIGATION_TIMEOUT',
        `Loading ${url} took longer than ${limits.navigationTimeoutMs} ms.`,
        'Raise --timeout, or check that the site is reachable.',
        { cause: error },
      );
    }
    if (/ERR_BLOCKED_BY_CLIENT/i.test(message)) {
      throw new MimicError(
        'URL_BLOCKED',
        `Navigation to ${url} was blocked by the network policy (for example a redirect to an internal address).`,
        'Mimic Design does not follow redirects into private networks.',
        { cause: error },
      );
    }
    throw new MimicError(
      'NAVIGATION_FAILED',
      `Could not load ${url}: ${sanitizeText(message.split('\n')[0] ?? message, 200)}`,
      undefined,
      { cause: error },
    );
  }
}

async function verifyRedirects(
  response: Response | null,
  finalUrl: string,
  guard: (url: string) => Promise<{ allowed: boolean; reason: string }>,
): Promise<void> {
  const chain: string[] = [finalUrl];
  let request = response?.request() ?? null;
  while (request) {
    chain.push(request.url());
    request = request.redirectedFrom();
  }
  for (const hop of chain) {
    const decision = await guard(hop);
    if (!decision.allowed) {
      throw new MimicError(
        'URL_BLOCKED',
        `The page redirected to a blocked destination (${decision.reason}).`,
        'Mimic Design does not follow redirects into private networks.',
      );
    }
  }
}

async function settle(page: Page, limits: Limits): Promise<void> {
  if (limits.networkIdleTimeoutMs > 0) {
    await page
      .waitForLoadState('networkidle', { timeout: limits.networkIdleTimeoutMs })
      .catch(() => undefined);
  }
  await Promise.race([
    page.evaluate(async () => {
      await document.fonts.ready;
    }),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]).catch(() => undefined);
}

async function takeScreenshot(
  page: Page,
  options: AcquireOptions,
  pageIndex: number,
  viewport: Viewport,
  scheme: 'light' | 'dark',
  screenshots: AcquireResult['screenshots'],
): Promise<string | null> {
  if (options.screenshotMode === 'none' || options.screenshotDir === null) return null;
  await mkdir(options.screenshotDir, { recursive: true });
  const name = screenshotName(pageIndex, viewport.name, scheme);
  const path = join(options.screenshotDir, name);
  const full = options.screenshotMode === 'full';
  let clip: { x: number; y: number; width: number; height: number } | undefined;
  if (full) {
    const height = await page.evaluate(() =>
      Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
    );
    if (height > options.limits.maxFullPageHeight) {
      clip = { x: 0, y: 0, width: viewport.width, height: options.limits.maxFullPageHeight };
    }
  }
  await page.screenshot({
    path,
    fullPage: full,
    animations: 'disabled',
    caret: 'hide',
    timeout: options.limits.navigationTimeoutMs,
    ...(clip ? { clip } : {}),
  });
  screenshots.push({
    page: pageIndex,
    viewport: viewport.name,
    colorScheme: scheme,
    path: `screenshots/${name}`,
  });
  return `screenshots/${name}`;
}

/**
 * The only page change Mimic makes, and only with `--dark class`: the conventional dark-theme
 * class and attributes are set on `<html>` so the declared theme can be measured as rendered.
 * Fixed script, no page-derived values; nothing is clicked, typed or submitted.
 */
const ENABLE_DARK_CLASSES = `(() => {
  const root = document.documentElement;
  root.classList.add('dark', 'theme-dark');
  for (const name of ['data-theme', 'data-mode', 'data-color-scheme', 'data-bs-theme']) {
    root.setAttribute(name, 'dark');
  }
})()`;

/**
 * A CDP isolated world shares the DOM with the page but not its JavaScript globals, so page
 * scripts cannot tamper with getComputedStyle, CSSOM prototypes or JSON to inject content into
 * the measurements, and cannot see what Mimic keeps on `globalThis` there.
 */
async function createIsolatedWorld(cdp: CDPSession): Promise<number> {
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id,
    worldName: 'mimic-design-collector',
    grantUniveralAccess: false,
  });
  return executionContextId;
}

async function evaluateIn(
  cdp: CDPSession,
  contextId: number,
  expression: string,
): Promise<unknown> {
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    expression,
    contextId,
    returnByValue: true,
    awaitPromise: false,
  });
  if (exceptionDetails) {
    throw new MimicError(
      'NAVIGATION_FAILED',
      `The collector failed in the page: ${sanitizeText(exceptionDetails.exception?.description ?? exceptionDetails.text, 200)}`,
    );
  }
  return result.value as unknown;
}

async function evaluateInIsolatedWorld(page: Page, expression: string): Promise<unknown> {
  const cdp = await page.context().newCDPSession(page);
  try {
    return await evaluateIn(cdp, await createIsolatedWorld(cdp), expression);
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/** Global (isolated world only) holding the collector's captured elements while probing. */
const PROBE_HANDLE = '__mimicDesignProbe';

async function runCollector(
  page: Page,
  limits: Limits,
  warnings: string[],
  label: string,
  externalSheets: ExternalSheet[],
  probe = false,
): Promise<CollectorResult> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const contextId = await createIsolatedWorld(cdp);
    const options: CollectorOptions = {
      maxElements: limits.maxElements,
      maxStyleRules: limits.maxStyleRules,
      maxCustomProperties: limits.maxCustomProperties,
      externalSheets,
    };
    if (probe) options.exposeElements = PROBE_HANDLE;
    const result = await evaluateIn(
      cdp,
      contextId,
      `(${collectPage.toString()})(${JSON.stringify(options)})`,
    );
    const data = validateCapture(result, limits, warnings, label);
    if (!probe) return data;
    try {
      const { rules: probed, skipped } = await probeStates(cdp, contextId, data);
      if (skipped > 0) {
        warnings.push(
          `${label}: --probe-states stopped after its time budget; ${skipped} element style(s) were not probed.`,
        );
      }
      if (probed.length === 0) {
        warnings.push(`${label}: --probe-states found no hover, focus or active style changes.`);
      }
      return { ...data, stateRules: [...data.stateRules, ...probed].slice(0, 500) };
    } catch (error) {
      // Best effort: a failed probe leaves the capture as collected.
      warnings.push(
        `${label}: state probing failed (${sanitizeText(error instanceof Error ? error.message : String(error), 160)}).`,
      );
      return data;
    } finally {
      await evaluateIn(cdp, contextId, `delete globalThis.${PROBE_HANDLE}`).catch(() => undefined);
    }
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

function validateCapture(
  result: unknown,
  limits: Limits,
  warnings: string[],
  label: string,
): CollectorResult {
  const parsed = CollectorResultSchema.safeParse(result);
  if (!parsed.success) {
    throw new MimicError(
      'NAVIGATION_FAILED',
      `Collector output failed validation (${label}): ${parsed.error.issues[0]?.message ?? 'invalid'}.`,
    );
  }
  const data = parsed.data;
  if (data.totals.truncated) {
    warnings.push(
      `${label}: ${data.totals.visible} visible elements, only the ${data.totals.captured} most relevant were analysed (--max-elements).`,
    );
  }
  if (data.stylesheets.inaccessible > 0) {
    warnings.push(
      `${label}: ${data.stylesheets.inaccessible} cross-origin stylesheet(s) could not be read; custom properties, media queries and state rules from them are missing.`,
    );
  }
  if (data.stylesheets.truncated) {
    warnings.push(`${label}: stylesheet scan stopped at ${limits.maxStyleRules} rules.`);
  }
  return enforceByteCap(data, limits.maxRawBytes, warnings, label);
}

/** Drop trailing elements until the serialized capture fits the byte cap. */
export function enforceByteCap(
  data: CollectorResult,
  maxBytes: number,
  warnings: string[],
  label: string,
): CollectorResult {
  const size = Buffer.byteLength(JSON.stringify(data));
  if (size <= maxBytes) return data;
  const elements = [...data.elements];
  const ratio = maxBytes / size;
  elements.length = Math.max(1, Math.floor(elements.length * ratio * 0.9));
  const trimmed = {
    ...data,
    elements,
    totals: { ...data.totals, captured: elements.length, truncated: true },
  };
  warnings.push(
    `${label}: raw capture exceeded ${maxBytes} bytes; trimmed to ${elements.length} elements.`,
  );
  return trimmed;
}
