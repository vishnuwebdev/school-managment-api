import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../../container.js';
import { MAILING_FREQUENCY, SUBSCRIBER_SOURCE } from '../../db/schema/index.js';
import { SENDER_KINDS } from '../../infrastructure/mail/mailer.js';
import { defineRoute } from '../../http/route.js';
import { actorFrom, type Actor } from '../../platform/context.js';
import { NotFoundError } from '../../shared/errors.js';
import { PaginationQuery } from '../../shared/pagination.js';
import { brandFor, deliver } from './deliver.js';
import { MailSettingsStore } from './settings.js';
import { emailMetrics, answerQuery, closeQuery, listQueries } from './insights.js';
import {
  activateMailing,
  addSubscribers,
  createMailing,
  deleteMailing,
  listMailings,
  listSubscribers,
  pauseMailing,
  removeSubscriber,
  requestSend,
  subscriberCandidates,
  updateMailing,
} from './mailings.js';
import {
  AUDIENCES,
  TEMPLATE_DEFS,
  buildFields,
  keysFor,
  isTemplateKey,
  resetTemplate,
  resolveTemplates,
  saveTemplate,
  type TemplateDef,
  type TemplateKey,
} from './templates.js';

const Email = z.string().trim().toLowerCase().email().max(254);
const Line = z.string().trim().max(300);
const Fields = z.object({
  subject: z.string().trim().min(1).max(200),
  headline: z.string().trim().min(1).max(200),
  intro: z.string().trim().max(2000),
  highlights: z.array(Line.min(1)).max(8),
  button_label: z.string().trim().max(60).nullish(),
  closing: z.string().trim().max(500).nullish(),
});
const KeyParams = z.object({ key: z.string().max(60) });
const IdParams = z.object({ id: z.string().uuid() });
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const MailingBody = z
  .object({
    name: z.string().trim().min(1).max(150),
    sender: z.enum(['SUBSCRIPTION', 'MARKETING', 'INFO', 'REMINDER']),
    fields: Fields.extend({ button_url: z.string().trim().url().max(500).nullish() }),
    mode: z.enum(['MANUAL', 'AUTO']),
    frequency: z.enum(MAILING_FREQUENCY).nullish(),
    weekday: z.number().int().min(1).max(7).nullish(),
    month_day: z.number().int().min(1).max(31).nullish(),
    send_time: Time.nullish(),
    start_date: IsoDate.nullish(),
    end_date: IsoDate.nullish(),
  })
  .refine((b) => b.mode === 'MANUAL' || (b.frequency && b.send_time && b.start_date), {
    message: 'An automatic mailing needs a frequency, a time and a start date',
    path: ['frequency'],
  })
  .refine((b) => !b.fields.button_url || /^https?:\/\//i.test(b.fields.button_url), {
    message: 'The button link must start with http:// or https://',
    path: ['fields', 'button_url'],
  });

function presentTemplate(
  key: TemplateKey,
  t: Awaited<ReturnType<typeof resolveTemplates>>[TemplateKey],
) {
  const def: TemplateDef = TEMPLATE_DEFS[key];
  return {
    key,
    name: def.name,
    description: def.description,
    sender: def.sender,
    enabled: t.enabled,
    audience: t.audience,
    audience_options: def.audiences.map((a) => ({ value: a, label: AUDIENCES[a] })),
    placeholders: def.placeholders,
    fields: t.fields,
    default_fields: def.defaults,
    source: t.source,
    sample: def.sample,
    sample_facts: def.sampleFacts,
  };
}

/**
 * Templates, subscribers, mailings, questions and metrics. The same routes serve the agency
 * (`/platform/email/...`, owner = the agency) and each school (`/email/...`, owner = the school).
 */
