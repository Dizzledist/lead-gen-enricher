import { BasicCrawler, Configuration, RequestList, Log, LogLevel } from '@crawlee/basic';
import robotsParser from 'robots-parser';
import { type ResearchPage, type WebsiteResult } from '@businessos/core';
import { extractResearch, termsRestricted, accessChallenge } from './research-extract';
import { ResearchHttp, researchUrl, type ResearchTransport } from './research-http';
import { SourceError } from './types';
import { createHash } from 'node:crypto';
import { classifyResearchFailure } from '@businessos/core';
import { renderResearchPage } from './research-render';
export type WebsiteOptions = {
  website: string;
  maxPages: number;
  signal: AbortSignal;
  cached?: ResearchPage[];
  transport?: ResearchTransport;
  beforeRequest?: (host: string) => Promise<void>;
  onPage?: (page: ResearchPage) => Promise<void>;
  allowRendering?: boolean;
  maxRetries?: number;
};
export async function researchWebsite(options: WebsiteOptions): Promise<WebsiteResult> {
  const root = researchUrl(options.website),
    transport = options.transport ?? new ResearchHttp(),
    pages: ResearchPage[] = [...(options.cached ?? [])];
  if (/(^|\.)(bbb\.org|facebook\.com|instagram\.com|linkedin\.com)$/i.test(root.hostname))
    throw new SourceError(
      'SOURCE_BLOCKED',
      'This profile/directory source requires an authorized API or licensed import. Public indexing does not authorize automated collection.',
    );
  const scopedUrl = (value: string, propose = true) => {
    try {
      return researchUrl(value, root.hostname);
    } catch (e) {
      if (propose && e instanceof SourceError && e.code === 'DOMAIN_RESTRICTED') {
        try {
          e.targetUrl = researchUrl(value).href;
        } catch {
          /* Unsafe destination remains blocked. */
        }
      }
      throw e;
    }
  };
  let requests = 0,
    fatal: unknown,
    limited = false;
  let lastPageResponse: { url: string; status: number } | null = null,
    renderAttempted = false;
  const queue = [{ url: root.href, depth: 0 }],
    seen = new Set<string>(),
    policies = new Map<string, ReturnType<typeof robotsParser>>();
  const snapshot = async (page: ResearchPage) => {
    const at = pages.findIndex((p) => p.url === page.url);
    if (at >= 0) pages[at] = page;
    else pages.push(page);
    await options.onPage?.(page);
  };
  const empty = (
    url: string,
    status: string,
    error: string | null,
    depth: number,
  ): ResearchPage => ({
    url,
    status,
    error,
    depth,
    title: '',
    retrievedAt: new Date().toISOString(),
    hash: '',
    claims: [],
    links: [],
    bytes: 0,
  });
  const fetchOne = async (url: string) => {
    options.signal.throwIfAborted();
    const target = scopedUrl(url);
    for (let attempt = 0; ; attempt++) {
      await options.beforeRequest?.(target.hostname);
      requests++;
      try {
        const response = await transport.get(target.href, options.signal);
        if (
          [429, 500, 502, 503, 504].includes(response.status) &&
          attempt < (options.maxRetries ?? 0)
        ) {
          await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
          continue;
        }
        return response;
      } catch (error) {
        if (
          !classifyResearchFailure(error).retryable ||
          attempt >= (options.maxRetries ?? 0) ||
          options.signal.aborted
        )
          throw error;
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
  };
  const policy = async (origin: string) => {
    if (policies.has(origin)) return policies.get(origin)!;
    const url = origin + '/robots.txt';
    let target = url,
      res = await fetchOne(target),
      hops = 0;
    while ([301, 302, 303, 307, 308].includes(res.status) && res.location && hops++ < 5) {
      target = scopedUrl(new URL(res.location, target).href).href;
      res = await fetchOne(target);
    }
    if (res.status !== 200 && ![404, 410].includes(res.status))
      throw new SourceError(
        'ROBOTS_UNAVAILABLE',
        `Robots access returned HTTP ${res.status}; research stopped.`,
      );
    const text = res.status === 200 ? res.body.toString('utf8') : '';
    const rules = robotsParser(url, text);
    policies.set(origin, rules);
    await snapshot({
      ...empty(url, 'policy', null, 0),
      title: 'robots.txt',
      hash: createHash('sha256').update(text).digest('hex'),
      policyText: text.slice(0, 100000),
      bytes: res.body.length,
      httpStatus: res.status,
      originalUrl: url,
      finalUrl: target,
      failureCategory: 'none',
      retryEligible: false,
    });
    return rules;
  };
  const get = async (value: string, depth: number) => {
    lastPageResponse = null;
    renderAttempted = false;
    let url = scopedUrl(value);
    for (let hops = 0; hops <= 5; hops++) {
      const rules = await policy(url.origin);
      if (
        ['BusinessOSResearch', 'ChatGPT-User', 'GPTBot'].some(
          (agent) => rules.isAllowed(url.href, agent) === false,
        )
      )
        throw new SourceError(
          'ROBOTS_RESTRICTED',
          'Published robots rules prohibit research of this URL.',
        );
      const delay = Math.max(
        ...['BusinessOSResearch', 'ChatGPT-User', 'GPTBot', '*'].map(
          (agent) => rules.getCrawlDelay(agent) ?? 0,
        ),
      );
      if (delay > 60)
        throw new SourceError(
          'CRAWL_DELAY_LIMIT',
          'Published crawl delay exceeds this bounded job window.',
        );
      if (delay > 0)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, delay * 1000);
          options.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(options.signal.reason);
            },
            { once: true },
          );
        });
      const res = await fetchOne(url.href);
      lastPageResponse = { url: url.href, status: res.status };
      if ([301, 302, 303, 307, 308].includes(res.status) && res.location) {
        url = scopedUrl(new URL(res.location, url).href);
        continue;
      }
      if (res.status !== 200)
        throw new SourceError(
          'HTTP_ERROR',
          `Website returned HTTP ${res.status}.`,
          [429, 500, 502, 503, 504].includes(res.status),
          res.status,
        );
      let html = res.body.toString('utf8');
      if (res.type.includes('application/pdf')) {
        const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const task = getDocument({
          data: new Uint8Array(res.body),
          useSystemFonts: false,
          disableFontFace: true,
        });
        const doc = await task.promise;
        try {
          if (doc.numPages > 15) throw new SourceError('PDF_LIMIT', 'PDF exceeds fifteen pages.');
          let text = '';
          for (let i = 1; i <= doc.numPages; i++) {
            options.signal.throwIfAborted();
            const content = await (await doc.getPage(i)).getTextContent();
            text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ') + '\n';
          }
          html =
            '<html><title>Public business PDF</title><body>' +
            text.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
            '</body></html>';
        } finally {
          await task.destroy();
        }
      } else if (!/text\/(html|plain)|application\/xhtml/i.test(res.type))
        throw new SourceError('CONTENT_TYPE', 'Unsupported research content type.');
      if (accessChallenge(html))
        throw new SourceError('ACCESS_RESTRICTED', 'Access challenge detected; research stopped.');
      let page = extractResearch(html, url.href, depth);
      if (
        !page.claims.length &&
        !page.links.length &&
        (page.identityText?.trim().length ?? 0) < 40 &&
        !/terms|privacy|conditions/i.test(url.pathname)
      ) {
        if (options.allowRendering) {
          renderAttempted = true;
          const rendered = await renderResearchPage(
            url.href,
            res,
            options.signal,
            async (target, isDocument) => {
              let next = scopedUrl(target, isDocument);
              for (let redirects = 0; redirects <= 5; redirects++) {
                const rules = await policy(next.origin);
                if (
                  ['BusinessOSResearch', 'ChatGPT-User', 'GPTBot'].some(
                    (agent) => rules.isAllowed(next.href, agent) === false,
                  )
                )
                  throw new SourceError(
                    'ROBOTS_RESTRICTED',
                    'Rendered resource is excluded by robots.',
                  );
                const response = await fetchOne(next.href);
                if ([301, 302, 303, 307, 308].includes(response.status) && response.location) {
                  next = scopedUrl(new URL(response.location, next).href, isDocument);
                  continue;
                }
                if (
                  response.type.includes('html') &&
                  accessChallenge(response.body.toString('utf8'))
                )
                  throw new SourceError(
                    'ACCESS_RESTRICTED',
                    'Rendered resource presented an access challenge.',
                  );
                return response;
              }
              throw new SourceError('REDIRECT_LIMIT', 'Rendered resource exceeded redirect limit.');
            },
          );
          researchUrl(rendered.url, root.hostname);
          html = rendered.html;
          page = extractResearch(html, rendered.url, depth);
          page.rendered = true;
          if (accessChallenge(html))
            throw new SourceError(
              'ACCESS_RESTRICTED',
              'Rendered page presented an access challenge.',
            );
        }
        if (
          !page.claims.length &&
          !page.links.length &&
          (page.identityText?.trim().length ?? 0) < 40
        )
          throw new SourceError(
            'INSUFFICIENT_HTML',
            'No usable public HTML; JavaScript rendering or manual review is required.',
          );
      }
      Object.assign(page, {
        originalUrl: value,
        finalUrl: url.href,
        httpStatus: res.status,
        failureCategory: 'none',
        retryEligible: false,
      });
      return { page, html };
    }
    throw new SourceError('REDIRECT_LIMIT', 'Redirect chain exceeds five hops.');
  };
  const config = new Configuration({ persistStorage: false, purgeOnStart: false });
  const crawler = new BasicCrawler(
    {
      requestList: await RequestList.open(null, [root.href]),
      maxConcurrency: 1,
      maxRequestRetries: 0,
      useSessionPool: false,
      requestHandlerTimeoutSecs: 600,
      log: new Log({ level: LogLevel.OFF }),
      requestHandler: async () => {
        try {
          let count = 0,
            termsChecked = false;
          while (queue.length) {
            options.signal.throwIfAborted();
            const next = queue.shift()!;
            if (seen.has(next.url)) continue;
            seen.add(next.url);
            if (count >= options.maxPages) {
              limited = true;
              queue.unshift(next);
              break;
            }
            count++;
            try {
              const cached = pages.find((p) => p.url === next.url && p.status === 'success'),
                result = cached ? { page: cached, html: '' } : await get(next.url, next.depth);
              if (!termsChecked) {
                termsChecked = true;
                const terms = result.page.links
                  .filter((link) => /terms|conditions/i.test(new URL(link).pathname))
                  .slice(0, 2);
                for (const link of terms) {
                  if (count >= options.maxPages) {
                    limited = true;
                    throw new SourceError(
                      'TERMS_UNREVIEWED',
                      'Page budget reached before access terms could be checked.',
                    );
                  }
                  count++;
                  const saved = pages.find((p) => p.url === link && p.status === 'success');
                  const term = saved ? { page: saved, html: saved.title } : await get(link, 1);
                  if (termsRestricted(term.html) || term.page.title === 'RESTRICTED TERMS') {
                    await snapshot({
                      ...term.page,
                      title: 'RESTRICTED TERMS',
                      status: 'restricted',
                      claims: [],
                    });
                    throw new SourceError(
                      'TERMS_RESTRICTED',
                      'Published terms restrict automated research.',
                    );
                  }
                  await snapshot(term.page);
                  seen.add(link);
                }
              }
              await snapshot(result.page);
              if (next.depth < 2)
                for (const link of result.page.links.sort(
                  (a, b) =>
                    Number(/contact|team|about|wholesale/i.test(b)) -
                    Number(/contact|team|about|wholesale/i.test(a)),
                ))
                  if (!seen.has(link) && queue.length < 100)
                    queue.push({ url: link, depth: next.depth + 1 });
            } catch (error) {
              if (options.signal.aborted) throw error;
              const message = error instanceof Error ? error.message : 'Research failed';
              const diagnostic = classifyResearchFailure(error),
                code = error instanceof SourceError ? error.code : diagnostic.code;
              await snapshot({
                ...empty(
                  next.url,
                  code.includes('RESTRICT') ? 'restricted' : 'failed',
                  `${code}: ${message}`,
                  next.depth,
                ),
                originalUrl: next.url,
                finalUrl: lastPageResponse?.url ?? null,
                httpStatus: diagnostic.status ?? lastPageResponse?.status ?? null,
                failureCategory: diagnostic.category,
                retryEligible: diagnostic.retryable,
                rendered: renderAttempted,
                ...(error instanceof SourceError && error.targetUrl
                  ? { proposedUrl: error.targetUrl }
                  : {}),
              });
              if (/TERMS_|ROBOTS_|BUDGET/.test(code)) {
                limited = true;
                break;
              }
            }
          }
        } catch (error) {
          fatal = error;
        }
      },
    },
    config,
  );
  await crawler.run();
  if (fatal) throw fatal;
  return { pages, requests, limited, remaining: queue.map((p) => p.url) };
}
