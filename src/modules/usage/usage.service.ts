import { and, count, eq, inArray, max, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import type { Deps } from '../../container.js';
import type { Executor } from '../../db/client.js';
import {
  auditLogs,
  files,
  students,
  teachers,
  tenantSettings,
  tenants,
  type FilePurpose,
} from '../../db/schema/index.js';
import type { Actor } from '../../platform/context.js';
import { recordChange } from '../../platform/record.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors.js';

const MB = 1024 * 1024;

/** How uploads are grouped on the Usage page. */
export const STORAGE_GROUPS = [
  'photos',
  'documents',
  'certificates',
  'branding',
  'payments',
  'notices',
] as const;
type StorageGroup = (typeof STORAGE_GROUPS)[number];

const GROUP_OF: Record<FilePurpose, StorageGroup> = {
  STUDENT_PHOTO: 'photos',
  STAFF_PHOTO: 'photos',
  STUDENT_DOCUMENT: 'documents',
  STAFF_DOCUMENT: 'documents',
  STUDENT_CERTIFICATE: 'certificates',
  LOGO: 'branding',
  BANNER: 'branding',
  DOCUMENT_HEADER: 'branding',
  PAYMENT_PROOF: 'payments',
  NOTICE_ATTACHMENT: 'notices',
};

const limitMb = z.number().int().min(1).max(10_000_000).nullable();
export const UsageLimitsBody = z.object({
  storage_limit_mb: limitMb.optional(),
  database_limit_mb: limitMb.optional(),
});
export const UsageQuery = z.object({ refresh: z.stringbool().optional() });

type Rows<T> = [T[], unknown];

export interface SchoolUsage {
  id: string;
  name: string;
  code: string;
  status: string;
  city: string | null;
  storage: { bytes: number; files: number; by_type: Record<StorageGroup, number> };
  database: { bytes: number; rows: number; share: number };
  students: number;
  teachers: number;
  limits: { storage_mb: number | null; database_mb: number | null };
  last_activity_at: string | null;
}

export interface UsageReport {
  generated_at: string;
  totals: {
    schools: number;
    files: number;
    storage_bytes: number;
    /** Whole database (data + indexes), as MySQL reports it. */
    database_bytes: number;
    /** Part of it held by school records (estimated); the rest is platform tables. */
    database_school_bytes: number;
  };
  schools: SchoolUsage[];
}

/**
 * Per-school usage for the Super Admin. Storage is exact (every upload is recorded with
 * its size). Database size is an estimate: MySQL reports size per table only, so each
 * table's size is shared out by the school's share of its rows (`tenant_id` counts).
 */
export class UsageService {
  private cached: { at: number; report: UsageReport } | null = null;
  private static readonly TTL_MS = 60_000;

  constructor(private readonly deps: Deps) {}

  private get db() {
    return this.deps.db;
  }

  async report(refresh = false): Promise<UsageReport> {
    const now = this.deps.clock.now().getTime();
    if (!refresh && this.cached && now - this.cached.at < UsageService.TTL_MS)
      return this.cached.report;
    const report = await this.build();
    this.cached = { at: now, report };
    return report;
  }

  private async build(): Promise<UsageReport> {
    const schools = await this.db
      .select({
        id: tenants.id,
        name: tenants.name,
        code: tenants.code,
        status: tenants.status,
        city: tenants.city,
        storageLimitMb: tenantSettings.storageLimitMb,
        databaseLimitMb: tenantSettings.databaseLimitMb,
      })
      .from(tenants)
      .leftJoin(tenantSettings, eq(tenantSettings.tenantId, tenants.id));

    const [fileRows, studentRows, teacherRows, activityRows, db] = await Promise.all([
      this.db
        .select({
          tenantId: files.tenantId,
          purpose: files.purpose,
          n: count(),
          bytes: sum(files.sizeBytes),
        })
        .from(files)
        .groupBy(files.tenantId, files.purpose),
      this.db
        .select({ tenantId: students.tenantId, n: count() })
        .from(students)
        .where(inArray(students.status, ['ADMITTED', 'ACTIVE']))
        .groupBy(students.tenantId),
      this.db
        .select({ tenantId: teachers.tenantId, n: count() })
        .from(teachers)
        .where(eq(teachers.status, 'ACTIVE'))
        .groupBy(teachers.tenantId),
      this.db
        .select({ tenantId: auditLogs.tenantId, at: max(auditLogs.createdAt) })
        .from(auditLogs)
        .groupBy(auditLogs.tenantId),
      this.databaseShares(),
    ]);

    const byTenant = <T extends { tenantId: string | null }>(rows: T[]) => {
      const m = new Map<string, T[]>();
      for (const r of rows) if (r.tenantId) m.set(r.tenantId, [...(m.get(r.tenantId) ?? []), r]);
      return m;
    };
    const filesOf = byTenant(fileRows);
    const studentsOf = new Map(studentRows.map((r) => [r.tenantId, Number(r.n)]));
    const teachersOf = new Map(teacherRows.map((r) => [r.tenantId, Number(r.n)]));
    const lastOf = new Map(activityRows.map((r) => [r.tenantId, r.at]));

    const out: SchoolUsage[] = schools.map((s) => {
      const byType = Object.fromEntries(STORAGE_GROUPS.map((g) => [g, 0])) as Record<
        StorageGroup,
        number
      >;
      let bytes = 0;
      let nFiles = 0;
      for (const f of filesOf.get(s.id) ?? []) {
        const b = Number(f.bytes ?? 0);
        byType[GROUP_OF[f.purpose]] += b;
        bytes += b;
        nFiles += Number(f.n);
      }
      const d = db.perTenant.get(s.id) ?? { bytes: 0, rows: 0 };
      const last = lastOf.get(s.id);
      return {
        id: s.id,
        name: s.name,
        code: s.code,
        status: s.status,
        city: s.city,
        storage: { bytes, files: nFiles, by_type: byType },
        database: {
          bytes: Math.round(d.bytes),
          rows: d.rows,
          share: db.schoolBytes > 0 ? d.bytes / db.schoolBytes : 0,
        },
        students: studentsOf.get(s.id) ?? 0,
        teachers: teachersOf.get(s.id) ?? 0,
        limits: { storage_mb: s.storageLimitMb ?? null, database_mb: s.databaseLimitMb ?? null },
        last_activity_at: last ? new Date(last as unknown as string).toISOString() : null,
      };
    });
    out.sort((a, b) => b.storage.bytes + b.database.bytes - (a.storage.bytes + a.database.bytes));

    return {
      generated_at: this.deps.clock.now().toISOString(),
      totals: {
        schools: out.length,
        files: out.reduce((n, s) => n + s.storage.files, 0),
        storage_bytes: out.reduce((n, s) => n + s.storage.bytes, 0),
        database_bytes: db.totalBytes,
        database_school_bytes: Math.round(db.schoolBytes),
      },
      schools: out,
    };
  }

  /** Each table's size shared out by row counts per `tenant_id`. */
  private async databaseShares() {
    const [tables] = (await this.db.execute(sql`
      SELECT t.TABLE_NAME AS name,
             COALESCE(t.DATA_LENGTH, 0) + COALESCE(t.INDEX_LENGTH, 0) AS bytes,
             EXISTS (SELECT 1 FROM information_schema.COLUMNS c
                     WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
                       AND c.COLUMN_NAME = 'tenant_id') AS scoped
      FROM information_schema.TABLES t
      WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE'`)) as unknown as Rows<{
      name: string;
      bytes: number | string;
      scoped: number | string;
    }>;

    const perTenant = new Map<string, { bytes: number; rows: number }>();
    let totalBytes = 0;
    let schoolBytes = 0;
    for (const t of tables) {
      const size = Number(t.bytes);
      totalBytes += size;
      if (Number(t.scoped) !== 1) continue;
      const [counts] = (await this.db.execute(
        sql`SELECT tenant_id AS tenantId, COUNT(*) AS n FROM ${sql.identifier(t.name)} GROUP BY tenant_id`,
      )) as unknown as Rows<{ tenantId: string | null; n: number | string }>;
      const all = counts.reduce((n, c) => n + Number(c.n), 0);
      if (all === 0) continue;
      for (const c of counts) {
        if (!c.tenantId) continue; // platform rows (e.g. system roles)
        const share = (Number(c.n) / all) * size;
        const cur = perTenant.get(c.tenantId) ?? { bytes: 0, rows: 0 };
        cur.bytes += share;
        cur.rows += Number(c.n);
        perTenant.set(c.tenantId, cur);
        schoolBytes += share;
      }
    }
    return { perTenant, totalBytes, schoolBytes };
  }

  async setLimits(tenantId: string, input: z.infer<typeof UsageLimitsBody>, actor: Actor) {
    await this.db.transaction(async (tx) => {
      const [before] = await tx
        .select({
          storage: tenantSettings.storageLimitMb,
          database: tenantSettings.databaseLimitMb,
        })
        .from(tenantSettings)
        .where(eq(tenantSettings.tenantId, tenantId))
        .for('update');
      if (!before) throw new NotFoundError('School');
      const next = {
        storage: input.storage_limit_mb === undefined ? before.storage : input.storage_limit_mb,
        database: input.database_limit_mb === undefined ? before.database : input.database_limit_mb,
      };
      await tx
        .update(tenantSettings)
        .set({ storageLimitMb: next.storage, databaseLimitMb: next.database })
        .where(eq(tenantSettings.tenantId, tenantId));
      await recordChange(tx, actor, tenantId, {
        action: 'SCHOOL_USAGE_LIMITS_UPDATED',
        entityType: 'tenant',
        entityId: tenantId,
        before: { storage_limit_mb: before.storage, database_limit_mb: before.database },
        after: { storage_limit_mb: next.storage, database_limit_mb: next.database },
      });
    });
    this.cached = null;
    return (await this.report(true)).schools.find((s) => s.id === tenantId) ?? null;
  }
}

/**
 * Refuses an upload that would take the school past its storage limit. Call before
 * writing the bytes. Schools without a limit are never blocked.
 */
export async function assertStorageAvailable(ex: Executor, tenantId: string, addBytes: number) {
  const [s] = await ex
    .select({ limit: tenantSettings.storageLimitMb })
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId));
  if (!s?.limit) return;
  const [used] = await ex
    .select({ bytes: sum(files.sizeBytes) })
    .from(files)
    .where(and(eq(files.tenantId, tenantId)));
  const usedBytes = Number(used?.bytes ?? 0);
  if (usedBytes + addBytes > s.limit * MB)
    throw new BusinessRuleError(
      'PLAN_LIMIT_REACHED',
      `This school has used its ${formatMb(s.limit)} of file storage. Remove old files or ask the platform team to raise the limit.`,
      { limit: 'STORAGE', limit_mb: s.limit, used_bytes: usedBytes },
    );
}

function formatMb(mb: number) {
  return mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}
