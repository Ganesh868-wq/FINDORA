import { describe, expect, it } from 'vitest';
import {
  areCategoriesCompatible,
  compareColors,
  computeJaccardSimilarity,
  deduplicateCandidateReports,
  evaluateVerificationAlignment,
  getConfidenceBand,
  runStagedMatchingPipeline,
  tokenizeSemanticText,
} from '@/services/matching/matchingEngine';
import { calculateDateProximityScore, daysBetweenIsoDates } from '@/utils/date';
import { calculateLocationProximityScore, haversineDistanceKm } from '@/utils/geo';
import type { ItemReport } from '@/types/report';

function makeReport(overrides: Partial<ItemReport>): ItemReport {
  return {
    id: 'rep_base',
    ownerUid: 'user_1',
    ownerDisplayName: 'Owner O.',
    kind: 'lost',
    status: 'active',
    title: 'Black Sony Wireless Headphones',
    category: 'electronics',
    description: 'Matte black Sony wireless headphones inside gray travel case.',
    brand: 'Sony',
    primaryColor: 'black',
    secondaryColor: 'gray',
    distinctiveFeatures: ['mountain sticker', 'usb-c cable'],
    eventDate: '2026-12-08',
    location: {
      areaLabel: 'Main Library',
      venueType: 'Library',
      approxLat: 37.4275,
      approxLng: -122.1697,
    },
    contactPreference: 'in_app_chat',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

describe('Matching Engine, Penalties, Deduplication & Proximity Calculations', () => {
  it('computes haversine distance and location proximity score accurately', () => {
    const sameSpot = haversineDistanceKm(37.4275, -122.1697, 37.4275, -122.1697);
    expect(sameSpot).toBe(0);
    expect(calculateLocationProximityScore(sameSpot, 35)).toBe(1);

    const farSpot = haversineDistanceKm(37.4275, -122.1697, 38.5, -121.5);
    expect(farSpot).toBeGreaterThan(100);
    expect(calculateLocationProximityScore(farSpot, 35)).toBe(0);
  });

  it('computes date proximity score and day deltas', () => {
    expect(daysBetweenIsoDates('2026-12-08', '2026-12-08')).toBe(0);
    expect(calculateDateProximityScore(0, 45)).toBe(1);
    expect(daysBetweenIsoDates('2026-12-01', '2026-12-10')).toBe(9);
    expect(calculateDateProximityScore(9, 45)).toBe(0.8);
    expect(calculateDateProximityScore(60, 45)).toBe(0);
  });

  it('evaluates exact vs incompatible categories and description similarity', () => {
    expect(areCategoriesCompatible('electronics', 'electronics')).toBe(1);
    expect(areCategoriesCompatible('electronics', 'accessories')).toBe(0.65);
    expect(areCategoriesCompatible('electronics', 'clothing')).toBe(0);

    const a = tokenizeSemanticText('Matte black Sony wireless headphones in gray case');
    const b = tokenizeSemanticText('Found black Sony headphones with gray case');
    expect(computeJaccardSimilarity(a, b)).toBeGreaterThan(0.4);
  });

  it('never counts missing colors or missing brands as matches and flags missing attributes', () => {
    expect(compareColors('unspecified', undefined, 'black', undefined)).toEqual({
      score: 0,
      matched: false,
      conflict: false,
      missing: true,
    });

    const lostNoBrand = makeReport({
      id: 'lost_nobrand',
      ownerUid: 'user_maya',
      kind: 'lost',
      brand: '',
      primaryColor: 'unspecified',
      description: 'Lost personal device near campus library bench.',
    });
    const foundNoBrand = makeReport({
      id: 'found_nobrand',
      ownerUid: 'user_alex',
      kind: 'found',
      brand: '',
      primaryColor: 'unspecified',
      description: 'Found personal device near campus library bench.',
    });

    const results = runStagedMatchingPipeline(lostNoBrand, [foundNoBrand]);
    expect(results.length).toBe(1);
    expect(results[0]?.stageBreakdown.attributeScore).toBe(0);
    expect(results[0]?.missingAttributes.some((m) => m.includes('Brand missing'))).toBe(true);
    expect(results[0]?.missingAttributes.some((m) => m.includes('Primary color missing'))).toBe(
      true,
    );
  });

  it('prevents location proximity alone from producing a high-confidence match', () => {
    const lost = makeReport({
      id: 'lost_loc_only',
      ownerUid: 'user_maya',
      kind: 'lost',
      title: 'Mechanical Keyboard',
      brand: 'Keychron',
      primaryColor: 'white',
      description: 'Compact mechanical wireless keyboard.',
      distinctiveFeatures: [],
    });
    const foundNearbyUnrelated = makeReport({
      id: 'found_loc_only',
      ownerUid: 'user_alex',
      kind: 'found',
      title: 'Portable Charger Brick',
      brand: 'Anker',
      primaryColor: 'red',
      description: 'Small fast-charging power bank brick.',
      distinctiveFeatures: [],
    });

    const results = runStagedMatchingPipeline(lost, [foundNearbyUnrelated], {
      minScoreThreshold: 1,
    });
    expect(results.length).toBe(1);
    expect(results[0]?.heuristicScore).toBeLessThanOrEqual(45);
    expect(results[0]?.confidenceBand).toBe('low');
  });

  it('penalizes conflicting brands and ranks matching brands higher', () => {
    const lost = makeReport({ id: 'lost_1', ownerUid: 'user_maya', kind: 'lost' });
    const foundStrong = makeReport({
      id: 'found_1',
      ownerUid: 'user_alex',
      kind: 'found',
      title: 'Found Black Sony Headphones in Case',
      location: {
        areaLabel: 'Science Library',
        venueType: 'Library',
        approxLat: 37.428,
        approxLng: -122.17,
      },
    });
    const foundDifferentBrand = makeReport({
      id: 'found_2',
      ownerUid: 'user_alex',
      kind: 'found',
      brand: 'Bose',
      title: 'Found Black Bose Headphones',
    });
    const foundIncompatibleCategory = makeReport({
      id: 'found_3',
      ownerUid: 'user_alex',
      kind: 'found',
      category: 'clothing',
      title: 'Black Winter Jacket',
    });

    const matches = runStagedMatchingPipeline(lost, [
      foundStrong,
      foundDifferentBrand,
      foundIncompatibleCategory,
    ]);

    expect(matches.length).toBe(2);
    const topMatch = matches[0];
    if (!topMatch) throw new Error('Expected top match');
    expect(topMatch.foundReportId).toBe('found_1');
    expect(topMatch.heuristicScore).toBeGreaterThan(matches[1]?.heuristicScore ?? 0);
    expect(topMatch.confidenceBand).toBe(getConfidenceBand(topMatch.heuristicScore).band);

    const boseMatch = matches.find((m) => m.foundReportId === 'found_2');
    expect(boseMatch?.contradictions.some((c) => c.field === 'Brand')).toBe(true);
  });

  it('deduplicates duplicate candidate reports and returns empty array for empty pool', () => {
    const lost = makeReport({ id: 'lost_dup', ownerUid: 'user_maya', kind: 'lost' });
    expect(runStagedMatchingPipeline(lost, [])).toEqual([]);

    const foundA = makeReport({ id: 'found_a', ownerUid: 'user_alex', kind: 'found' });
    const foundDuplicate = makeReport({ id: 'found_b', ownerUid: 'user_alex', kind: 'found' });

    const deduped = deduplicateCandidateReports([foundA, foundDuplicate]);
    expect(deduped.length).toBe(1);

    const matches = runStagedMatchingPipeline(lost, [foundA, foundDuplicate]);
    expect(matches.length).toBe(1);
  });

  it('evaluates ownership verification alignment accurately', () => {
    const highAlign = evaluateVerificationAlignment(['mountain sticker', 'usb c cable'], [
      'a mountain sticker',
      'usb-c cable',
    ]);
    expect(highAlign).toBeGreaterThanOrEqual(0.8);

    const lowAlign = evaluateVerificationAlignment(['mountain sticker'], ['blue umbrella']);
    expect(lowAlign).toBeLessThan(0.3);
  });
});
