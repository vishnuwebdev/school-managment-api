import { defineRoute } from '../../http/route.js';
import { actorFrom } from '../../platform/context.js';
import { BusinessRuleError } from '../../shared/errors.js';
import { DaysQuery, SchoolEmailControlsBody, SchoolServerBody, TenantIdParams, TestConnectionBody, } from './email.schemas.js';
import { MailSettingsStore } from './settings.js';
import { schoolEmailState, schoolUsage, serverHealth, updateSchoolEmail } from './usage.js';
const T_PLATFORM = ['Platform · Email'];
const T_SCHOOL = ['School · Email'];
/**
 * Mail servers and per-school controls (5 Dec 2026): the shared server's connection test and
 * health, the super admin's Schools view (usage, own-server switch, daily limit), and a school's
 * own server when it is allowed one.
 */
export function emailServerRoutes(deps) {
    const platformActor = (req) => ({ ...actorFrom(req.ctx), tenantId: null });
    const tenantOf = (req) => req.ctx.tenant.tenantId;
    const notSetUp = () => new BusinessRuleError('INVALID_STATE', 'Enter and save the mail server first');
    return [
        // ---- Shared server -------------------------------------------------------------------------
        defineRoute({
            method: 'post',
            path: '/platform/email/settings/test-connection',
            summary: 'Try the shared mail server step by step (find, connect, secure, log in) without sending',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: ['platform.email.settings.manage'],
            body: TestConnectionBody,
            handler: async ({ body, req }) => {
                const r = await new MailSettingsStore(deps).testConnection(platformActor(req), body.smtp);
                if (!r)
                    throw notSetUp();
                return { data: r };
            },
        }),
        defineRoute({
            method: 'get',
            path: '/platform/email/health',
            summary: 'Shared mail server: last send, last server failure, failures in 24 h',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: ['platform.email.read'],
            handler: async () => ({ data: await serverHealth(deps, null) }),
        }),
        // ---- Schools (super admin) -----------------------------------------------------------------
        defineRoute({
            method: 'get',
            path: '/platform/email/schools',
            summary: 'Email use per school: volume, failures, opens, server, daily limit, last error',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: ['platform.email.read'],
            query: DaysQuery,
            handler: async ({ query }) => ({ data: await schoolUsage(deps, query.days) }),
        }),
        defineRoute({
            method: 'put',
            path: '/platform/email/schools/:tenantId',
            summary: 'Allow a school its own mail server, and set its daily limit on the shared one',
            tags: T_PLATFORM,
            access: 'platform',
            permissions: ['platform.email.settings.manage'],
            params: TenantIdParams,
            body: SchoolEmailControlsBody,
            handler: async ({ params, body, req }) => ({
                data: await updateSchoolEmail(deps, params.tenantId, body, platformActor(req)),
            }),
        }),
        // ---- A school's own server -----------------------------------------------------------------
        defineRoute({
            method: 'get',
            path: '/email/server',
            summary: 'Which server sends this school’s email, its daily limit and its own server',
            tags: T_SCHOOL,
            access: 'tenant',
            permissions: ['email.log.read'],
            handler: async ({ req }) => ({ data: await schoolEmailState(deps, tenantOf(req)) }),
        }),
        defineRoute({
            method: 'put',
            path: '/email/server',
            summary: 'Save the school’s own mail server (only when allowed); it is used once Test connection passes',
            tags: T_SCHOOL,
            access: 'tenant',
            permissions: ['email.server.manage'],
            body: SchoolServerBody,
            handler: async ({ body, req }) => {
                const t = tenantOf(req);
                if (!(await schoolEmailState(deps, t)).own_server_allowed)
                    throw new BusinessRuleError('OPERATION_NOT_ALLOWED', 'Your school sends through the Manage Campus mail server. Ask the platform to allow your own.');
                await new MailSettingsStore(deps, t).saveServer(body, actorFrom(req.ctx));
                return { data: await schoolEmailState(deps, t) };
            },
        }),
        defineRoute({
            method: 'post',
            path: '/email/server/test-connection',
            summary: 'Try the school’s own mail server step by step; a pass on the saved details turns it on',
            tags: T_SCHOOL,
            access: 'tenant',
            permissions: ['email.server.manage'],
            body: TestConnectionBody,
            handler: async ({ body, req }) => {
                const t = tenantOf(req);
                if (!(await schoolEmailState(deps, t)).own_server_allowed)
                    throw new BusinessRuleError('OPERATION_NOT_ALLOWED', 'Your school uses the shared server');
                const r = await new MailSettingsStore(deps, t).testConnection(actorFrom(req.ctx), body.smtp);
                if (!r)
                    throw notSetUp();
                return { data: { ...r, state: await schoolEmailState(deps, t) } };
            },
        }),
        defineRoute({
            method: 'get',
            path: '/email/health',
            summary: 'The mail server sending this school’s email: last send and last failure',
            tags: T_SCHOOL,
            access: 'tenant',
            permissions: ['email.log.read'],
            handler: async ({ req }) => {
                const t = tenantOf(req);
                const own = (await schoolEmailState(deps, t)).using === 'OWN';
                const h = await serverHealth(deps, own ? t : null);
                // The shared server's raw replies can name other schools' recipients: keep them private.
                if (!own && h.last_failure)
                    h.last_failure.reason_detail = null;
                return { data: h };
            },
        }),
    ];
}
