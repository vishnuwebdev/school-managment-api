import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { emailLists, UNSUBSCRIBE_REASON } from '../../db/schema/index.js';
import { defineRoute } from '../../http/route.js';
import { brandFor, messageByToken, recordClick, recordOpen } from './deliver.js';
import { askQuestion, recordVote } from './insights.js';
import { unsubscribeByToken } from './mailings.js';
import { textOn } from './layout.js';
const TAGS = ['Email · Public'];
const Token = z.string().regex(/^[\w-]{10,64}$/);
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const REASON_TEXT = {
    TOO_MANY: 'Too many emails',
    NOT_RELEVANT: 'Not relevant to me',
    NEVER_SIGNED_UP: 'I never signed up',
    NOT_USEFUL: 'The content isn’t useful',
    OTHER: 'Something else',
};
/** A small branded page for people who click a link in an email (no sign-in). */
function page(res, brand, title, body, status = 200) {
    const c = /^#[0-9a-fA-F]{6}$/.test(brand.primary) ? brand.primary : '#1F4FD8';
    const on = textOn(c);
    res
        .status(status)
        .set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        .send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(brand.name)}</title>
<style>
body{margin:0;background:#F2F4F8;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#101828}
.card{max-width:520px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(16,24,40,.08)}
.head{background:${c};color:${on};padding:20px 28px;font-weight:700;font-size:18px}
.body{padding:28px}
h1{font-size:22px;margin:0 0 10px}p{color:#475467;line-height:1.5;margin:0 0 16px}
label{display:block;padding:10px 12px;border:1px solid #E4E7EC;border-radius:10px;margin-bottom:8px;cursor:pointer}
textarea,input[type=text]{width:100%;box-sizing:border-box;border:1px solid #D0D5DD;border-radius:10px;padding:10px;font:inherit;margin-bottom:14px}
button{background:${c};color:${on};border:0;border-radius:999px;padding:12px 26px;font:inherit;font-weight:700;cursor:pointer}
.muted{font-size:13px;color:#667085}
</style></head><body><div class="card"><div class="head">${esc(brand.name)}</div><div class="body">${body}</div></div></body></html>`);
    return undefined;
}
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
/** Public links inside emails. Unknown tokens get a neutral page that reveals nothing. */
export function publicEmailRoutes(deps) {
    const gone = async (res) => page(res, await brandFor(deps, null), 'Link not found', '<h1>This link is no longer valid</h1><p>It may be old or mistyped.</p>', 404);
    return [
        defineRoute({
            method: 'get',
            path: '/e/o/:file',
            summary: 'Open-tracking pixel (1×1 GIF)',
            tags: TAGS,
            access: 'public',
            params: z.object({ file: z.string().max(80) }),
            handler: async ({ params, res }) => {
                const token = params.file.replace(/\.gif$/, '');
                if (Token.safeParse(token).success)
                    await recordOpen(deps, token);
                res
                    .status(200)
                    .set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, private' })
                    .end(GIF);
                return undefined;
            },
        }),
        defineRoute({
            method: 'get',
            path: '/e/c/:token/:n',
            summary: 'Tracked link: records the click, then goes to the link’s own address',
            tags: TAGS,
            access: 'public',
            params: z.object({ token: Token, n: z.coerce.number().int().min(0).max(20) }),
            handler: async ({ params, res }) => {
                const url = await recordClick(deps, params.token, params.n);
                if (!url)
                    return gone(res);
                res.redirect(302, url);
                return undefined;
            },
        }),
        defineRoute({
            method: 'get',
            path: '/e/h/:token',
            summary: '“Was this helpful?” vote, with an optional comment',
            tags: TAGS,
            access: 'public',
            rateLimit: 'auth',
            params: z.object({ token: Token }),
            query: z.object({ v: z.enum(['yes', 'no']), comment: z.string().max(500).optional() }),
            handler: async ({ params, query, res }) => {
                const msg = await recordVote(deps, params.token, query.v === 'yes' ? 'YES' : 'NO', query.comment);
                if (!msg)
                    return gone(res);
                const brand = await brandFor(deps, msg.tenantId);
                if (query.comment)
                    return page(res, brand, 'Thank you', '<h1>Thank you!</h1><p>Your comment helps us write better emails.</p>');
                return page(res, brand, 'Thank you', `<h1>Thanks for telling us ${query.v === 'yes' ? '&#128077;' : '&#128078;'}</h1>
<p>${query.v === 'yes' ? 'What did you find useful?' : 'What could we do better?'} (optional)</p>
<form method="get"><input type="hidden" name="v" value="${query.v}">
<textarea name="comment" rows="4" maxlength="500" placeholder="Your comment"></textarea>
<button type="submit">Send comment</button></form>`);
            },
        }),
        defineRoute({
            method: 'get',
            path: '/e/u/:token',
            summary: 'Unsubscribe from mailings: asks for a reason, then confirms',
            tags: TAGS,
            access: 'public',
            rateLimit: 'auth',
            params: z.object({ token: Token }),
            query: z.object({
                confirm: z.literal('1').optional(),
                scope: z.enum(['LIST', 'ALL']).optional(),
                reason: z.enum(UNSUBSCRIBE_REASON).optional(),
                text: z.string().max(500).optional(),
            }),
            handler: async ({ params, query, res }) => {
                const msg = await messageByToken(deps, params.token);
                if (!msg?.toEmail)
                    return gone(res);
                const brand = await brandFor(deps, msg.tenantId);
                const [list] = msg.listId
                    ? await deps.db
                        .select({ name: emailLists.name })
                        .from(emailLists)
                        .where(eq(emailLists.id, msg.listId))
                    : [];
                // Mail scanners open links without the form: only the confirmed form unsubscribes.
                if (query.confirm) {
                    const scope = list && query.scope !== 'ALL' ? 'LIST' : 'ALL';
                    await unsubscribeByToken(deps, params.token, query.reason ?? 'OTHER', query.text ?? null, scope);
                    return page(res, brand, 'Unsubscribed', scope === 'LIST'
                        ? `<h1>You’ve left “${esc(list.name)}”</h1><p><b>${esc(msg.toEmail)}</b> won’t get emails from this list any more.</p>
<p class="muted">You may still get other emails from ${esc(brand.name)}, and important messages about your account or your child.</p>`
                        : `<h1>You’re unsubscribed</h1><p><b>${esc(msg.toEmail)}</b> won’t get emails from ${esc(brand.name)} any more.</p>
<p class="muted">Important messages about your account or your child (such as fee invoices) may still be sent.</p>`);
                }
                const choice = list
                    ? `<p><b>What would you like to stop?</b></p>
<label><input type="radio" name="scope" value="LIST" checked> Only “${esc(list.name)}”</label>
<label><input type="radio" name="scope" value="ALL"> All emails from ${esc(brand.name)}</label>
<p style="margin-top:16px">Tell us why (optional):</p>`
                    : `<p>Stop emails from ${esc(brand.name)} to <b>${esc(msg.toEmail)}</b>. Tell us why (optional):</p>`;
                return page(res, brand, 'Unsubscribe', `<h1>Unsubscribe?</h1>${list ? `<p>Email: <b>${esc(msg.toEmail)}</b></p>` : ''}
<form method="get"><input type="hidden" name="confirm" value="1">
${choice}
${Object.entries(REASON_TEXT)
                    .map(([k, v]) => `<label><input type="radio" name="reason" value="${k}"> ${esc(v)}</label>`)
                    .join('\n')}
<input type="text" name="text" maxlength="500" placeholder="Anything else? (optional)">
<button type="submit">Unsubscribe</button></form>`);
            },
        }),
        defineRoute({
            method: 'get',
            path: '/e/q/:token',
            summary: 'Ask a question about an email; it lands in the Queries section',
            tags: TAGS,
            access: 'public',
            rateLimit: 'auth',
            params: z.object({ token: Token }),
            query: z.object({
                question: z.string().trim().min(3).max(5000).optional(),
                name: z.string().trim().max(160).optional(),
            }),
            handler: async ({ params, query, res }) => {
                const msg = await messageByToken(deps, params.token);
                if (!msg?.toEmail)
                    return gone(res);
                const brand = await brandFor(deps, msg.tenantId);
                if (query.question) {
                    await askQuestion(deps, params.token, query.name ?? null, query.question);
                    return page(res, brand, 'Question sent', `<h1>Thanks, we’ve got your question</h1><p>We’ll reply to <b>${esc(msg.toEmail)}</b> as soon as we can.</p>`);
                }
                return page(res, brand, 'Ask a question', `<h1>Ask us a question</h1><p>About: <b>${esc(msg.subject)}</b></p>
<form method="get">
<input type="text" name="name" maxlength="160" placeholder="Your name" value="${esc(msg.toName ?? '')}">
<textarea name="question" rows="6" maxlength="5000" minlength="3" required placeholder="Type your question"></textarea>
<button type="submit">Send question</button></form>
<p class="muted">We’ll reply to ${esc(msg.toEmail)}.</p>`);
            },
        }),
    ];
}
