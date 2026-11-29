/** Low-level parsers for amounts, currencies and dates found in offer letters. */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'SGD' | 'AED';

export function detectCurrency(text: string): CurrencyCode | null {
  if (/₹|\bINR\b|\bRs\.?(?=\s|\d)|\brupees?\b|\blakhs?\b|\bLPA\b|\bcrores?\b/i.test(text)) return 'INR';
  if (/\bUSD\b|US\$|\$/i.test(text)) return 'USD';
  if (/€|\bEUR\b/i.test(text)) return 'EUR';
  if (/£|\bGBP\b/i.test(text)) return 'GBP';
  if (/\bSGD\b|S\$/i.test(text)) return 'SGD';
  if (/\bAED\b|dirhams?/i.test(text)) return 'AED';
  return null;
}

/**
 * Parses amounts such as "₹ 18,50,000", "INR 1,850,000.00", "18.5 LPA", "18.5 lakh",
 * "1.2 Cr", "$120,000" or "120k". Returns null when no amount is present.
 */
export function parseAmount(raw: string): number | null {
  const text = raw.replace(/ /g, ' ');
  const match = text.match(/(\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(lakhs?|lacs?|lpa|l\b|crores?|cr\b|k\b|m\b|million)?/i);
  if (!match || !match[1]) return null;
  const numeric = Number.parseFloat(match[1].replace(/[,\s]/g, ''));
  if (!Number.isFinite(numeric)) return null;
  const unit = (match[2] ?? '').toLowerCase();
  let multiplier = 1;
  if (/^(lakhs?|lacs?|lpa|l)$/.test(unit)) multiplier = 100_000;
  else if (/^(crores?|cr)$/.test(unit)) multiplier = 10_000_000;
  else if (unit === 'k') multiplier = 1_000;
  else if (unit === 'm' || unit === 'million') multiplier = 1_000_000;
  return Math.round(numeric * multiplier * 100) / 100;
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1950 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function normaliseYear(value: number): number {
  return value < 100 ? 2000 + value : value;
}

/**
 * Parses common date formats. Numeric dates are read as day/month/year (the convention in
 * India, UK and most of the world) unless the first number cannot be a day.
 */
export function parseDate(raw: string): string | null {
  const text = raw.trim().replace(/(\d)(st|nd|rd|th)\b/gi, '$1');

  let m = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));

  m = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = normaliseYear(Number(m[3]));
    return a > 12 || b <= 12 ? toIsoDate(year, b, a) : toIsoDate(year, a, b);
  }

  m = text.match(/\b(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{2,4})\b/);
  if (m && MONTHS[(m[2] ?? '').toLowerCase()]) {
    return toIsoDate(normaliseYear(Number(m[3])), MONTHS[(m[2] ?? '').toLowerCase()] as number, Number(m[1]));
  }

  m = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (m && MONTHS[(m[1] ?? '').toLowerCase()]) {
    return toIsoDate(Number(m[3]), MONTHS[(m[1] ?? '').toLowerCase()] as number, Number(m[2]));
  }
  return null;
}

/** Collapses whitespace and strips trailing punctuation from a captured value. */
export function cleanValue(value: string | undefined | null, maxLength = 160): string | null {
  if (!value) return null;
  const cleaned = value.replace(/\s+/g, ' ').replace(/^[\s:,-]+|[\s:,.;-]+$/g, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, maxLength) : null;
}
