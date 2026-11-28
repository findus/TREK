/**
 * FE-GHOST-HOOK-001 to FE-GHOST-HOOK-003 (#2150): which bookings the map draws faint.
 *
 * The case that shipped broken: on day one of a shared trip one traveller rides a train
 * across the country and the other is not on the trip yet. That day has no stops, so its
 * drawn road is switched off — and the fade was gated on that same switch, which left the
 * other traveller's train at full strength on the one day the question mattered most.
 * The bookings are their own layer with their own switch, so this hook does not take
 * the day's road switch at all: it follows the lens, and nothing else.
 */
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useAuthStore } from '../../store/authStore';
import { useRouteLensStore } from '../../store/routeLensStore';
import { useTripStore } from '../../store/tripStore';
import type { Reservation } from '../../types';
import { useGhostBookingIds } from './useGhostRoutes';

const TRIP = 1;
const ALICE = 1;
const BOB = 3;

const reservations = [
  { id: 12, type: 'hotel', travelers: [{ user_id: BOB, username: 'bob' }] },
  { id: 20, type: 'transit', title: "bob's train", travelers: [{ user_id: BOB, username: 'bob' }] },
  { id: 4, type: 'transit', title: "alice's train", travelers: [{ user_id: ALICE, username: 'alice' }] },
  { id: 9, type: 'flight', title: 'everyone', travelers: [] },
] as unknown as Reservation[];

const faded = () => renderHook(() => useGhostBookingIds()).result.current;

beforeEach(() => {
  useRouteLensStore.setState({ byTrip: {} });
  useAuthStore.setState({ user: { id: ALICE, username: 'alice' } as never });
  useTripStore.setState({ trip: { id: TRIP } as never, reservations });
});

describe('useGhostBookingIds', () => {
  it('FE-GHOST-HOOK-001: fades the other travellers bookings without being asked', () => {
    // Nobody picked a lens: the map opens on the reader's own route, so the other
    // traveller's stay and train are already faint. The reader's own train and the one
    // naming nobody are not.
    expect(faded()).toEqual([12, 20]);
  });

  it('FE-GHOST-HOOK-002: fades the other way round for the other traveller', () => {
    useRouteLensStore.getState().follow(TRIP, BOB);
    expect(faded()).toEqual([4]);
  });

  it('FE-GHOST-HOOK-003: fades nobody once the whole party is chosen', () => {
    useRouteLensStore.getState().follow(TRIP, null);
    expect(faded()).toEqual([]);
  });
});
