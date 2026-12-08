import { describe, expect, it } from 'vitest';
import { markdownToHtml, markdownToText } from '../../src/modules/email/markdown.js';

describe('email message formatting', () => {
  it('escapes HTML and keeps only the small formatting set', () => {
    const html = markdownToHtml('<script>x</script> **bold** *it* and _it2_');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>it</em>');
    expect(html).toContain('<em>it2</em>');
  });

  it('turns blank lines into paragraphs, lines into breaks, and lists into lists', () => {
    const html = markdownToHtml('one\ntwo\n\n- a\n- b\n\n1. x\n2. y');
    expect(html).toMatch(/<p[^>]*>one<br>two<\/p>/);
    expect(html).toMatch(/<ul[^>]*><li[^>]*>a<\/li><li[^>]*>b<\/li><\/ul>/);
    expect(html).toMatch(/<ol[^>]*>.*x.*y.*<\/ol>/);
  });

  it('allows http(s) links only and lets the caller track them', () => {
    const html = markdownToHtml('[site](https://a.test/x?y=1&z=2) [bad](javascript:alert(1))', {
      link: (u) => `https://t.test/c?u=${encodeURIComponent(u)}`,
    });
    expect(html).toContain('href="https://t.test/c?u=https%3A%2F%2Fa.test%2Fx%3Fy%3D1%26z%3D2"');
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('[bad](javascript:alert(1))');
  });

  it('writes a plain-text version with links spelled out', () => {
    expect(markdownToText('**Hi** [there](https://a.test)\n* item')).toBe(
      'Hi there (https://a.test)\n- item',
    );
  });

  it('does not treat a lone asterisk or snake_case as formatting', () => {
    const html = markdownToHtml('5 * 3 = 15 and file_name_here');
    expect(html).not.toContain('<em>');
  });
});