export function emailManageRoutes(deps: Deps) {
  const areas = [
    {
      prefix: '/platform/email',
      access: 'platform' as const,
      read: ['platform.email.read'],
      manage: ['platform.email.manage'],
      tags: ['Platform · Email'],
      owner: (_req: Request): string | null => null,
      actor: (req: Request): Actor => ({ ...actorFrom(req.ctx), tenantId: null }),
      sources: ['SCHOOL'] as const,
    },
    {
      prefix: '/email',
      access: 'tenant' as const,
      read: ['email.log.read'],
      manage: ['email.manage'],
      tags: ['School · Email'],
      owner: (req: Request): string | null => req.ctx.tenant!.tenantId,
      actor: (req: Request): Actor => actorFrom(req.ctx),
      sources: ['GUARDIAN', 'TEACHER'] as const,
    },
  ];

  return areas.flatMap((a) => {
    const key = (k: string, req: Request): TemplateKey => {
      if (!isTemplateKey(k) || !keysFor(a.owner(req)).includes(k))
        throw new NotFoundError('Template');
      return k;
    };
    return [
      // ---- Metrics -----------------------------------------------------------------------------
      defineRoute({
        method: 'get',
        path: `${a.prefix}/metrics`,
        summary:
          'Delivery, opens, clicks, actions, helpful votes, unsubscribes and a score per email',
        tags: a.tags,
        access: a.access,
        permissions: a.read,
        query: z.object({
          days: z.coerce
            .number()
            .int()
            .refine((d) => [7, 30, 90].includes(d))
            .default(30),
          /** Platform only: one school's numbers (read-only support view). */
          tenant_id: z.string().uuid().optional(),
        }),
        handler: async ({ query, req }) => ({
          data: await emailMetrics(
            deps,
            a.access === 'platform' ? (query.tenant_id ?? null) : a.owner(req),
            query.days,
          ),
        }),
      }),

      // ---- Status: is sending set up, which addresses send, the brand on emails -------------------
      defineRoute({
        method: 'get',
        path: `${a.prefix}/status`,
        summary:
          'Whether email sending is set up, the sender addresses and the brand used on emails',
        tags: a.tags,
        access: a.access,
        permissions: a.read,
        handler: async ({ req }) => {
          const store = new MailSettingsStore(deps);
          const cfg = await store.loadSmtpConfig();
          const pub = await store.get();
          const ready = deps.env.MAIL_DRIVER !== 'smtp' || cfg !== null;
          return {
            data: {
              ready,
              driver: deps.env.MAIL_DRIVER,
              message: !ready
                ? 'Email sending is not set up yet by the platform administrator. Emails wait and go out once it is.'
                : deps.env.MAIL_DRIVER === 'console'
                  ? 'Development mode: emails are written to the server log, not delivered.'
                  : null,
              senders: SENDER_KINDS.map((k) => ({
                kind: k,
                email: pub.senders[k].email || cfg?.user || null,
                name: pub.senders[k].name || null,
              })),
              brand: await brandFor(deps, a.owner(req)),
            },
          };
        },
      }),

      // ---- Templates ---------------------------------------------------------------------------
      defineRoute({
        method: 'get',
        path: `${a.prefix}/templates`,
        summary: 'Action emails: on/off, audience and words (built-in, agency or own)',
        tags: a.tags,
        access: a.access,
        permissions: a.read,
        handler: async ({ req }) => {
          const owner = a.owner(req);
          const all = await resolveTemplates(deps, owner);
          // Notices exist only while the parent app (communication) is on for the school.
          const features = req.ctx.tenant?.entitlements.features ?? [];
          return {
            data: keysFor(owner).map((k) => ({
              ...presentTemplate(k, all[k]),
              available: !(owner && k === 'notice_sent' && !features.includes('communication')),
              unavailable_reason:
                owner && k === 'notice_sent' && !features.includes('communication')
                  ? 'Notices can be sent only while the Parent app is on for this school'
                  : null,
            })),
          };
        },
      }),
      defineRoute({
        method: 'put',
        path: `${a.prefix}/templates/:key`,
        summary: 'Save a template’s switch, audience and words',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: KeyParams,
        body: z.object({ enabled: z.boolean(), audience: z.string().max(40), fields: Fields }),
        handler: async ({ params, body, req }) => {
          const k = key(params.key, req);
          await saveTemplate(deps, a.owner(req), k, body, a.actor(req));
          return { data: presentTemplate(k, (await resolveTemplates(deps, a.owner(req)))[k]) };
        },
      }),
      defineRoute({
        method: 'delete',
        path: `${a.prefix}/templates/:key`,
        summary: 'Go back to the default words and settings',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: KeyParams,
        handler: async ({ params, req }) => {
          const k = key(params.key, req);
          await resetTemplate(deps, a.owner(req), k, a.actor(req));
          return { data: presentTemplate(k, (await resolveTemplates(deps, a.owner(req)))[k]) };
        },
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/templates/:key/test`,
        summary: 'Send the template with example values to an address',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: KeyParams,
        body: z.object({ to: Email, fields: Fields.optional() }),
        handler: async ({ params, body, req }) => {
          const k = key(params.key, req);
          const def: TemplateDef = TEMPLATE_DEFS[k];
          const t = (await resolveTemplates(deps, a.owner(req)))[k];
          const row = await deliver(deps, {
            tenantId: a.owner(req),
            templateKey: 'test',
            sender: def.sender,
            to: body.to,
            recipientType: 'OTHER',
            storeBody: true,
            fields: buildFields(
              body.fields ?? t.fields,
              def.sample,
              def.sampleFacts,
              'https://example.com',
            ),
          });
          return {
            data: {
              status: row.status,
              reason_code: row.reasonCode,
              reason_detail: row.reasonDetail,
            },
          };
        },
      }),

      // ---- Subscribers -------------------------------------------------------------------------
      defineRoute({
        method: 'get',
        path: `${a.prefix}/subscribers`,
        summary: 'Subscribers (or people who unsubscribed, with their reason)',
        tags: a.tags,
        access: a.access,
        permissions: a.read,
        query: PaginationQuery.extend({
          status: z.enum(['SUBSCRIBED', 'UNSUBSCRIBED']).optional(),
        }),
        handler: async ({ query, req }) => listSubscribers(deps, a.owner(req), query),
      }),
      defineRoute({
        method: 'get',
        path: `${a.prefix}/subscribers/candidates`,
        summary: 'People in the system with an email who can be added',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        query: z.object({
          source: z.enum(a.sources),
          search: z.string().trim().max(100).optional(),
        }),
        handler: async ({ query, req }) => ({
          data: await subscriberCandidates(deps, a.owner(req), query.source, query.search),
        }),
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/subscribers`,
        summary:
          'Add addresses (typed in or picked); unsubscribed people are skipped unless resubscribe',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        body: z.object({
          items: z
            .array(
              z.object({
                email: Email,
                name: z.string().trim().max(160).nullish(),
                source: z.enum(SUBSCRIBER_SOURCE).default('MANUAL'),
                source_id: z.string().uuid().nullish(),
              }),
            )
            .min(1)
            .max(2000),
          resubscribe: z.boolean().default(false),
        }),
        handler: async ({ body, req }) => ({
          data: await addSubscribers(
            deps,
            a.owner(req),
            body.items,
            body.resubscribe,
            a.actor(req),
          ),
        }),
      }),
      defineRoute({
        method: 'delete',
        path: `${a.prefix}/subscribers/:id`,
        summary: 'Remove a subscriber (people who unsubscribed are kept)',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        handler: async ({ params, req }) => {
          await removeSubscriber(deps, a.owner(req), params.id, a.actor(req));
          return undefined;
        },
      }),

      // ---- Mailings ----------------------------------------------------------------------------
      defineRoute({
        method: 'get',
        path: `${a.prefix}/mailings`,
        summary: 'Mailings with their schedule and numbers',
        tags: a.tags,
        access: a.access,
        permissions: a.read,
        handler: async ({ req }) => ({ data: await listMailings(deps, a.owner(req)) }),
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/mailings`,
        summary: 'Create a mailing (manual, or automatic with a schedule)',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        status: 201,
        body: MailingBody,
        handler: async ({ body, req }) => ({
          data: await createMailing(deps, a.owner(req), body, a.actor(req)),
        }),
      }),
      defineRoute({
        method: 'put',
        path: `${a.prefix}/mailings/:id`,
        summary: 'Change a mailing’s words or schedule',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        body: MailingBody,
        handler: async ({ params, body, req }) => ({
          data: await updateMailing(deps, a.owner(req), params.id, body, a.actor(req)),
        }),
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/mailings/:id/send`,
        summary: 'Send now to everyone subscribed',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        handler: async ({ params, req }) => ({
          data: await requestSend(deps, a.owner(req), params.id, a.actor(req)),
        }),
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/mailings/:id/test`,
        summary: 'Send this mailing to one address to check it (not counted as a run)',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        body: z.object({ to: Email }),
        handler: async ({ params, body, req }) => {
          const m = (await listMailings(deps, a.owner(req))).find((x) => x.id === params.id);
          if (!m) throw new NotFoundError('Mailing');
          const f = m.fields;
          const row = await deliver(deps, {
            tenantId: a.owner(req),
            templateKey: 'test',
            sender: m.sender,
            to: body.to,
            recipientType: 'OTHER',
            storeBody: true,
            unsubscribe: true,
            fields: {
              subject: `[Test] ${f.subject}`,
              headline: f.headline,
              intro: f.intro,
              highlights: f.highlights,
              facts: [],
              button:
                f.button_url && f.button_label
                  ? { label: f.button_label, url: f.button_url }
                  : undefined,
              closing: f.closing ?? undefined,
            },
          });
          return {
            data: {
              status: row.status,
              reason_code: row.reasonCode,
              reason_detail: row.reasonDetail,
            },
          };
        },
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/mailings/:id/activate`,
        summary: 'Start (or resume) the automatic schedule',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        handler: async ({ params, req }) => ({
          data: await activateMailing(deps, a.owner(req), params.id, a.actor(req)),
        }),
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/mailings/:id/pause`,
        summary: 'Pause the automatic schedule',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        handler: async ({ params, req }) => ({
          data: await pauseMailing(deps, a.owner(req), params.id, a.actor(req)),
        }),
      }),
      defineRoute({
        method: 'delete',
        path: `${a.prefix}/mailings/:id`,
        summary: 'Delete a mailing that was never sent',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        handler: async ({ params, req }) => {
          await deleteMailing(deps, a.owner(req), params.id, a.actor(req));
          return undefined;
        },
      }),

      // ---- Questions ---------------------------------------------------------------------------
      defineRoute({
        method: 'get',
        path: `${a.prefix}/queries`,
        summary: 'Questions people asked from an email',
        tags: a.tags,
        access: a.access,
        permissions: a.read,
        query: z.object({ status: z.enum(['OPEN', 'ANSWERED', 'CLOSED']).optional() }),
        handler: async ({ query, req }) => listQueries(deps, a.owner(req), query.status),
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/queries/:id/answer`,
        summary: 'Email an answer and mark the question answered',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        body: z.object({ answer: z.string().trim().min(1).max(5000) }),
        handler: async ({ params, body, req }) => ({
          data: await answerQuery(deps, a.owner(req), params.id, body.answer, a.actor(req)),
        }),
      }),
      defineRoute({
        method: 'post',
        path: `${a.prefix}/queries/:id/close`,
        summary: 'Close a question without answering',
        tags: a.tags,
        access: a.access,
        permissions: a.manage,
        params: IdParams,
        handler: async ({ params, req }) => {
          await closeQuery(deps, a.owner(req), params.id, a.actor(req));
          return undefined;
        },
      }),
    ];
  });
}
