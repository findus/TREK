/**
 * FE-DAYLEGS-001 to FE-DAYLEGS-004 (#2150): which stops the day list's connectors route
 * through.
 *
 * The case it came from: a restaurant far away was only the other traveller's, and the
 * list still drew a leg through it, calling it "222 h 8 min, 1019.3 km" between a bar in
 * one city and a town a country away. The list is where the day is planned for everyone,
 * so the row stays; the drive is one person's, so the legs step over a stop they do not
 * visit — exactly as they already step over one taken out of the route by hand.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Accommodation, AssignmentsMap, Day, Place, RouteSegment } from '../../types';
import { useDayPlanLegs, type DayPlanLegsInput } from './useDayPlanLegs';

const seg = (from: [number, number], to: [number, number]): RouteSegment =>
  ({ from, to, mid: from, distanceText: `${from[0]}->${to[0]}` }) as unknown as RouteSegment;

// Every leg the day asks for, so the test can read which pairs were routed at all.
const asked: [number, number][] = [];
vi.mock('../Map/dayRouteLeg', () => ({
  routeLeg: (a: { lat: number }, b: { lat: number }) => {
    asked.push([a.lat, b.lat]);
    return Promise.resolve(seg([a.lat, 0], [b.lat, 0]));
  },
}));

const MINE = 1;
const THEIRS = 2;
const DAY = 4;

/** Two stops in one city, then a far one that only the other traveller goes to. */
const stops = [
  { id: 1, day_id: DAY, order_index: 0, place: { id: 1, lat: 53.55, lng: 10.0 }, participants: [] },
  { id: 2, day_id: DAY, order_index: 1, place: { id: 2, lat: 53.56, lng: 10.01 }, participants: [] },
  { id: 3, day_id: DAY, order_index: 2, place: { id: 3, lat: 60.6, lng: 15.64 }, participants: [{ user_id: THEIRS }] },
];

function input(onMyPlan: DayPlanLegsInput['onMyPlan']): DayPlanLegsInput {
  return {
    tripId: 1,
    routeDayIds: [DAY],
    routeDayKey: String(DAY),
    mergedItemsMap: { [DAY]: stops.map((data) => ({ type: 'place', data, sortKey: data.order_index })) } as never,
    assignments: { [String(DAY)]: stops } as unknown as AssignmentsMap,
    days: [{ id: DAY, day_number: 4 } as Day],
    places: [] as Place[],
    accommodations: [] as Accommodation[],
    toursEnabled: false,
    optimizeFromAccommodation: false,
    distanceUnit: 'metric',
    routeProfile: 'driving',
    onMyPlan,
  };
}

const legsOf = async (onMyPlan: DayPlanLegsInput['onMyPlan']) => {
  const { result } = renderHook(() => useDayPlanLegs(input(onMyPlan)));
  await waitFor(() => expect(asked.length).toBeGreaterThan(0));
  return result;
};

/** Which pairs were routed, each once: a re-render asks for the same legs again. */
const routed = () => [...new Set(asked.map((pair) => pair.join(' -> ')))];

beforeEach(() => {
  asked.length = 0;
});

describe('useDayPlanLegs', () => {
  it('FE-DAYLEGS-001: routes through every stop when the whole party is read', async () => {
    await legsOf(() => true);
    expect(routed()).toEqual(['53.55 -> 53.56', '53.56 -> 60.6']);
  });

  it('FE-DAYLEGS-002: steps over a stop the followed person does not go to', async () => {
    const mine = (a: { participants?: { user_id: number }[] }) =>
      !a.participants?.length || a.participants.some((p) => p.user_id === MINE);
    await legsOf(mine);
    // The near pair, and no leg to the far stop: nobody drives 1019 km to a restaurant
    // they are not going to.
    expect(routed()).toEqual(['53.55 -> 53.56']);
  });

  it('FE-DAYLEGS-004: steps over a booking somebody else travels', async () => {
    // A train the other traveller takes: its stations are waypoints of THEIR day. Left in,
    // the drive out of an arrival station they alone land at is a leg nobody makes.
    const train = {
      id: 9,
      type: 'transit',
      travelers: [{ user_id: THEIRS }],
      endpoints: [
        { role: 'from', sequence: 0, lat: 52.25, lng: 10.53 },
        { role: 'to', sequence: 1, lat: 53.55, lng: 10.0 },
      ],
    };
    const withTrain = input(() => true);
    withTrain.mergedItemsMap = {
      [DAY]: [
        { type: 'transport', data: train, sortKey: -1 },
        ...stops.slice(0, 2).map((data) => ({ type: 'place', data, sortKey: data.order_index })),
      ],
    } as never;
    const mine = (row: { participants?: { user_id: number }[]; travelers?: { user_id: number }[] }) => {
      const people = row.participants ?? row.travelers;
      return !people?.length || people.some((p) => p.user_id === MINE);
    };
    renderHook(() => useDayPlanLegs({ ...withTrain, onMyPlan: mine }));
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    // Only the drive between the two stops: no leg out of their arrival station.
    expect(routed()).toEqual(['53.55 -> 53.56']);
  });

  it('FE-DAYLEGS-003: files each leg under the row it leaves from', async () => {
    const result = await legsOf(() => true);
    await waitFor(() => expect(Object.keys(result.current.routeLegs[DAY] ?? {})).toHaveLength(2));
    // Keyed by the id of the stop the leg starts at, which is the row it is drawn under.
    expect(Object.keys(result.current.routeLegs[DAY])).toEqual(['1', '2']);
  });
});
