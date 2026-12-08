/**
 * The message box's small formatting set, turned into email-safe HTML: paragraphs, line breaks,
 * **bold**, *italic*, "- " bullets, "1. " numbers and [links](https://…). Everything else is
 * escaped, so a message can never inject HTML. `link` lets the caller swap URLs for tracked ones.
 */
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

function inline(text: string, link: (url: string) => string, linkColor: string) {
  // Links first (on raw text) so their brackets are not escaped away; then bold, italic.
  const parts: string[] = [];
  let last = 0;
  for (const m of text.matchAll(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/gi)) {
    parts.push(styles(esc(text.slice(last, m.index))));
    parts.push(
      `<a href="${esc(link(m[2]!))}" style="color:${linkColor};text-decoration:underline;">${styles(esc(m[1]!))}</a>`,
    );
    last = m.index! + m[0].length;
  }
  parts.push(styles(esc(text.slice(last))));
  return parts.join('');
}

const styles = (s: string) =>
  s
    .replace(/\*\*(?=\S)([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]+?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]+?)_(?!\w)/g, '$1<em>$2</em>');

export function markdownToHtml(
  md: string,
  opts: { link?: (url: string) => string; linkColor?: string } = {},
): string {
  const link = opts.link ?? ((u) => u);
  const color = opts.linkColor ?? '#1F4FD8';
  const p = `${FONT}font-size:15px;line-height:23px;color:#344054;margin:0 0 14px;`;
  const blocks = md
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split('\n');
      if (lines.every((l) => /^\s*[-*•]\s+/.test(l)))
        return `<ul style="${p}padding-left:22px;">${lines
          .map(
            (l) =>
              `<li style="margin:0 0 6px;">${inline(l.replace(/^\s*[-*•]\s+/, ''), link, color)}</li>`,
          )
          .join('')}</ul>`;
      if (lines.every((l) => /^\s*\d{1,3}[.)]\s+/.test(l)))
        return `<ol style="${p}padding-left:22px;">${lines
          .map(
            (l) =>
              `<li style="margin:0 0 6px;">${inline(l.replace(/^\s*\d{1,3}[.)]\s+/, ''), link, color)}</li>`,
          )
          .join('')}</ol>`;
      return `<p style="${p}">${lines.map((l) => inline(l, link, color)).join('<br>')}</p>`;
    })
    .join('\n');
}

/** Plain-text version for the email's text part: markup removed, links written out. */
export function markdownToText(md: string): string {
  return md
    .replace(/\r\n?/g, '\n')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1 ($2)')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1$2')
    .replace(/^\s*[*•]\s+/gm, '- ')
    .trim();
}
