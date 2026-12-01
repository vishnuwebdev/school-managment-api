import { describe, expect, it } from 'vitest';
import { renderEmail } from '../../src/modules/email/layout.js';
import { DEFAULT_BRAND } from '../../src/modules/email/settings.js';

const fields = {
  subject: 'Fee invoice',
  headline: 'Your fee invoice is ready',
  intro: 'Term 2 fees for Aarav.',
  highlights: ['Pay at the school office', 'Ask us if anything looks wrong'],
  facts: [{ label: 'Amount', value: '₹12,500', chip: 'warn' as const }],
  button: { label: 'View invoice', url: 'https://app.test/fees/1' },
};

describe('renderEmail', () => {
  it('escapes values', () => {
    const { html } = renderEmail(DEFAULT_BRAND, { ...fields, headline: '<script>x</script>' });
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
  it('uses the brand colour in the header band', () => {
    const { html } = renderEmail({ ...DEFAULT_BRAND, primary: '#123456' }, fields);
    expect(html).toContain('#123456');
  });
  it('text version lists highlights and the button url', () => {
    const { text } = renderEmail(DEFAULT_BRAND, fields);
    expect(text).toContain('• Pay at the school office');
    expect(text).toContain('Amount: ₹12,500');
    expect(text).toContain('View invoice: https://app.test/fees/1');
  });
  it('shows the brand name when there is no logo', () => {
    const { html } = renderEmail({ ...DEFAULT_BRAND, name: 'Green Valley School' }, fields);
    expect(html).not.toContain('<img');
    expect(html).toContain('Green Valley School');
  });
  it('shows the logo when there is one', () => {
    const { html } = renderEmail(
      { ...DEFAULT_BRAND, logo_url: 'https://api.test/logo.png' },
      fields,
    );
    expect(html).toContain('<img src="https://api.test/logo.png"');
  });
  it('rejects a non-http button url', () => {
    const { html } = renderEmail(DEFAULT_BRAND, {
      ...fields,
      button: { label: 'x', url: 'javascript:alert(1)' },
    });
    expect(html).not.toContain('javascript:');
  });
  it('rejects a colour that is not a hex code', () => {
    const { html } = renderEmail({ ...DEFAULT_BRAND, primary: 'red;background:url(x)' }, fields);
    expect(html).not.toContain('url(x)');
  });
});

describe('renderEmail extras', () => {
  const extras = {
    pixelUrl: 'https://api.test/e/o/t.gif',
    helpfulYesUrl: 'https://api.test/e/h/t?v=yes',
    helpfulNoUrl: 'https://api.test/e/h/t?v=no',
    askUrl: 'https://api.test/e/q/t',
    unsubscribeUrl: 'https://api.test/e/u/t',
  };
  it('adds helpful votes, the question button, unsubscribe and the pixel', () => {
    const { html, text } = renderEmail(DEFAULT_BRAND, fields, extras);
    expect(html).toContain('Was this email helpful?');
    expect(html).toContain('href="https://api.test/e/h/t?v=yes"');
    expect(html).toContain('Ask us a question');
    expect(html).toContain('Unsubscribe from these emails');
    expect(html).toContain('<img src="https://api.test/e/o/t.gif" width="1"');
    expect(text).toContain('Unsubscribe: https://api.test/e/u/t');
  });
  it('leaves them out when not given', () => {
    const { html } = renderEmail(DEFAULT_BRAND, fields);
    expect(html).not.toContain('Was this email helpful?');
    expect(html).not.toContain('Unsubscribe');
  });
});

describe('readable on any brand colour', () => {
  it('uses dark text on a light brand colour and white on a dark one', async () => {
    const { textOn } = await import('../../src/modules/email/layout.js');
    expect(textOn('#C7C3F5')).toBe('#101828'); // light lavender
    expect(textOn('#1F4FD8')).toBe('#ffffff');
    const { html } = renderEmail(
      { ...DEFAULT_BRAND, primary: '#C7C3F5', name: 'New School' },
      fields,
    );
    expect(html).toContain('color:#101828;letter-spacing:.3px;">New School');
  });
});
