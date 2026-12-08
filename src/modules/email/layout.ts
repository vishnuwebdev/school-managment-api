import { markdownToHtml, markdownToText } from './markdown.js';
import type { Brand } from './settings.js';

export interface EmailFact {
  label: string;
  value: string;
  chip?: 'good' | 'warn' | 'bad';
}

/** The parts every email is built from: short, scannable blocks rather than paragraphs. */
export interface EmailFields {
  subject: string;
  headline: string;
  intro: string;
  /** The message written in the compose box (small Markdown subset, see markdown.ts). */
  body?: string;
  highlights: string[];
  facts: EmailFact[];
  button?: { label: string; url: string };
  closing?: string;
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : fallback);
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : null);

/** Text colour that stays readable on `bg`: dark on light brand colours, white otherwise. */
export function textOn(bg: string) {
  const n = parseInt(bg.slice(1), 16);
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.4 ? '#101828' : '#ffffff';
}

/** Mixes a hex colour with white: `t` = 0 gives the colour, 1 gives white. */
function tint(c: string, t: number) {
  const n = parseInt(c.slice(1), 16);
  const ch = (v: number) =>
    Math.round(v + (255 - v) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

const CHIP = {
  good: ['#E7F6EC', '#1E7B3C'],
  warn: ['#FFF4E0', '#9A5B00'],
  bad: ['#FDECEC', '#B42318'],
} as const;

const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

/**
 * One branded layout for every email: 600 px, table-based, inline CSS, so it holds up in
 * Gmail, Outlook and phone mail apps. Every value is escaped here, so callers pass plain text.
 */
/** Links added around the content: tracking pixel, helpful votes, questions, unsubscribe. */
export interface EmailExtras {
  footerNote?: string;
  pixelUrl?: string;
  helpfulYesUrl?: string;
  helpfulNoUrl?: string;
  askUrl?: string;
  unsubscribeUrl?: string;
  /** Swaps a link in the message body for its tracked address. */
  mapLink?: (url: string) => string;
}

export function renderEmail(brand: Brand, f: EmailFields, opts: EmailExtras = {}) {
  const primary = hex(brand.primary, '#1F4FD8');
  const accent = hex(brand.accent, '#F5A524');
  const onPrimary = textOn(primary);
  const logoUrl = brand.logo_url ? safeUrl(brand.logo_url) : null;
  const button = f.button && safeUrl(f.button.url) ? f.button : undefined;

  const header = logoUrl
    ? `<img src="${esc(logoUrl)}" alt="${esc(brand.name)}" height="44" style="display:block;height:44px;max-width:220px;border:0;">`
    : `<span style="${FONT}font-size:20px;font-weight:700;color:${onPrimary};letter-spacing:.3px;">${esc(brand.name)}</span>`;

  const highlights = f.highlights.length
    ? `<tr><td style="padding:0 32px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${tint(primary, 0.92)};border-radius:12px;">
${f.highlights
  .map(
    (
      h,
    ) => `<tr><td width="36" valign="top" style="padding:12px 0 0 16px;"><div style="width:20px;height:20px;border-radius:10px;background:${primary};color:${onPrimary};${FONT}font-size:12px;line-height:20px;text-align:center;">&#10003;</div></td>
<td style="padding:12px 16px 0 8px;${FONT}font-size:15px;line-height:21px;color:#1D2939;font-weight:600;">${esc(h)}</td></tr>`,
  )
  .join('\n')}
<tr><td colspan="2" style="height:12px;line-height:12px;font-size:0;">&nbsp;</td></tr></table></td></tr>`
    : '';

  const facts = f.facts.length
    ? `<tr><td style="padding:0 32px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E4E7EC;border-radius:12px;">
${f.facts
  .map((x, i) => {
    const value = x.chip
      ? `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${CHIP[x.chip][0]};color:${CHIP[x.chip][1]};font-weight:700;">${esc(x.value)}</span>`
      : esc(x.value);
    const border = i ? 'border-top:1px solid #EEF0F3;' : '';
    return `<tr><td style="${border}padding:12px 16px;${FONT}font-size:13px;color:#667085;text-transform:uppercase;letter-spacing:.4px;">${esc(x.label)}</td>
<td align="right" style="${border}padding:12px 16px;${FONT}font-size:16px;color:#101828;font-weight:700;">${value}</td></tr>`;
  })
  .join('\n')}
