import type { Request } from 'express';
import { defineRoute } from '../../http/route.js';
import { actorFrom, type Actor } from '../../platform/context.js';
import { NotFoundError } from '../../shared/errors.js';
import { MailSettingsBody, TenantIdParams, TestEmailBody } from './email.schemas.js';
import type { EmailService } from './email.service.js';

const T_PLATFORM = ['Platform · Email'];
const SETTINGS = ['platform.email.settings.manage'];

export function emailRoutes(svc: EmailService) {
  const platformActor = (req: Request): Actor => ({ ...actorFrom(req.ctx), tenantId: null });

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
      method: 'get',
      path: '/e/logo/:tenantId',
      summary: 'A school’s logo for email headers (public)',
      tags: ['Email · Public'],
      access: 'public',
      params: TenantIdParams,
      handler: async ({ params, res }) => {
        const logo = await svc.logo(params.tenantId);
        if (!logo) throw new NotFoundError('Logo');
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
