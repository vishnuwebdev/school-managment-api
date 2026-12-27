import { and, eq, inArray } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import {
  academicSections,
  academicYears,
  teachers,
  timetableDayOverrides,
  users,
  timetablePeriods,
} from '../../db/schema/index.js';
import type { Principal } from '../../platform/context.js';
import { AuthorizationError, ValidationError } from '../../shared/errors.js';
import { verifyPassword } from '../identity/password.js';
import type { ReportService } from '../attendance/reports.service.js';
import type { Caller } from '../attendance/support.js';
import type { ClassTeacherService } from '../teachers/class-teachers.service.js';
import { fullName } from '../teachers/support.js';
import type { ViewService } from '../timetable/views.service.js';

/** The signed-in teacher's own record, as the teacher app needs it everywhere. */
export interface MyTeacher {
  id: string;
  teacherNumber: string;
  fullName: string;
  firstName: string;
  preferredName: string | null;
  status: string;
}

/**
 * Screen-shaped reads for the teacher app. Everything here composes existing
 * services, so scope and business rules stay where they are; nothing in this
 * class writes data.
 */
export class TeacherAppService {
  constructor(
    private readonly deps: Deps,
    private readonly classTeachers: ClassTeacherService,
    private readonly attendanceReports: ReportService,
    private readonly timetableViews: ViewService,
  ) {}

  /**
   * The teacher record linked to this membership. The teacher app is for
   * teachers only: a school user without one (or one who has left) gets 403
   * NOT_A_TEACHER, whatever their role.
   */
  async myTeacher(tenantId: string, principal: Principal): Promise<MyTeacher> {
    const [t] = await this.deps.db
      .select()
      .from(teachers)
      .where(
        and(
          eq(teachers.tenantId, tenantId),
          eq(teachers.membershipId, principal.membershipId),
          inArray(teachers.status, ['ACTIVE', 'ON_LEAVE']),
        ),
      );
    if (!t)
      throw new AuthorizationError(
        'NOT_A_TEACHER',
        'The teacher app is only for teachers. Your account isn’t linked to an active teacher record.',
      );
    return {
      id: t.id,
      teacherNumber: t.teacherNumber,
      fullName: fullName(t),
      firstName: t.firstName,
      preferredName: t.preferredName,
      status: t.status,
    };
  }

  /** Forgot PIN while signed in: confirm it is me with my account password. */
  async checkPassword(userId: string, password: string) {
    const [u] = await this.deps.db
      .select({ hash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId));
    if (!u?.hash || !(await verifyPassword(u.hash, password)))
      throw new ValidationError('That password isn’t right', {
        location: 'body',
        issues: [{ path: 'password', message: 'That password isn’t right' }],
      });
  }

  /** Classes I teach or am class teacher of (active / upcoming years): who class events reach. */
  async myClassIds(tenantId: string, principal: Principal): Promise<string[]> {
    const mine = await this.classTeachers.mine(tenantId, principal);
    return [
      ...new Set([...mine.class_teacher_of, ...mine.teaching].map((x) => String(x.class_id))),
    ];
  }

