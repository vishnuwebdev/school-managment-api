import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Deps } from './container.js';
import { healthRouter } from './http/health.js';
import { errorHandler, notFoundHandler } from './http/middleware/error-handler.js';
import { requestId } from './http/middleware/request-id.js';
import { buildOpenApiDocument } from './http/openapi.js';
import { createPipeline } from './http/pipeline.js';
import { mountRoutes, type RouteDef } from './http/route.js';
import { platformUsageRoutes } from './modules/usage/usage.routes.js';
import { UsageService } from './modules/usage/usage.service.js';
import { MonitoringRecorder } from './modules/monitoring/recorder.js';
import { MonitoringService } from './modules/monitoring/monitoring.service.js';
import { RequestLogService } from './modules/monitoring/logs.service.js';
import { InsightsService } from './modules/monitoring/insights.service.js';
import {
  platformMonitoringRoutes,
  telemetryRoutes,
} from './modules/monitoring/monitoring.routes.js';
import { academicRoutes } from './modules/academic/academic.routes.js';
import { roleRoutes } from './modules/access/roles.routes.js';
import { attendanceRoutes } from './modules/attendance/attendance.routes.js';
import { feeRoutes } from './modules/fees/fees.routes.js';
import { learnerFeeRoutes } from './modules/fees/learner-fees.routes.js';
import { examRoutes } from './modules/exams/exams.routes.js';
import { timetableRoutes } from './modules/timetable/timetable.routes.js';
import { studentRoutes } from './modules/students/students.routes.js';
import { teacherRoutes } from './modules/teachers/teachers.routes.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { billingRoutes } from './modules/billing/billing.routes.js';
import { schoolPaymentRoutes } from './modules/school-payments/school-payments.routes.js';
import { emailRoutes } from './modules/email/email.routes.js';
import { emailManageRoutes } from './modules/email/manage.routes.js';
import { publicEmailRoutes } from './modules/email/public.js';
import { emailServerRoutes } from './modules/email/servers.routes.js';
import { planRoutes } from './modules/plans/plans.routes.js';
import { catalogRoutes } from './modules/catalog/catalog.routes.js';
import { authRoutes } from './modules/identity/auth.routes.js';
import { memberRoutes, platformUserRoutes } from './modules/members/members.routes.js';
import {
  currentTenantRoutes,
  platformTenantRoutes,
  publicTenantRoutes,
} from './modules/tenants/tenants.routes.js';
import { DOCUMENT_TYPES } from './modules/files/file-validation.js';
import { calendarRoutes } from './modules/calendar/calendar.routes.js';
import { teacherAttendanceRoutes } from './modules/teachers/teacher-attendance.routes.js';
import { studentConfigRoutes } from './modules/students/config.routes.js';
import { staffReportRoutes } from './modules/teachers/staff-reports.routes.js';
import { staffImportRoutes } from './modules/teachers/import.routes.js';
import { IMPORT_CONTENT_TYPES } from './modules/teachers/import.service.js';
import { staffDocumentRoutes } from './modules/teachers/documents.routes.js';
import { studentDocumentRoutes } from './modules/students/documents.routes.js';
import { STUDENT_IMPORT_XLSX } from './modules/students/import.service.js';
import { classOverviewRoutes } from './modules/academic/overview.routes.js';
import { studentCertificateRoutes } from './modules/students/certificates.routes.js';
import { studentReportRoutes } from './modules/students/reports.routes.js';
import { studentImportRoutes } from './modules/students/import.routes.js';
import { studentExitRoutes } from './modules/students/exits.routes.js';
import { schoolSetupRoutes } from './modules/tenants/school-setup.routes.js';
import { ALLOWED_IMAGE_TYPES } from './modules/tenants/school-setup.service.js';
import { teacherAppRoutes } from './modules/teacher-app/teacher-app.routes.js';
import { teacherExamRoutes } from './modules/teacher-app/teacher-exams.routes.js';
import {
  teacherAppNotificationRoutes,
  teacherNotificationRoutes,
} from './modules/teacher-notifications/teacher-notifications.routes.js';
import { examRemarkRoutes, teacherRemarkRoutes } from './modules/exams/remarks.routes.js';
import { noticeRoutes, teacherNoticeRoutes } from './modules/notices/notices.routes.js';
import { guardianAccessRoutes } from './modules/parent-app/guardian-access.routes.js';
import { parentAppRoutes } from './modules/parent-app/parent-app.routes.js';
import { parentRequestRoutes } from './modules/parent-app/parent-requests.routes.js';
import { rollNumberRoutes } from './modules/students/roll-numbers.js';
import { dashboardRoutes } from './modules/dashboard/dashboard.routes.js';
import type { Services } from './services.js';
import { isSimpleMode, SIMPLE_MODE_HIDDEN_PATHS } from './catalog/product-mode.js';