</table></td></tr>`
    : '';

  const cta = button
    ? `<tr><td align="center" style="padding:0 32px 28px;"><a href="${esc(button.url)}" style="display:inline-block;background:${primary};color:${onPrimary};${FONT}font-size:16px;font-weight:700;text-decoration:none;padding:14px 32px;border-radius:999px;">${esc(button.label)} &rarr;</a></td></tr>`
    : '';

  const pill = (url: string, label: string, bg: string, fg: string) =>
    `<a href="${esc(url)}" style="display:inline-block;margin:4px;padding:9px 18px;border-radius:999px;background:${bg};color:${fg};${FONT}font-size:14px;font-weight:700;text-decoration:none;">${label}</a>`;
  const ask = opts.askUrl && safeUrl(opts.askUrl);
  const yes = opts.helpfulYesUrl && safeUrl(opts.helpfulYesUrl);
  const no = opts.helpfulNoUrl && safeUrl(opts.helpfulNoUrl);
  const engage =
    ask || (yes && no)
      ? `<tr><td style="padding:0 32px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${tint(accent, 0.88)};border-radius:12px;"><tr><td align="center" style="padding:18px 16px;">
${yes && no ? `<div style="${FONT}font-size:14px;font-weight:700;color:#344054;padding-bottom:6px;">Was this email helpful?</div>${pill(yes, '&#128077; Yes', '#ffffff', '#1E7B3C')}${pill(no, '&#128078; No', '#ffffff', '#B42318')}` : ''}
${ask ? `<div style="${FONT}font-size:14px;color:#344054;padding:${yes && no ? '12px' : '0'} 0 6px;">Have a question? We reply to every message.</div>${pill(ask, 'Ask us a question &rarr;', primary, onPrimary)}` : ''}
</td></tr></table></td></tr>`
      : '';
  const unsub = opts.unsubscribeUrl && safeUrl(opts.unsubscribeUrl);
  const pixel = opts.pixelUrl && safeUrl(opts.pixelUrl);
  const contact = [brand.phone, brand.email, brand.address]
    .filter(Boolean)
    .map(esc)
    .join(' &middot; ');

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(f.subject)}</title></head>
<body style="margin:0;padding:0;width:100%;background:#F2F4F8;">
<div style="display:none;max-height:0;overflow:hidden;">${esc((f.intro || markdownToText(f.body ?? '').replace(/ \(https?:\/\/[^)]+\)/g, '')).slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background:#F2F4F8;"><tr><td align="center" style="padding:24px 12px;text-align:center;">
<table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;margin:0 auto;text-align:left;background:#ffffff;border-radius:16px;overflow:hidden;">
<tr><td style="background:${primary};padding:22px 32px;">${header}</td></tr>
<tr><td style="background:${accent};height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>
<tr><td style="padding:32px 32px 8px;${FONT}font-size:24px;line-height:31px;font-weight:800;color:#101828;">${esc(f.headline)}</td></tr>
${f.intro ? `<tr><td style="padding:0 32px 20px;${FONT}font-size:15px;line-height:22px;color:#475467;">${esc(f.intro)}</td></tr>` : ''}
${f.body ? `<tr><td style="padding:0 32px 8px;">${markdownToHtml(f.body, { link: opts.mapLink, linkColor: primary })}</td></tr>` : ''}
${highlights}
${facts}
${cta}
${f.closing ? `<tr><td style="padding:0 32px 28px;${FONT}font-size:14px;line-height:21px;color:#475467;">${esc(f.closing)}</td></tr>` : ''}
${engage}
<tr><td style="background:#F9FAFB;border-top:1px solid #EEF0F3;padding:20px 32px;${FONT}font-size:12px;line-height:18px;color:#667085;">
<strong style="color:#344054;">${esc(brand.name)}</strong>${contact ? `<br>${contact}` : ''}${opts.footerNote ? `<br>${esc(opts.footerNote)}` : ''}${unsub ? `<br><a href="${esc(unsub)}" style="color:#667085;">Unsubscribe from these emails</a>` : ''}
</td></tr>
</table></td></tr></table>${pixel ? `<img src="${esc(pixel)}" width="1" height="1" alt="" style="display:block;border:0;">` : ''}</body></html>`;

  const text = [
    f.headline,
    '',
    ...(f.intro ? [f.intro] : []),
    ...(f.body ? [markdownToText(f.body)] : []),
    ...(f.highlights.length ? ['', ...f.highlights.map((h) => `• ${h}`)] : []),
    ...(f.facts.length ? ['', ...f.facts.map((x) => `${x.label}: ${x.value}`)] : []),
    ...(button ? ['', `${button.label}: ${button.url}`] : []),
    ...(f.closing ? ['', f.closing] : []),
    '',
    '—',
    brand.name,
    ...[brand.phone, brand.email, brand.address].filter(Boolean),
    ...(opts.footerNote ? [opts.footerNote] : []),
    ...(ask ? ['', `Have a question? ${ask}`] : []),
    ...(unsub ? [`Unsubscribe: ${unsub}`] : []),
  ].join('\n');

  return { html, text };
}
