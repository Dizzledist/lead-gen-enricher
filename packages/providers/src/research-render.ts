import { SourceError } from './types';
import type { ResearchResponse } from './research-http';
import { researchUrl } from './research-http';
export async function renderResearchPage(
  url: string,
  initial: ResearchResponse,
  signal: AbortSignal,
  fetchPermitted: (url: string, isDocument?: boolean) => Promise<ResearchResponse>,
) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: true,
    env: Object.fromEntries(
      ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'LOCALAPPDATA', 'USERPROFILE', 'ProgramFiles', 'windir']
        .filter((key) => !!process.env[key])
        .map((key) => [key, process.env[key]!]),
    ),
    args: [
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-default-apps',
      '--disable-sync',
      '--disable-quic',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ],
  });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
  const close = () => {
    void browser.close();
  };
  deadline.addEventListener('abort', close, { once: true });
  try {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      acceptDownloads: false,
      permissions: [],
      ignoreHTTPSErrors: false,
      userAgent: 'BusinessOSResearch/0.4 (public contact research)',
    });
    await context.routeWebSocket('**/*', (ws) => ws.close());
    await context.addInitScript(() => {
      for (const key of [
        'RTCPeerConnection',
        'webkitRTCPeerConnection',
        'WebTransport',
        'Worker',
        'SharedWorker',
        'EventSource',
      ])
        Object.defineProperty(window, key, { value: undefined, configurable: false });
    });
    let seed = true,
      count = 0,
      fatal: unknown,
      mainUrl = url;
    await context.route('**/*', async (route) => {
      try {
        const request = route.request();
        if (
          request.method() !== 'GET' ||
          !['document', 'script', 'xhr', 'fetch'].includes(request.resourceType())
        ) {
          await route.abort();
          return;
        }
        if (++count > 12)
          throw new SourceError('RENDER_LIMIT', 'Rendered page exceeds twelve subrequests.');
        const target = researchUrl(request.url()),
          isDocument =
            request.resourceType() === 'document' && request.frame().parentFrame() === null;
        if (request.resourceType() === 'document' && !isDocument) {
          await route.abort();
          return;
        }
        if (
          !isDocument &&
          target.hostname.replace(/^www\./, '') !== new URL(url).hostname.replace(/^www\./, '')
        ) {
          await route.abort();
          return;
        }
        deadline.throwIfAborted();
        const response =
          seed && request.url() === url
            ? ((seed = false), initial)
            : await fetchPermitted(request.url(), isDocument);
        if (response.status !== 200)
          throw new SourceError(
            'HTTP_ERROR',
            `Rendered resource returned HTTP ${response.status}.`,
            false,
            response.status,
          );
        if (request.resourceType() === 'document') mainUrl = response.url;
        await route.fulfill({
          status: 200,
          body: response.body,
          contentType: response.type,
          headers: { 'cache-control': 'no-store' },
        });
      } catch (error) {
        if (!(
          route.request().resourceType() !== 'document' &&
          error instanceof SourceError &&
          error.code === 'DOMAIN_RESTRICTED'
        ))
          fatal = error;
        await route.abort().catch(() => {});
      }
    });
    const page = await context.newPage();
    context.on('page', (popup) => {
      if (popup !== page) void popup.close();
    });
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 10000 });
    } catch (error) {
      if (fatal) throw fatal;
      throw error;
    }
    await page
      .waitForFunction(
        () =>
          !!document.body &&
          (document.body.innerText.trim().length > 40 ||
            !!document.querySelector('a[href^="mailto:"]')),
        {},
        { timeout: 2500 },
      )
      .catch(() => {});
    deadline.throwIfAborted();
    if (fatal) throw fatal;
    const html = await page.content();
    if (Buffer.byteLength(html) > 2 * 1024 * 1024)
      throw new SourceError('RESPONSE_LIMIT', 'Rendered HTML exceeds 2 MB.');
    return { html, url: mainUrl, subrequests: count };
  } finally {
    deadline.removeEventListener('abort', close);
    await browser.close();
  }
}
