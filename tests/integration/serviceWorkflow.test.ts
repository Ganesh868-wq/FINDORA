import { describe, expect, it } from 'vitest';
import { createDemoServices, DEMO_PASSWORD } from '@/services/demo/demoServices';
import { AppError } from '@/utils/errors';

describe('FINDORA End-to-End Service Integration & Authorization Boundaries', () => {
  it('supports auth registration, email verification, login, and blocks duplicate accounts', async () => {
    const services = createDemoServices({ persist: false });

    const created = await services.auth.registerWithEmail(
      'Sam Traveler',
      'sam@findora.test',
      'Secret123!',
    );
    expect(created.role).toBe('user');
    expect(created.emailVerified).toBe(false);

    await services.auth.sendVerificationEmail();
    const verifiedSession = await services.auth.getSession();
    expect(verifiedSession?.emailVerified).toBe(true);

    await expect(
      services.auth.registerWithEmail('Sam Clone', 'sam@findora.test', 'Secret123!'),
    ).rejects.toThrowError(AppError);

    await services.auth.logout();
    expect(await services.auth.getSession()).toBeNull();

    const loggedIn = await services.auth.loginWithEmail('sam@findora.test', 'Secret123!');
    expect(loggedIn.uid).toBe(created.uid);
  });

  it('runs AI analysis caching, creates found/lost reports, triggers match notifications, and completes recovery', async () => {
    const services = createDemoServices({ persist: false });

    // AI analysis caches identical inputs
    const firstAI = await services.ai.analyzeReport({
      title: 'Silver MacBook Pro 14',
      description: 'Silver laptop with university sticker near terminal',
      imageHash: 'hash_mac_1',
    });
    expect(firstAI.cached).toBe(false);

    const secondAI = await services.ai.analyzeReport({
      title: 'Silver MacBook Pro 14',
      description: 'Silver laptop with university sticker near terminal',
      imageHash: 'hash_mac_1',
    });
    expect(secondAI.cached).toBe(true);

    // Owner submits lost laptop
    const maya = await services.auth.loginWithEmail('maya.student@findora.demo', DEMO_PASSWORD);
    const lostLaptop = await services.reports.createReport(maya.uid, maya.displayName, {
      kind: 'lost',
      title: 'Silver Apple MacBook Pro Laptop',
      category: 'electronics',
      description: 'Silver 14 inch Apple MacBook Pro laptop inside a charcoal sleeve.',
      brand: 'Apple',
      primaryColor: 'silver',
      secondaryColor: 'gray',
      distinctiveFeatures: ['space sticker on bottom'],
      eventDate: '2026-12-09',
      location: {
        areaLabel: 'International Airport Terminal B',
        venueType: 'Airport',
        approxLat: 37.6152,
        approxLng: -122.3899,
      },
      contactPreference: 'in_app_chat',
    });

    // Finder submits matching found laptop with private verification secret
    const alex = await services.auth.loginWithEmail('alex.finder@findora.demo', DEMO_PASSWORD);
    const foundLaptop = await services.reports.createReport(alex.uid, alex.displayName, {
      kind: 'found',
      title: 'Found Silver Apple MacBook Pro in Sleeve',
      category: 'electronics',
      description: 'Found silver Apple MacBook Pro laptop near Gate B12 seating area.',
      brand: 'Apple',
      primaryColor: 'silver',
      secondaryColor: 'gray',
      distinctiveFeatures: ['charcoal sleeve'],
      eventDate: '2026-12-09',
      location: {
        areaLabel: 'International Airport Terminal B',
        venueType: 'Airport',
        approxLat: 37.6155,
        approxLng: -122.3901,
      },
      contactPreference: 'public_venue_desk',
      handoverPreference: 'Terminal B Lost & Found Desk',
      privateVerification: {
        questions: [
          {
            question: 'What sticker is on the bottom cover?',
            expectedAnswer: 'space sticker',
          },
        ],
      },
    });

    expect(foundLaptop.status).toBe('matched');

    // Maya receives notification & sees explainable match
    const mayaNotifs = await services.notifications.listForUser(maya.uid);
    expect(mayaNotifs.some((n) => n.type === 'match_found')).toBe(true);

    const mayaMatches = await services.matches.getMatchesForReport(lostLaptop.id, maya.uid);
    const laptopMatch = mayaMatches.find((m) => m.foundReportId === foundLaptop.id);
    expect(laptopMatch).toBeDefined();
    if (!laptopMatch) throw new Error('Expected laptop match');
    expect(laptopMatch.heuristicScore).toBeGreaterThanOrEqual(70);

    // Public questions never leak expected answer
    const questions = await services.reports.getPrivateQuestions(foundLaptop.id);
    const firstQ = questions[0];
    if (!firstQ) throw new Error('Expected at least one question');
    expect(firstQ.question).toContain('sticker');
    expect(JSON.stringify(questions)).not.toContain('space sticker');

    // Maya submits verification
    const verification = await services.verifications.submitVerification(
      maya.uid,
      laptopMatch.id,
      [
        {
          questionId: firstQ.id,
          question: firstQ.question,
          answer: 'space sticker on bottom',
        },
      ],
      'Bought in 2025',
    );
    expect(verification.privateAlignmentScore).toBeGreaterThanOrEqual(0.65);

    const recCase = await services.recovery.getCaseByMatchId(laptopMatch.id, maya.uid);
    expect(recCase).not.toBeNull();
    if (!recCase) throw new Error('Expected recovery case');

    // Alex reviews & approves
    await services.verifications.reviewVerification(
      alex.uid,
      verification.id,
      'approved',
      'Confirmed sticker matches.',
    );

    // Chat, handover plan, and mark recovered
    await services.recovery.sendMessage(
      recCase.id,
      maya.uid,
      maya.displayName,
      'Meet at Terminal B desk at 3 PM?',
    );
    await services.recovery.scheduleHandover(recCase.id, alex.uid, {
      venueName: 'Airport Terminal B Lost & Found',
      publicAreaDescription: 'Staffed desk near baggage claim',
      scheduledAt: '2026-12-10T15:00',
      safetyChecklistConfirmed: true,
    });
    const closedCase = await services.recovery.markRecovered(recCase.id, maya.uid);
    expect(closedCase.status).toBe('recovered');
  });

  it('enforces authorization boundaries across users and roles', async () => {
    const services = createDemoServices({ persist: false });
    const maya = await services.auth.loginWithEmail('maya.student@findora.demo', DEMO_PASSWORD);
    const alex = await services.auth.loginWithEmail('alex.finder@findora.demo', DEMO_PASSWORD);

    // Alex cannot deactivate Maya's report
    await expect(
      services.reports.deactivateReport(alex.uid, 'rep_lost_headphones'),
    ).rejects.toThrowError(AppError);

    // Direct private secret access is forbidden
    await expect(
      services.reports.getPrivateSecretsForVerification('rep_found_headphones'),
    ).rejects.toThrowError(AppError);

    // Standard user cannot access admin moderation queue or audit logs
    await expect(
      services.verifications.listPendingSafetyAndVerifications(maya.uid),
    ).rejects.toThrowError(AppError);
    await expect(services.audit.listRecent(maya.uid)).rejects.toThrowError(AppError);
  });
});