export interface AppOptions {
  /** Extra routes (used by tests to exercise the pipeline). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extraRoutes?: RouteDef<any, any, any>[];
  /** Record traffic and errors for the Monitoring page (default: on, except in tests). */
  monitoring?: boolean;
}

export function createApp(deps: Deps, svc: Services, opts: AppOptions = {}): Express {
  const app = express();
  app.disable('x-powered-by');
  if (deps.env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use(helmet());
  const origins = deps.env.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: origins.length ? origins : false,
      credentials: false,
      exposedHeaders: ['X-Request-Id'],
    }),
  );
  app.use(requestId);
  // Monitoring: counts every API call per school / app / section, and captures failures.
  const recorder = new MonitoringRecorder(deps);
  const monitoringOn = opts.monitoring ?? deps.env.NODE_ENV !== 'test';
  if (monitoringOn) {
    recorder.start();
    app.use(recorder.middleware());
  }
  app.locals.monitoring = recorder;
  app.use(express.json({ limit: '1mb' }));
  // Branding images arrive as the raw request body (no multipart parser needed).
  app.use(
    '/api/v1/tenants/current/branding',
    express.raw({ type: ALLOWED_IMAGE_TYPES, limit: '6mb' }),
  );
  // So is the agency email logo (all image types, so WebP/SVG get a clear "use PNG or JPEG" error).
  app.use('/api/v1/platform/email/logo', express.raw({ type: ALLOWED_IMAGE_TYPES, limit: '6mb' }));
  // Email attachments: any type here; email/attachments.ts checks what the bytes really are.
  for (const path of ['/api/v1/email/attachments', '/api/v1/platform/email/attachments'])
    app.use(path, express.raw({ type: () => true, limit: '11mb' }));
  // Student photos and documents are raw bodies too.
  app.use(
    '/api/v1/students',
    express.raw({
      type: [...DOCUMENT_TYPES, STUDENT_IMPORT_XLSX],
      limit: '6mb',
    }),
  );
  // Proof of payment is a raw file body too.
  app.use(
    '/api/v1/fees',
    express.raw({
      type: [...DOCUMENT_TYPES, 'text/csv', 'application/vnd.ms-excel'],
      limit: '6mb',
    }),
  );
  // Notice attachments (office and teacher app) are raw bodies too.
  for (const path of ['/api/v1/notices', '/api/v1/teacher/notices'])
    app.use(path, express.raw({ type: [...DOCUMENT_TYPES], limit: '6mb' }));
  app.use(
    '/api/v1/teachers',
    express.raw({
      type: [...DOCUMENT_TYPES, ...IMPORT_CONTENT_TYPES],
      limit: '6mb',
    }),
  );
  if (deps.env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger: deps.log,
        genReqId: (req) => req.ctx.meta.requestId,
        customProps: (req) => ({
          tenant_id: req.ctx?.tenant?.tenantId,
          user_id: req.ctx?.principal?.userId,
        }),
      }),
    );
  }

  app.use(healthRouter(deps));

  const pipeline = createPipeline(deps, svc);
  const api = Router();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const routes: RouteDef<any, any, any>[] = [
    ...authRoutes(svc.auth),
    ...publicTenantRoutes(svc.tenants),
    ...currentTenantRoutes(svc.tenants),
    ...schoolSetupRoutes(svc.schoolSetup),
    ...memberRoutes(svc.members),
    ...roleRoutes(svc.roles),
    ...catalogRoutes(deps, svc.entitlements),
    ...planRoutes(svc.plans),
    ...billingRoutes(svc.billing),
    ...schoolPaymentRoutes(svc.schoolPayments),
    ...emailRoutes(svc.email),
    ...emailManageRoutes(deps),
    ...publicEmailRoutes(deps),
    ...emailServerRoutes(deps),
    ...auditRoutes(deps),
    ...classOverviewRoutes(svc.classOverview),
    ...academicRoutes(svc.academic),
    ...studentDocumentRoutes(svc.studentDocuments),
    ...studentExitRoutes(svc.studentExits),
    ...staffImportRoutes(svc.staffImport),
    ...staffReportRoutes(svc.staffReports),
    ...staffDocumentRoutes(svc.staffDocuments, svc.staffLookups),
    ...teacherAttendanceRoutes(svc.teacherAttendance, svc.teacherRegister),
    ...calendarRoutes(svc.calendar),
    ...studentImportRoutes(svc.studentImport),
    ...studentReportRoutes(svc.studentReports),
    ...studentCertificateRoutes(svc.studentCertificates),
    ...studentConfigRoutes(svc.studentConfig, svc.students),
    ...studentRoutes(svc.students, svc.enrollments, svc.guardians, svc.admissions, deps),
    ...teacherRoutes(svc.teachers, svc.qualifications, svc.assignments, svc.classTeachers, deps),
    ...attendanceRoutes(
      svc.attendanceConfig,
      svc.attendanceSessions,
      svc.attendanceCorrections,
      svc.attendanceReports,
    ),
    ...timetableRoutes(svc.timetableConfig, svc.timetablePeriods, svc.timetableViews),
    ...examRoutes(svc.exams, svc.examTimetable, svc.reportCards),
    ...teacherAppRoutes({
      app: svc.teacherApp,
      pins: svc.pins,
      teachers: svc.teachers,
      qualifications: svc.qualifications,
      assignments: svc.assignments,
      attendanceConfig: svc.attendanceConfig,
      attendanceSessions: svc.attendanceSessions,
      attendanceReports: svc.attendanceReports,
      attendanceCorrections: svc.attendanceCorrections,
      staffDocuments: svc.staffDocuments,
      timetableViews: svc.timetableViews,
      calendar: svc.calendar,
      students: svc.students,
      guardians: svc.guardians,
      enrollments: svc.enrollments,
      exams: svc.exams,
      teacherAttendance: svc.teacherAttendance,
      db: deps.db,
      clock: deps.clock,
    }),
    ...teacherExamRoutes(svc.teacherExams),
    ...teacherAppNotificationRoutes(svc.teacherNotifications, svc.teacherApp),
    ...teacherNotificationRoutes(svc.teacherNotifications),
    ...examRemarkRoutes(svc.examRemarks),
    ...teacherRemarkRoutes(svc.examRemarks, svc.teacherApp),
    ...noticeRoutes(svc.notices),
    ...teacherNoticeRoutes({
      notices: svc.notices,
      app: svc.teacherApp,
      classTeachers: svc.classTeachers,
      remarks: svc.examRemarks,
      db: deps.db,
    }),
    ...guardianAccessRoutes(svc.guardianAccess),
    ...rollNumberRoutes(svc.rollNumbers),
    ...dashboardRoutes(svc.dashboard),
    ...parentAppRoutes(svc.parentApp, svc.notices),
    ...parentRequestRoutes(svc.parentRequests, svc.parentApp),
    ...learnerFeeRoutes(svc.learnerFees),
    ...feeRoutes({
      config: svc.feeConfig,
      assignments: svc.feeAssignments,
      demands: svc.feeDemands,
      adjustments: svc.feeAdjustments,
      payments: svc.feePayments,
      refunds: svc.feeRefunds,
      reports: svc.feeReports,
      documents: svc.feeDocuments,
      reconciliation: svc.feeReconciliation,
      arrears: svc.feeArrears,
    }),
    ...platformTenantRoutes(svc.tenants, svc.entitlements),
    ...platformUserRoutes(svc.members),
    ...platformUsageRoutes(new UsageService(deps)),
    ...platformMonitoringRoutes(
      new MonitoringService(deps, recorder),
      new RequestLogService(deps, recorder),
      new InsightsService(deps, recorder),
    ),
    ...telemetryRoutes({ recorder, tokens: svc.tokens, db: deps.db }),
    ...(opts.extraRoutes ?? []),
  ];
  // Simple mode: sub-users, roles, plans, subscriptions and billing are switched off (code kept).
  const served = isSimpleMode(deps.env)
    ? routes.filter((r) => !SIMPLE_MODE_HIDDEN_PATHS.some((re) => re.test(r.path)))
    : routes;
  mountRoutes(api, served, pipeline);
  app.use('/api/v1', api);

  const docsEnabled = deps.env.DOCS_ENABLED ?? deps.env.NODE_ENV !== 'production';
  if (docsEnabled) {
    app.get('/openapi.json', (_req, res) => {
      res.json(buildOpenApiDocument());
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler(deps.log));
  return app;
}
