import { z } from 'zod';
import { defineRoute } from '../../http/route.js';
import { actorFrom } from '../../platform/context.js';
import { UsageLimitsBody, UsageQuery } from './usage.service.js';
const IdParams = z.object({ id: z.string().uuid() });
const TAG = ['Platform · Usage'];
/** Super Admin: storage and database usage per school, and per-school limits. */
export function platformUsageRoutes(usage) {
    const actor = (req, tenantId) => ({ ...actorFrom(req.ctx), tenantId });
    return [
        defineRoute({
            method: 'get',
            path: '/platform/usage',
            summary: 'Storage (exact) and database size (estimated) of every school, with their limits. ' +
                'Cached for a minute; refresh=true recalculates.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: UsageQuery,
            handler: async ({ query }) => ({ data: await usage.report(query.refresh ?? false) }),
        }),
        defineRoute({
            method: 'patch',
            path: '/platform/usage/:id/limits',
            summary: "Set or clear a school's storage limit (enforced on upload) and database threshold (MB, null = none).",
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.update'],
            params: IdParams,
            body: UsageLimitsBody,
            handler: async ({ params, body, req }) => ({
                data: await usage.setLimits(params.id, body, actor(req, params.id)),
            }),
        }),
    ];
}
