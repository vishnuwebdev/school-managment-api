import { sql } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import type { Executor } from '../../db/client.js';
import { recordAudit } from '../../platform/audit.js';
import type { Actor } from '../../platform/context.js';
import { BusinessRuleError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { ADMIN_PANEL_ROLES } from '../../catalog/product-mode.js';

type Rows<T> = [T[], unknown];
type Header = { affectedRows?: number };

/**
 * What a school keeps when its data is wiped: what exists right after it is set up (the school,
 * its profile, branding, plan and billing, settings, history and logs). Every other table with a
 * `tenant_id` column is emptied for the school -- found from the live database, so a table added
 * later is wiped without changing this file.
 */
export const KEEP_TABLES = new Set([
  'tenants',
  'tenant_settings',
  'tenant_status_history',
  'school_requests',
  'tenant_profiles',
  'tenant_bank_accounts',
  'tenant_registrations',
  'subscriptions',
  'subscription_items',
  'subscription_invoices',
  'subscription_payments',
  'entitlements',
  'roles',
  // History and platform monitoring.
  'audit_logs',
  'outbox_events',
  'activity_hourly',
  'activity_users_daily',
  'error_issue_daily',
  'error_events',
  'request_logs',
  // Settings rows made on first use; their services cache "already made" per process.
  'timetable_settings',
  'attendance_settings',
  'attendance_statuses',
  'fee_settings',
  // The school's email set-up and its sent-mail log.
  'email_messages',
  'email_templates',
  'email_subscribers',
  'email_mailings',
  'email_mailing_runs',
  'email_queries',
]);

/** Wiped row by row, keeping the School Admin's login / the branding images. */
const PARTIAL = new Set([
  'memberships',
  'role_assignments',
  'invitations',
  'app_pins',
  'files',
  'user_sessions',
]);
const BRANDING = ['LOGO', 'BANNER', 'DOCUMENT_HEADER'];

const ident = (name: string) => {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unexpected table name ${name}`);
  return sql.raw(`\`${name}\``);
};
const affected = (r: unknown) => (r as [Header])[0]?.affectedRows ?? 0;

/**
 * Empties one school back to "just set up" (testing only; needs ALLOW_SCHOOL_WIPE=true).
 * One transaction; foreign-key checks are off inside it so tables can be emptied in any order,
 * and switched back on before the connection goes back to the pool.
 */
export async function wipeSchoolData(
  deps: Deps,
  tenantId: string,
  confirmCode: string,
  actor: Actor,
) {
  if (!deps.env.ALLOW_SCHOOL_WIPE)
    throw new BusinessRuleError(
      'OPERATION_NOT_ALLOWED',
      'Wiping school data is switched off on this server (ALLOW_SCHOOL_WIPE).',
    );

  const removedFiles: string[] = [];
  const deleted = await deps.db.transaction(async (tx: Executor) => {
    const [[school]] = (await tx.execute(
      sql`SELECT code FROM tenants WHERE id = ${tenantId} FOR UPDATE`,
    )) as unknown as Rows<{ code: string }>;
    if (!school) throw new NotFoundError('School');
    if (confirmCode.trim().toLowerCase() !== school.code.toLowerCase())
      throw new ValidationError('Type the school code to confirm', {
        location: 'body',
        issues: [{ path: 'confirm_code', message: `Type ${school.code} to confirm` }],
      });

    const [admins] = (await tx.execute(sql`
      SELECT DISTINCT ra.membership_id AS id FROM role_assignments ra
      JOIN roles r ON r.id = ra.role_id
      WHERE ra.tenant_id = ${tenantId} AND r.code = ${ADMIN_PANEL_ROLES.school}`)) as unknown as Rows<{
      id: string;
    }>;
    // A value no membership has, so NOT IN (...) is never empty.
    const keep = admins.length ? admins.map((a) => a.id) : ['-'];
    const keepList = sql.join(
      keep.map((id) => sql`${id}`),
      sql`, `,
    );

    const [tables] = (await tx.execute(sql`
      SELECT TABLE_NAME AS name FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'tenant_id'
      ORDER BY TABLE_NAME`)) as unknown as Rows<{ name: string }>;

    const counts: Record<string, number> = {};
    await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
    try {
      // Sign out everyone whose login is removed (sessions have no tenant_id of their own).
      counts.user_sessions = affected(
        await tx.execute(sql`DELETE FROM user_sessions WHERE membership_id IN
          (SELECT id FROM memberships WHERE tenant_id = ${tenantId} AND id NOT IN (${keepList}))`),
      );
      counts.memberships = affected(
        await tx.execute(
          sql`DELETE FROM memberships WHERE tenant_id = ${tenantId} AND id NOT IN (${keepList})`,
        ),
      );
      for (const t of ['role_assignments', 'invitations', 'app_pins'])
        counts[t] = affected(
          await tx.execute(
            sql`DELETE FROM ${ident(t)} WHERE tenant_id = ${tenantId} AND membership_id NOT IN (${keepList})`,
          ),
        );

      const branding = sql.join(
        BRANDING.map((p) => sql`${p}`),
        sql`, `,
      );
      const [files] = (await tx.execute(sql`
        SELECT storage_key AS k FROM files WHERE tenant_id = ${tenantId} AND purpose NOT IN (${branding})`)) as unknown as Rows<{
        k: string;
      }>;
      removedFiles.push(...files.map((f) => f.k));
      counts.files = affected(
        await tx.execute(
          sql`DELETE FROM files WHERE tenant_id = ${tenantId} AND purpose NOT IN (${branding})`,
        ),
      );

      for (const { name } of tables) {
        if (KEEP_TABLES.has(name) || PARTIAL.has(name)) continue;
        counts[name] = affected(
          await tx.execute(sql`DELETE FROM ${ident(name)} WHERE tenant_id = ${tenantId}`),
        );
      }
    } finally {
      await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 1`);
    }

    const nonZero = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
    await recordAudit(tx, actor, {
      tenantId,
      action: 'TENANT_DATA_WIPED',
      entityType: 'tenant',
      entityId: tenantId,
      after: { deleted: nonZero },
    });
    return nonZero;
  });

  // Uploaded files go after the commit; a file that fails to delete is only left on disk.
  await Promise.all(removedFiles.map((k) => deps.storage.delete(k).catch(() => undefined)));
  return { deleted, total: Object.values(deleted).reduce((a, n) => a + n, 0) };
}
