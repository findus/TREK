// FE-PDF-SCOPE-001 to FE-PDF-SCOPE-002 (#2168), FE-PLAN-SCOPE-003 to FE-PLAN-SCOPE-008 (#2150).
// The two PDF cases moved here with the module: the planner map's route lens reads it too.
import { describe, expect, it } from 'vitest';

import type { AssignmentsMap } from '../types';
import { bookingsNotFor, hasPersonalPlan, planForPerson, planPeople, staysForPerson } from './planScope';

const assignments = {
  1: [
    { id: 11, participants: [] },
    { id: 12, participants: [{ user_id: 7, username: 'me' }] },
    { id: 13, participants: [{ user_id: 8, username: 'anna' }] },
  ],
  2: [{ id: 21 }],
} as unknown as AssignmentsMap;

describe('planScope', () => {
  it('FE-PDF-SCOPE-001: offers a personal plan only once somebody was given a part', () => {
    expect(hasPersonalPlan(assignments, [])).toBe(true);
    expect(hasPersonalPlan({ 1: [{ id: 1 }] } as unknown as AssignmentsMap, [{ travelers: [] }])).toBe(false);
    expect(hasPersonalPlan({}, [{ travelers: [{ user_id: 1 }] }])).toBe(true);
  });

  it('FE-PDF-SCOPE-002: keeps what names me and what names nobody', () => {
    const reservations = [{ id: 1, travelers: [{ user_id: 7 }] }, { id: 2, travelers: [{ user_id: 8 }] }, { id: 3 }];
    const out = planForPerson(assignments, reservations, 7);
    expect(out.assignments[1].map((a) => a.id)).toEqual([11, 12]);
    expect(out.assignments[2].map((a) => a.id)).toEqual([21]);
    expect(out.reservations.map((r) => r.id)).toEqual([1, 3]);
  });

  it('FE-PLAN-SCOPE-003: lists everyone given a part of the trip once, by name', () => {
    const reservations = [
      { travelers: [{ user_id: 8, username: 'anna' }] },
      { travelers: [{ user_id: 9, username: 'bo' }] },
      { travelers: [] },
    ];
    expect(planPeople(assignments, reservations)).toEqual([
      { user_id: 8, username: 'anna' },
      { user_id: 9, username: 'bo' },
      { user_id: 7, username: 'me' },
    ]);
  });

  it('FE-PLAN-SCOPE-004: names nobody when nobody was given a part', () => {
    expect(planPeople({ 1: [{ id: 1, participants: [] }] } as unknown as AssignmentsMap, [{ travelers: [] }])).toEqual(
      []
    );
  });

  it('FE-PLAN-SCOPE-005: splits a day into the sequence each person travels', () => {
    // The route's own case (#2150): A starts at City A, B at City B, both meet at City C
    // and go on to City D together. The meeting point and City D name nobody, so they are
    // on both plans, and each person's list is the drive they really make.
    const split = {
      1: [
        { id: 1, order_index: 0, participants: [{ user_id: 7, username: 'a' }] },
        { id: 2, order_index: 1, participants: [{ user_id: 8, username: 'b' }] },
        { id: 3, order_index: 2, participants: [] },
        { id: 4, order_index: 3 },
      ],
    } as unknown as AssignmentsMap;
    expect(planForPerson(split, [], 7).assignments[1].map((a) => a.id)).toEqual([1, 3, 4]);
    expect(planForPerson(split, [], 8).assignments[1].map((a) => a.id)).toEqual([2, 3, 4]);
  });
});

describe('staysForPerson', () => {
  const stays = [{ id: 1 }, { id: 2 }, { id: 3 }];
  // A stay carries no people; the booking that wrote it does, and points back with
  // `accommodation_id` — which the API spells as text on some rows and a number on others.
  const bookings = [
    { accommodation_id: '1', travelers: [{ user_id: 7, username: 'me' }] },
    { accommodation_id: 2, travelers: [{ user_id: 8, username: 'anna' }] },
  ];

  it('FE-PLAN-SCOPE-006: keeps the rooms the booking names them in', () => {
    expect(staysForPerson(stays, bookings, 7).map((s) => s.id)).toEqual([1, 3]);
    expect(staysForPerson(stays, bookings, 8).map((s) => s.id)).toEqual([2, 3]);
  });

  it('FE-PLAN-SCOPE-007: a stay nobody booked, or a booking naming nobody, is everybody-s', () => {
    expect(staysForPerson(stays, [{ accommodation_id: 1, travelers: [] }], 7).map((s) => s.id)).toEqual([1, 2, 3]);
    expect(staysForPerson(stays, [], 7)).toHaveLength(3);
  });
});

describe('bookingsNotFor', () => {
  it('FE-PLAN-SCOPE-008: names the bookings somebody else travels, and only those', () => {
    const reservations = [
      { id: 1, travelers: [{ user_id: 7, username: 'me' }] },
      { id: 2, travelers: [{ user_id: 8, username: 'anna' }] },
      { id: 3, travelers: [] },
      { id: 4 },
      {
        id: 5,
        travelers: [
          { user_id: 7, username: 'me' },
          { user_id: 8, username: 'anna' },
        ],
      },
    ];
    // Only #2: one that names nobody is everybody's, and one that names me among others
    // is mine as much as theirs.
    expect(bookingsNotFor(reservations, 7)).toEqual([2]);
    expect(bookingsNotFor(reservations, 8)).toEqual([1]);
  });
});
