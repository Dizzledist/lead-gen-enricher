import { resolveMx } from 'node:dns/promises';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
export type EmailCheck = {
  syntax: 'valid' | 'invalid';
  domain: 'mx_present' | 'null_mx' | 'no_mx' | 'dns_error' | 'not_checked';
  deliverability: 'unknown' | 'invalid';
  checkedAt: string;
  reason: string;
};
export async function verifyEmail(
  email: string,
  signal: AbortSignal,
  resolver: typeof resolveMx = resolveMx,
): Promise<EmailCheck> {
  const checkedAt = new Date().toISOString();
  if (
    email.length > 254 ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(email)
  )
    return {
      syntax: 'invalid',
      domain: 'not_checked',
      deliverability: 'invalid',
      checkedAt,
      reason: 'Invalid syntax.',
    };
  if (/\.(example|test|invalid)$/i.test(email))
    return {
      syntax: 'valid',
      domain: 'not_checked',
      deliverability: 'unknown',
      checkedAt,
      reason: 'Reserved example domain; no DNS request.',
    };
  const combined = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  try {
    combined.throwIfAborted();
    const records = await Promise.race([
      resolver(email.split('@')[1]),
      new Promise<never>((_, reject) =>
        combined.addEventListener('abort', () => reject(combined.reason), { once: true }),
      ),
    ]);
    const nullMx = records.some((r) => !r.exchange || r.exchange === '.'),
      present = records.some((r) => !!r.exchange && r.exchange !== '.');
    return {
      syntax: 'valid',
      domain: nullMx ? 'null_mx' : present ? 'mx_present' : 'no_mx',
      deliverability: nullMx ? 'invalid' : 'unknown',
      checkedAt,
      reason: nullMx
        ? 'Domain explicitly declines email.'
        : present
          ? 'MX exists; mailbox deliverability and person identity remain unknown.'
          : 'No MX published; SMTP address fallback is not tested.',
    };
  } catch (error) {
    signal.throwIfAborted();
    return {
      syntax: 'valid',
      domain: 'dns_error',
      deliverability: 'unknown',
      checkedAt,
      reason: error instanceof Error ? error.message : 'DNS failed',
    };
  }
}
export function verifyPhone(value: string) {
  const phone = parsePhoneNumberFromString(value, 'US');
  return {
    normalized: phone?.number ?? null,
    valid: phone?.isValid() ?? false,
    classification: 'unknown',
    reason: 'Numbering-plan validation only; line type and marketing consent are unknown.',
  };
}
