import type {
  IAIService,
  IAuditRepository,
  INotificationService,
  IReportRepository,
} from '@/services/interfaces';
import type {
  CreateReportInput,
  ItemReport,
  PaginatedReports,
  PrivateReportSecrets,
  ReportFilter,
  ReportStatus,
} from '@/types/report';
import type { VerificationQuestionItem } from '@/types/verification';
import { MAX_REPORTS_PER_PAGE } from '@/config/constants';
import { createReportSchema } from '@/schemas';
import { runStagedMatchingPipeline } from '@/services/matching/matchingEngine';
import { AppError } from '@/utils/errors';
import { fuzzLocationForPublic, maskDisplayName, redactSensitivePII } from '@/utils/privacy';
import { assertReportStatusTransition } from '@/utils/reportStatus';
import { normalizeForComparison, sanitizeStringArray, sanitizeText } from '@/utils/sanitization';
import type { DemoStore } from './demoStore';

interface DemoReportDeps {
  store: DemoStore;
  ai: IAIService;
  notifications: INotificationService;
  audit: IAuditRepository;
}

export function createDemoReportRepository({
  store,
  ai,
  notifications,
  audit,
}: DemoReportDeps): IReportRepository {
  const reportsRepo: IReportRepository = {
    async listReports(filter: ReportFilter): Promise<PaginatedReports> {
      const page = Math.max(1, filter.page ?? 1);
      const pageSize = Math.min(24, Math.max(1, filter.pageSize ?? MAX_REPORTS_PER_PAGE));

      let list = store.getState().reports.filter((r) => r.status !== 'deactivated');

      if (filter.ownerUid) {
        list = store.getState().reports.filter((r) => r.ownerUid === filter.ownerUid);
      }
      if (filter.kind && filter.kind !== 'all') {
        list = list.filter((r) => r.kind === filter.kind);
      }
      if (filter.category && filter.category !== 'all') {
        list = list.filter((r) => r.category === filter.category);
      }
      if (filter.status && filter.status !== 'all') {
        list = list.filter((r) => r.status === filter.status);
      }
      if (filter.searchQuery && filter.searchQuery.trim().length > 0) {
        const q = normalizeForComparison(filter.searchQuery);
        const terms = q.split(' ').filter(Boolean);
        list = list.filter((r) => {
          const hay = normalizeForComparison(
            [
              r.title,
              r.description,
              r.brand ?? '',
              r.primaryColor,
              r.secondaryColor ?? '',
              r.location.areaLabel,
              ...r.distinctiveFeatures,
              ...(r.aiAnalysis?.semanticKeywords ?? []),
            ].join(' '),
          );
          return terms.every((term) => hay.includes(term));
        });
      }

      list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const total = list.length;
      const start = (page - 1) * pageSize;
      const items = list.slice(start, start + pageSize);

      return {
        items,
        total,
        page,
        pageSize,
        hasMore: start + pageSize < total,
      };
    },

    async getReportById(id) {
      return store.getState().reports.find((r) => r.id === id) ?? null;
    },

    async createReport(actorUid, actorName, input: CreateReportInput): Promise<ItemReport> {
      store.requireUser(actorUid);
      const parsed = createReportSchema.safeParse(input);
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid report fields.',
        );
      }

      const data = parsed.data;
      const now = new Date().toISOString();
      const id = `rep_${data.kind}_${Date.now().toString(36)}`;

      const aiAnalysis =
        input.aiAnalysis ??
        (await ai.analyzeReport({
          title: data.title,
          description: data.description,
          categoryHint: data.category,
          colorHint: data.primaryColor,
          ...(data.brand ? { brandHint: data.brand } : {}),
          ...(data.imageUrl ? { imageUrl: data.imageUrl } : {}),
        }));

      const cleanDescription = redactSensitivePII(sanitizeText(data.description));
      const fuzzedLocation = fuzzLocationForPublic(
        data.location.approxLat,
        data.location.approxLng,
        data.location.areaLabel,
        data.location.venueType,
        {
          accuracyMeters: data.location.accuracyMeters,
          confirmedByUser: data.location.confirmedByUser,
          locationSource: data.location.locationSource,
        },
      );

      const newReport: ItemReport = {
        id,
        ownerUid: actorUid,
        ownerDisplayName: maskDisplayName(actorName),
        kind: data.kind,
        status: 'active',
        title: redactSensitivePII(sanitizeText(data.title)),
        category: data.category,
        description: cleanDescription,
        ...(data.brand ? { brand: sanitizeText(data.brand) } : {}),
        primaryColor: sanitizeText(data.primaryColor),
        ...(data.secondaryColor ? { secondaryColor: sanitizeText(data.secondaryColor) } : {}),
        distinctiveFeatures: sanitizeStringArray(data.distinctiveFeatures),
        eventDate: data.eventDate,
        location: fuzzedLocation,
        ...(data.imageUrl ? { imageUrl: data.imageUrl } : {}),
        ...(data.imageAlt ? { imageAlt: sanitizeText(data.imageAlt) } : {}),
        contactPreference: data.contactPreference,
        ...(data.handoverPreference
          ? { handoverPreference: redactSensitivePII(sanitizeText(data.handoverPreference)) }
          : {}),
        aiAnalysis,
        createdAt: now,
        updatedAt: now,
      };

      store.getState().reports.unshift(newReport);

      // Store private verification answers separately (never attached to public report)
      const prompts = data.privateVerification?.questions ?? [];
      if (prompts.length > 0 || data.privateVerification?.privateSerialOrMark) {
        const secretRecord: PrivateReportSecrets = {
          reportId: id,
          ownerUid: actorUid,
          ...(data.privateVerification?.privateSerialOrMark
            ? { privateSerialOrMark: sanitizeText(data.privateVerification.privateSerialOrMark) }
            : {}),
          verificationPrompts: prompts.map((p, idx) => ({
            id: `q_${id}_${idx + 1}`,
            question: sanitizeText(p.question),
            expectedHintNormalized: normalizeForComparison(p.expectedAnswer),
          })),
          updatedAt: now,
        };
        store.getState().secrets.push(secretRecord);
      }

      // Run staged matching pipeline automatically against opposite reports
      const candidateMatches = runStagedMatchingPipeline(newReport, store.getState().reports, {
        executionMode: 'demo_simulation',
      });

      if (candidateMatches.length > 0) {
        newReport.status = 'matched';
        for (const match of candidateMatches) {
          store.getState().matches.push(match);
          const counterpartUid =
            newReport.kind === 'found' ? match.lostOwnerUid : match.foundOwnerUid;
          const counterpartReportId =
            newReport.kind === 'found' ? match.lostReportId : match.foundReportId;

          const counterpart = store.getState().reports.find((r) => r.id === counterpartReportId);
          if (counterpart && counterpart.status === 'active') {
            counterpart.status = 'matched';
            counterpart.updatedAt = now;
          }

          await notifications.createNotification({
            recipientUid: counterpartUid,
            type: 'match_found',
            title: `Potential match (${match.heuristicScore}/100 heuristic) detected`,
            message: `A newly submitted ${newReport.kind} report ("${newReport.title}") may match your item.`,
            linkTo: `/reports/${counterpartReportId}`,
          });
        }
      }

      await audit.record({
        actorUid,
        action: 'create_report',
        targetType: 'report',
        targetId: id,
        metadata: { kind: newReport.kind, matchesGenerated: candidateMatches.length },
      });

      store.commit();
      return newReport;
    },

    async updateReportStatus(actorUid, reportId, nextStatus: ReportStatus) {
      const actor = store.requireUser(actorUid);
      const report = store.getState().reports.find((r) => r.id === reportId);
      if (!report) {
        throw new AppError('NOT_FOUND', 'Report not found.');
      }
      if (report.ownerUid !== actorUid && actor.role !== 'admin') {
        throw new AppError('FORBIDDEN', 'You can only modify your own reports.');
      }
      assertReportStatusTransition(report.status, nextStatus);
      report.status = nextStatus;
      report.updatedAt = new Date().toISOString();
      store.commit();
      return report;
    },

    async deactivateReport(actorUid, reportId) {
      return reportsRepo.updateReportStatus(actorUid, reportId, 'deactivated');
    },

    async getPrivateQuestions(reportId): Promise<VerificationQuestionItem[]> {
      const secret = store.getState().secrets.find((s) => s.reportId === reportId);
      if (!secret || secret.verificationPrompts.length === 0) {
        return [
          {
            id: `q_default_${reportId}`,
            question:
              'Describe a hidden or unique identifying detail (sticker, scratch, contents, or serial suffix) not visible publicly.',
          },
        ];
      }
      // Security: return ONLY question text & id; NEVER return expectedHintNormalized!
      return secret.verificationPrompts.map((p) => ({
        id: p.id,
        question: p.question,
      }));
    },

    async getPrivateSecretsForVerification() {
      // Never exposed directly to frontend callers
      throw new AppError('FORBIDDEN', 'Private verification secrets cannot be read directly.');
    },

    async flagReportForSafety(actorUid, reportId, reason) {
      store.requireUser(actorUid);
      const report = store.getState().reports.find((r) => r.id === reportId);
      if (!report) throw new AppError('NOT_FOUND', 'Report not found.');
      report.safetyFlagged = true;
      report.safetyReason = sanitizeText(reason);
      report.status = 'flagged';
      report.updatedAt = new Date().toISOString();
      await audit.record({
        actorUid,
        action: 'flag_report',
        targetType: 'safety',
        targetId: reportId,
        metadata: { reason: report.safetyReason },
      });
      store.commit();
      return report;
    },
  };

  return reportsRepo;
}
