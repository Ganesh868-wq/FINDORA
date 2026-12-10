import type { IMatchRepository } from '@/services/interfaces';
import { runStagedMatchingPipeline } from '@/services/matching/matchingEngine';
import { AppError } from '@/utils/errors';
import type { DemoStore } from './demoStore';

export function createDemoMatchRepository(store: DemoStore): IMatchRepository {
  return {
    async getMatchesForReport(reportId, actorUid) {
      const report = store.getState().reports.find((r) => r.id === reportId);
      if (!report) return [];
      const existing = store
        .getState()
        .matches.filter((m) => m.lostReportId === reportId || m.foundReportId === reportId);

      // Only participants or admin/moderator can view match candidates with full case linkage,
      // or authenticated owner exploring matches for their own report.
      const actor = store.getState().users.find((u) => u.profile.uid === actorUid)?.profile;
      const isAuthorized =
        actor?.role === 'admin' || actor?.role === 'moderator' || report.ownerUid === actorUid;

      if (!isAuthorized) {
        return [];
      }

      if (existing.length > 0) {
        return existing.sort((a, b) => b.heuristicScore - a.heuristicScore);
      }

      const generated = runStagedMatchingPipeline(report, store.getState().reports, {
        executionMode: 'demo_simulation',
      });
      if (generated.length > 0) {
        store.getState().matches.push(...generated);
        store.commit();
      }
      return generated;
    },
    async saveMatches(newMatches) {
      const state = store.getState();
      for (const candidate of newMatches) {
        const idx = state.matches.findIndex((m) => m.id === candidate.id);
        if (idx >= 0) {
          state.matches[idx] = candidate;
        } else {
          state.matches.push(candidate);
        }
      }
      store.commit();
    },
    async updateMatchStatus(matchId, actorUid, status) {
      const actor = store.requireUser(actorUid);
      const match = store.getState().matches.find((m) => m.id === matchId);
      if (!match) {
        throw new AppError('NOT_FOUND', 'Match candidate not found.');
      }
      const isParticipant = match.lostOwnerUid === actorUid || match.foundOwnerUid === actorUid;
      if (!isParticipant && actor.role !== 'admin') {
        throw new AppError('FORBIDDEN', 'Only match participants can update match status.');
      }
      match.status = status;
      match.updatedAt = new Date().toISOString();
      store.commit();
      return match;
    },
  };
}
