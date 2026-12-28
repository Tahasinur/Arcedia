import { describe, expect, it } from 'vitest';
import { listingProblem, type ListingDetails } from './listings.js';

const asset: ListingDetails = {
  license: 'commercial',
  engines: ['any'],
  formats: ['PNG'],
  aiUse: 'none',
  game: null,
  deliveryDays: null,
  revisions: null,
};

describe('listing rules', () => {
  it('accepts an ordinary asset and a complete commission', () => {
    expect(listingProblem('asset', 'art-2d', asset)).toBeNull();
    expect(
      listingProblem('commission', 'audio', { ...asset, deliveryDays: 7, revisions: 0 }),
    ).toBeNull();
  });

  it('allows mods only for games on the approved list', () => {
    expect(listingProblem('asset', 'mods', asset)).toMatch(/Choose the game/);
    expect(listingProblem('asset', 'mods', { ...asset, game: 'some-other-game' })).toMatch(
      /approved list/,
    );
    expect(listingProblem('asset', 'mods', { ...asset, game: 'blockhaven' })).toBeNull();
    expect(listingProblem('asset', 'audio', { ...asset, game: 'blockhaven' })).toMatch(/Only mods/);
  });

  it('asks commissions, and only commissions, for a delivery time and revisions', () => {
    expect(listingProblem('commission', 'audio', asset)).toMatch(/Delivery time/);
    expect(
      listingProblem('commission', 'audio', { ...asset, deliveryDays: 91, revisions: 1 }),
    ).toMatch(/Delivery time/);
    expect(
      listingProblem('commission', 'audio', { ...asset, deliveryDays: 5, revisions: null }),
    ).toMatch(/Revisions/);
    expect(
      listingProblem('commission', 'audio', { ...asset, deliveryDays: 3.5, revisions: 1 }),
    ).toMatch(/Delivery time/);
    expect(
      listingProblem('commission', 'audio', { ...asset, deliveryDays: 5, revisions: Number.NaN }),
    ).toMatch(/Revisions/);
    expect(listingProblem('asset', 'audio', { ...asset, deliveryDays: 5 })).toMatch(/Only comm/);
  });
});
