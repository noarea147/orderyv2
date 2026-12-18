import { env } from '../env';
import { APP_NAME, APP_NAME_AR, dirOf, type Locale } from '@ordery/shared';

export interface EmailContent {
  locale: Locale;
  title: string;
  /** Paragraphs (plain text; escaped for you). */
  body: string[];
  /** Call-to-action button. */
  cta?: { label: string; url: string };
  /** Small print under the button. */
  footer?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * One branded, RTL-aware layout for every transactional email. Returns `{ html, text }` to spread
 * into `sendEmail()`.
 */
export function renderEmail(content: EmailContent): { html: string; text: string } {
  const dir = dirOf(content.locale);
  const brand = content.locale === 'ar' ? APP_NAME_AR : APP_NAME;
  const align = dir === 'rtl' ? 'right' : 'left';
  const paragraphs = content.body
    .map((p) => `<p style="margin:0 0 14px;line-height:1.6;color:#33261f;font-size:15px">${escapeHtml(p)}</p>`)
    .join('');
  const button = content.cta
    ? `<p style="margin:22px 0 8px"><a href="${escapeHtml(content.cta.url)}" style="display:inline-block;background:#bc4906;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;font-size:15px">${escapeHtml(content.cta.label)}</a></p>`
    : '';
  const footer = content.footer
    ? `<p style="margin:18px 0 0;color:#6b5d54;font-size:12px;line-height:1.5">${escapeHtml(content.footer)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="${content.locale}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.title)}</title></head>
<body style="margin:0;background:#fff7ef;font-family:Inter,'Cairo',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff7ef;padding:28px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e6dccf;border-radius:16px;text-align:${align}">
<tr><td style="padding:22px 26px 0;font-size:20px;font-weight:800;color:#311e16"><img src="${escapeHtml(env.appUrl)}/ordery.png" alt="" width="40" height="40" style="vertical-align:middle;border-radius:10px;margin-inline-end:9px"> ${escapeHtml(brand)}</td></tr>
<tr><td style="padding:14px 26px 26px">
<h1 style="margin:0 0 14px;font-size:19px;line-height:1.35;color:#1f1712">${escapeHtml(content.title)}</h1>
${paragraphs}${button}${footer}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    content.title,
    '',
    ...content.body,
    ...(content.cta ? ['', `${content.cta.label}: ${content.cta.url}`] : []),
    ...(content.footer ? ['', content.footer] : []),
    '',
    `— ${brand}`,
  ].join('\n');

  return { html, text };
}
