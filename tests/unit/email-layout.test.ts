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