  /**
   * Sections where I have a period on the timetable (live years): my own periods
   * and weekday overrides that give me the period. A period for a whole class
   * (no section) counts for every section of that class.
   */
  async scheduledSectionIds(tenantId: string, teacherId: string): Promise<Set<string>> {
    const db = this.deps.db;
    const live = inArray(academicYears.status, ['ACTIVE', 'UPCOMING']);
    const fields = {
      sectionId: timetablePeriods.academicSectionId,
      classId: timetablePeriods.academicClassId,
      yearId: timetablePeriods.academicYearId,
    };
    const [own, overridden] = await Promise.all([
      db
        .select(fields)
        .from(timetablePeriods)
        .innerJoin(academicYears, eq(academicYears.id, timetablePeriods.academicYearId))
        .where(
          and(
            eq(timetablePeriods.tenantId, tenantId),
            eq(timetablePeriods.teacherId, teacherId),
            eq(timetablePeriods.status, 'ACTIVE'),
            live,
          ),
        ),
      db
        .select(fields)
        .from(timetableDayOverrides)
        .innerJoin(
          timetablePeriods,
          and(
            eq(timetablePeriods.tenantId, timetableDayOverrides.tenantId),
            eq(timetablePeriods.id, timetableDayOverrides.periodId),
          ),
        )
        .innerJoin(academicYears, eq(academicYears.id, timetablePeriods.academicYearId))
        .where(
          and(
            eq(timetableDayOverrides.tenantId, tenantId),
            eq(timetableDayOverrides.teacherId, teacherId),
            eq(timetableDayOverrides.kind, 'LESSON'),
            eq(timetablePeriods.status, 'ACTIVE'),
            live,
          ),
        ),
    ]);
    const out = new Set<string>();
    const wholeClasses: { classId: string; yearId: string }[] = [];
    for (const r of [...own, ...overridden]) {
      if (r.sectionId) out.add(r.sectionId);
      else if (r.classId && r.yearId) wholeClasses.push({ classId: r.classId, yearId: r.yearId });
    }
    for (const w of wholeClasses) {
      const secs = await db
        .select({ id: academicSections.id })
        .from(academicSections)
        .where(
          and(
            eq(academicSections.tenantId, tenantId),
            eq(academicSections.classId, w.classId),
            eq(academicSections.academicYearId, w.yearId),
          ),
        );
      for (const x of secs) out.add(x.id);
    }
    return out;
  }

  /** Today: my lessons and the daily register state of every class I can mark. */
  async today(c: Caller, date: string | undefined) {
    const me = await this.myTeacher(c.tenantId, c.principal);
    const [lessons, registers] = await Promise.all([
      this.timetableViews.myDay(c.tenantId, { date }, c.principal),
      this.attendanceReports.today(c, { date }),
    ]);
    return {
      date: registers.date,
      teacher: { id: me.id, full_name: me.fullName, first_name: me.preferredName ?? me.firstName },
      lessons,
      registers: registers.sections,
      register_totals: registers.totals,
    };
  }

  /**
   * My classes: sections where I have a timetable period or am class teacher, with today's
   * register state and the subjects I teach there.
   */
  async classes(c: Caller) {
    const me = await this.myTeacher(c.tenantId, c.principal);
    const [mine, registers, scheduled] = await Promise.all([
      this.classTeachers.mine(c.tenantId, c.principal),
      this.attendanceReports.today(c, {}),
      this.scheduledSectionIds(c.tenantId, me.id),
    ]);
    const classTeacherOf = new Set(mine.class_teacher_of.map((x) => x.section_id));
    // Product owner, 26 Oct 2026: My classes lists only sections where I have a
    // period on the timetable, plus the section I am class teacher of.
    // shortcut: the teacher app takes registers per section only; classes without sections are
    // marked in the admin panel until the app learns them.
    const shown = registers.sections.flatMap((s) =>
      s.section && (scheduled.has(String(s.section.id)) || classTeacherOf.has(String(s.section.id)))
        ? [{ ...s, section: s.section }]
        : [],
    );
    const subjectsFor = (sectionId: string, classId: string) =>
      mine.teaching
        .filter(
          (t) => t.section_id === sectionId || (t.section_id === null && t.class_id === classId),
        )
        .map((t) => ({ assignment_id: t.assignment_id, role: t.role, subject: t.subject }));
    return {
      date: registers.date,
      classes: shown.map((s) => ({
        section: s.section,
        class: s.class,
        is_class_teacher: classTeacherOf.has(String(s.section.id)),
        subjects: subjectsFor(String(s.section.id), String(s.class.id)),
        register: {
          session_id: s.session_id,
          state: s.state,
          roster_size: s.roster_size,
          marked_count: s.marked_count,
        },
      })),
    };
  }
}
