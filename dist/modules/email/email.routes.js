import { z } from 'zod';
import { defineRoute } from '../../http/route.js';
import { actorFrom } from '../../platform/context.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors.js';
import { checkBounces } from './bounces.js';
import { PLATFORM_LOGO_PNG } from './platform-logo.js';
import { LogoUploadQuery, MailSettingsBody, MessageIdParams, MessagesQuery, PlatformMessagesQuery, PlatformSummaryQuery, SummaryQuery, TenantIdParams, TestEmailBody, } from './email.schemas.js';
const T_PLATFORM = ['Platform · Email'];
const T_SCHOOL = ['School · Email'];
const SETTINGS = ['platform.email.settings.manage'];
const PLATFORM_READ = ['platform.email.read'];
const SCHOOL_READ = ['email.log.read'];
export function emailRoutes(svc) {
    const platformActor = (req) => ({ ...actorFrom(req.ctx), tenantId: null });
    const school = (req) => ({ tenantId: req.ctx.tenant.tenantId });
    return [
        defineRoute({
            method: 'get',
            path: '/platform/email/settings',
            summary: 'Mail server, sender addresses and agency brand (passwords are never returned)',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: SETTINGS,
            handler: async () => ({ data: await svc.settings.get() }),
        }),
        defineRoute({
            method: 'put',
            path: '/platform/email/settings',
            summary: 'Save the mail settings; an empty password keeps the saved one',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: SETTINGS,
            body: MailSettingsBody,
            handler: async ({ body, req }) => ({
                data: await svc.saveSettings(body, platformActor(req)),
            }),
        }),
        defineRoute({
            method: 'put',
            path: '/platform/email/logo',
            summary: 'Upload the agency email logo (PNG or JPEG, up to 2 MB) as the raw request body; emails switch to it',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: SETTINGS,
            query: LogoUploadQuery,
            body: z.any(),
            handler: async ({ body, req }) => ({
                data: await svc.uploadAgencyLogo(body, platformActor(req)),
            }),
        }),
        defineRoute({
            method: 'delete',
            path: '/platform/email/logo',
            summary: 'Remove the uploaded agency logo; emails go back to the Manage Campus logo',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: SETTINGS,
            handler: async ({ req }) => ({ data: await svc.removeAgencyLogo(platformActor(req)) }),
        }),
        defineRoute({
            method: 'post',
            path: '/platform/email/test',
            summary: 'Send a test email and return its logged result',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: SETTINGS,
            body: TestEmailBody,
            handler: async ({ body }) => ({ data: await svc.sendTest(body.to, body.sender) }),
        }),
        defineRoute({
            method: 'post',
            path: '/platform/email/bounces/check',
            summary: 'Read bounce reports from the inbox now (also runs every 5 minutes)',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: SETTINGS,
            handler: async () => {
                try {
                    return { data: await checkBounces(svc.deps) };
                }
                catch (err) {
                    throw new BusinessRuleError('OPERATION_NOT_ALLOWED', `Could not read the inbox: ${err instanceof Error ? err.message : String(err)}`);
                }
            },
        }),
        // ---- Sent-email log ------------------------------------------------------------------------
        // Static paths before `/:id` so `summary` is not read as an id.
        defineRoute({
            method: 'get',
            path: '/platform/email/messages/summary',
            summary: 'Counts by status and failure reason (agency emails, or one school with tenant_id)',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: PLATFORM_READ,
            query: PlatformSummaryQuery,
            handler: async ({ query }) => ({
                data: await svc.summary({ tenantId: query.tenant_id ?? null }, query),
            }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/email/messages',
            summary: 'Emails the agency sent (or one school’s with tenant_id), newest first',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: PLATFORM_READ,
            query: PlatformMessagesQuery,
            handler: async ({ query }) => svc.messages({ tenantId: query.tenant_id ?? null }, query),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/email/messages/:id',
            summary: 'One agency email, with its body when it was stored',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: PLATFORM_READ,
            params: MessageIdParams,
            query: PlatformSummaryQuery.pick({ tenant_id: true }),
            handler: async ({ params, query }) => ({
                data: await svc.message({ tenantId: query.tenant_id ?? null }, params.id),
            }),
        }),
        defineRoute({
            method: 'get',
            path: '/email/messages/summary',
            summary: 'This school’s email counts by status and failure reason',
            tags: T_SCHOOL,
            access: 'tenant',
            permissions: SCHOOL_READ,
            query: SummaryQuery,
            handler: async ({ query, req }) => ({ data: await svc.summary(school(req), query) }),
        }),
        defineRoute({
            method: 'get',
            path: '/email/messages',
            summary: 'Emails this school sent, newest first, with the reason when one was not sent',
            tags: T_SCHOOL,
            access: 'tenant',
            permissions: SCHOOL_READ,
            query: MessagesQuery,
            handler: async ({ query, req }) => svc.messages(school(req), query),
        }),
        defineRoute({
            method: 'get',
            path: '/email/messages/:id',
            summary: 'One email this school sent, with its body when it was stored',
            tags: T_SCHOOL,
            access: 'tenant',
            permissions: SCHOOL_READ,
            params: MessageIdParams,
            handler: async ({ params, req }) => ({ data: await svc.message(school(req), params.id) }),
        }),
        defineRoute({
            method: 'get',
            path: '/e/agency-logo',
            summary: 'The uploaded agency logo for email headers (public)',
            tags: ['Email · Public'],
            access: 'public',
            handler: async ({ res }) => {
                const logo = await svc.agencyLogo();
                if (!logo)
                    throw new NotFoundError('Logo');
                res
                    .status(200)
                    .set({
                    'Content-Type': logo.mime,
                    'Cache-Control': 'public, max-age=86400',
                    'X-Content-Type-Options': 'nosniff',
                })
                    .end(logo.data);
                return undefined;
            },
        }),
        defineRoute({
            method: 'get',
            path: '/e/platform-logo.png',
            summary: 'The Manage Campus logo for email headers (public)',
            tags: ['Email · Public'],
            access: 'public',
            handler: async ({ res }) => {
                res
                    .status(200)
                    .set({
                    'Content-Type': 'image/png',
                    'Cache-Control': 'public, max-age=604800',
                    'X-Content-Type-Options': 'nosniff',
                })
                    .end(PLATFORM_LOGO_PNG);
                return undefined;
            },
        }),
        defineRoute({
            method: 'get',
            path: '/e/logo/:tenantId',
            summary: 'A school’s logo for email headers (public)',
            tags: ['Email · Public'],
            access: 'public',
            params: TenantIdParams,
            handler: async ({ params, res }) => {
                const logo = await svc.logo(params.tenantId);
                if (!logo)
                    throw new NotFoundError('Logo');
                res
                    .status(200)
                    .set({
                    'Content-Type': logo.mime,
                    'Cache-Control': 'public, max-age=86400',
                    'X-Content-Type-Options': 'nosniff',
                })
                    .end(logo.data);
                return undefined;
            },
        }),
    ];
}
