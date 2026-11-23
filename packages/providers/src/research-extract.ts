import { load } from 'cheerio';
import { createHash } from 'node:crypto';
import { ResearchClaim, type ResearchPage } from '@businessos/core';
import { normalizeEmail, normalizePhone } from './normalize';
const thirdParty =
  /(?:web(?:site)?\s*(?:design|develop|host)|powered by|shipping provider|privacy (?:software|provider)|accessibility (?:provider|support)|cookie (?:provider|consent)|shopify|godaddy|wix\.com|squarespace|userway|accessibe)/i;
const roles: Record<string, ResearchClaim['role']> = {
  owner: 'owner',
  'co-owner': 'owner',
  'co owner': 'owner',
  founder: 'owner',
  buyer: 'buyer',
  'purchasing manager': 'buyer',
  'general manager': 'manager',
  'store manager': 'manager',
  'business officer': 'officer',
  president: 'officer',
  director: 'officer',
  secretary: 'officer',
  treasurer: 'officer',
  manager: 'manager',
  'registered agent': 'registered_agent',
};
export function extractResearch(html: string, url: string, depth = 0): ResearchPage {
  const $ = load(html),
    title = $('title').text().trim().slice(0, 300),
    claims: ResearchClaim[] = [];
  // Public customer reviews are not company-published contact or role evidence.
  $(
    '[itemprop="review"], [itemtype$="/Review"], .ti-widget, .ti-review-item, .google-review, .wp-gr',
  ).remove();
  const base = {
    sourceUrl: url,
    title,
    retrievedAt: new Date().toISOString(),
    businessConfidence: 80,
    personConfidence: 0,
    contactConfidence: 0,
    person: null,
    role: 'unknown' as const,
  };
  const add = (
    kind: ResearchClaim['kind'],
    value: string,
    original: string,
    method: string,
    excerpt: string,
    person: string | null = null,
    role: ResearchClaim['role'] = 'unknown',
  ) => {
    const excluded =
      thirdParty.test(excerpt) ||
      /@(sentry\.io|shopify\.com|wix\.com|godaddy\.com|example\.com)$/i.test(value);
    const association = excluded
      ? 'third_party'
      : person
        ? 'person'
        : kind === 'email' &&
            !/^(info|contact|hello|sales|support|office|orders|admin|marketing|wholesale|store|customerservice|shop)[._-]?/i.test(
              value.split('@')[0],
            )
          ? 'unconfirmed'
          : 'business';
    claims.push(
      ResearchClaim.parse({
        ...base,
        kind,
        value,
        original,
        method,
        excerpt: excerpt.slice(0, 600),
        person,
        role,
        association,
        personConfidence: person ? 80 : 0,
        contactConfidence: person ? 80 : 0,
        roleConfidence: person && role !== 'unknown' ? (/\bfounder\b/i.test(excerpt) ? 60 : 80) : 0,
        ...(/\bfounder\b/i.test(excerpt)
          ? { classificationReason: 'A founder statement does not establish current ownership.' }
          : {}),
        emailBusinessConfidence:
          association === 'business' ? 80 : association === 'person' ? 75 : 35,
        roleDetail: /\bco[- ]owner\b/i.test(excerpt)
          ? 'co_owner'
          : /\bgeneral manager\b/i.test(excerpt)
            ? 'general_manager'
            : /\bstore manager\b/i.test(excerpt)
              ? 'store_manager'
              : /\bpurchasing manager\b/i.test(excerpt)
                ? 'purchasing_manager'
                : role === 'officer'
                  ? 'business_officer'
                  : role === 'registered_agent'
                    ? 'registered_agent'
                    : role === 'owner'
                      ? 'owner'
                      : role === 'buyer'
                        ? 'buyer'
                        : 'unknown',
      }),
    );
  };
  const walk = (data: unknown) => {
    if (Array.isArray(data)) {
      data.forEach(walk);
      return;
    }
    if (!data || typeof data !== 'object') return;
    const o = data as Record<string, unknown>,
      type = String(o['@type'] ?? ''),
      person = /^Person$/i.test(type) ? String(o.name ?? '') : null,
      role =
        Object.entries(roles).find(([r]) =>
          String(o.jobTitle ?? '')
            .toLowerCase()
            .includes(r),
        )?.[1] ?? 'unknown';
    if (/^(Review|Comment)$/i.test(type)) return;
    if (person && role !== 'unknown')
      add('person', person, person, 'json-ld', JSON.stringify(o).slice(0, 600), person, role);
    for (const kind of ['email', 'telephone'] as const)
      for (const v of [o[kind]].flat())
        if (typeof v === 'string') {
          const val = kind === 'email' ? normalizeEmail(v) : normalizePhone(v);
          if (val)
            add(
              kind === 'email' ? 'email' : 'phone',
              val,
              v,
              'json-ld',
              JSON.stringify(o).slice(0, 600),
              person,
              role,
            );
        }
    for (const v of Object.values(o)) if (typeof v === 'object') walk(v);
    for (const value of [o.sameAs].flat())
      if (typeof value === 'string' && /^https:\/\//.test(value))
        add('social', value, value, 'json-ld', JSON.stringify(o).slice(0, 600));
  };
  $('script[type="application/ld+json"]').each((_i, e) => {
    try {
      walk(JSON.parse($(e).text()));
    } catch {
      /* malformed publisher data is not evidence */
    }
  });
  $('script,style,noscript,svg').remove();
  $('a[href^="mailto:"]').each((_i, e) => {
    const original = $(e).attr('href')!.slice(7).split('?')[0];
    for (const part of original.split(/[;,]/)) {
      let decoded = part;
      try {
        decoded = decodeURIComponent(part);
      } catch {
        /* malformed publisher encoding */
      }
      const email = normalizeEmail(decoded);
      if (email) add('email', email, part, 'mailto', $(e).parent().text().trim());
    }
  });
  $('a[href^="tel:"]').each((_i, e) => {
    const original = $(e).attr('href')!.slice(4),
      phone = normalizePhone(original);
    if (phone) add('phone', phone, original, 'tel', $(e).parent().text().trim());
  });
  const text = $('body')
    .clone()
    .find('p,div,a,li,h1,h2,h3,span,td,br')
    .append(' ')
    .end()
    .text()
    .replace(/\s+/g, ' ');
  for (const match of text.matchAll(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
    const email = normalizeEmail(match[0]);
    if (email)
      add(
        'email',
        email,
        match[0],
        'visible-text',
        text.slice(Math.max(0, match.index! - 100), match.index! + match[0].length + 100),
      );
  }
  // Only explicit named-role statements. Never infer owners from email local-parts.
  for (const match of text.matchAll(
    /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g,
  )) {
    const phone = normalizePhone(match[0]);
    if (phone)
      add(
        'phone',
        phone,
        match[0],
        'visible-text',
        text.slice(Math.max(0, match.index! - 60), match.index! + match[0].length + 60),
      );
  }
  const rolePatterns = [
    {
      expression:
        /\b([A-Z][a-z'-]+(?: [A-Z][a-z'-]+){1,2})\s*[,|:??-]\s*(Co[- ](?:Owner|owner)|Owner|Founder|Purchasing Manager|Buyer|General Manager|Store Manager|Manager|Business Officer|President|Director|Secretary|Treasurer|Registered Agent)\b/g,
      name: 1,
      role: 2,
    },
    {
      expression:
        /\b(Co[- ](?:Owner|owner)|Owner|Founder|Purchasing Manager|Buyer|General Manager|Store Manager|Business Officer|President|Director|Secretary|Treasurer|Registered Agent)\s*:\s*([A-Z][a-z'-]+(?: [A-Z][a-z'-]+){1,2})\b/g,
      name: 2,
      role: 1,
    },
    {
      expression:
        /\b(owned(?: and operated)? by|owner is|general manager is|store manager is|purchasing manager is|buyer is)\s+([A-Z][a-z'-]+(?: [A-Z][a-z'-]+){1,2})\b/g,
      name: 2,
      role: 1,
    },
    {
      expression:
        /\b([A-Z][a-z'-]+(?: [A-Z][a-z'-]+){1,2}) is (?:the |a )?(co-owner|co owner|owner|founder|general manager|store manager|purchasing manager|buyer|business officer)\b/g,
      name: 1,
      role: 2,
    },
  ];
  for (const pattern of rolePatterns)
    for (const match of text.matchAll(pattern.expression)) {
      const prefix = text.slice(Math.max(0, match.index! - 45), match.index),
        suffix = text.slice(match.index! + match[0].length, match.index! + match[0].length + 25);
      if (
        /(?:not|formerly|former|previously|previous|retired|used to be|ex[- ])\s*(?:[-:]\s*)?$/i.test(
          prefix,
        ) ||
        /^\s*\((?:former|retired|previous)/i.test(suffix)
      )
        continue;
      const label = match[pattern.role].toLowerCase().replace(/ is$/, '');
      const role = /^owned.*by$/.test(label) ? 'owner' : roles[label];
      if (role)
        add(
          'person',
          match[pattern.name],
          match[0],
          'explicit-role-statement',
          match[0],
          match[pattern.name],
          role,
        );
    }
  const links: string[] = [];
  $('a[href]').each((_i, e) => {
    try {
      const target = new URL($(e).attr('href')!, url);
      target.hash = '';
      if (!['https:', 'http:'].includes(target.protocol)) return;
      if (
        /(^|\.)(facebook\.com|instagram\.com|linkedin\.com|x\.com|tiktok\.com|youtube\.com)$/i.test(
          target.hostname,
        )
      )
        add('social', target.href, target.href, 'link', $(e).text());
      else if (
        target.hostname.replace(/^www\./, '') === new URL(url).hostname.replace(/^www\./, '') &&
        /contact|about|team|location|wholesale|partner|privacy|terms|\.pdf$/i.test(
          target.pathname + ' ' + $(e).text(),
        )
      )
        links.push(target.href);
    } catch {
      /* invalid publisher URL */
    }
  });
  $('form').each((_i, e) => {
    if (/contact|message|email/i.test($(e).text() + ' ' + $(e).attr('id')))
      add('contact_form', url, url, 'form', 'Public contact form; never submitted.');
  });
  return {
    url,
    title,
    status: 'success',
    error: null,
    retrievedAt: base.retrievedAt,
    hash: createHash('sha256').update(html).digest('hex'),
    claims: [
      ...new Map(
        claims.map((c) => [[c.kind, c.value, c.person, c.role, c.association].join('|'), c]),
      ).values(),
    ].slice(0, 500),
    links: [...new Set(links)].slice(0, 100),
    depth,
    bytes: Buffer.byteLength(html),
    identityText: text.slice(0, 12000),
  };
}
export function termsRestricted(text: string) {
  return /(?:may not|must not|prohibit(?:ed|s)?|not (?:allowed|permitted)|do not|unauthori[sz]ed)[^.\n]{0,180}(?:scrap|crawl|automat(?:ed|ic)|data min|robot)|(?:scrap|crawl|automat(?:ed|ic)|data min|robot)[^.\n]{0,180}(?:prohibit|not (?:allowed|permitted)|forbidden)/i.test(
    load(text).text(),
  );
}
export function accessChallenge(html: string) {
  const $ = load(html);
  $('script,style,noscript').remove();
  const text = $('body').text().replace(/\s+/g, ' ').trim(),
    title = $('title').text();
  // A public contact form mentioning reCAPTCHA is not an access challenge.
  return (
    /verify (?:that )?you are human|checking your browser|complete (?:the |this )?(?:security check|captcha)|access denied|unusual traffic|enable javascript and cookies to continue|verify your age|confirm (?:that )?you are (?:at least )?(?:18|21)|sign in to continue|log in to (?:view|continue)|subscribe to (?:read|continue)/i.test(
      text,
    ) || /^\s*(just a moment|attention required|access denied|are you (?:a )?human)/i.test(title)
  );
}
export function evaluateWebsiteClaims(claims: ResearchClaim[], isExample: boolean) {
  return claims.map((claim) => {
    if (isExample || claim.kind !== 'email' || claim.association === 'third_party') return claim;
    const domain = claim.value.split('@')[1]?.toLowerCase(),
      host = new URL(claim.sourceUrl).hostname.replace(/^www\./, '');
    const webmail =
      /^(gmail|googlemail|yahoo|outlook|hotmail|aol|icloud|protonmail|proton)\.(com|me)$/i.test(
        domain ?? '',
      );
    if (
      domain &&
      (domain === host || domain.endsWith('.' + host) || host.endsWith('.' + domain) || webmail)
    )
      return claim;
    return ResearchClaim.parse({
      ...claim,
      association: claim.person && claim.association === 'person' ? 'person' : 'unconfirmed',
      emailBusinessConfidence: 35,
      classificationReason:
        'Published on the business website, but the email domain differs. Business association requires corroboration.',
    });
  });
}
