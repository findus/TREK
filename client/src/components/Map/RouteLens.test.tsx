/**
 * FE-ROUTELENS-001 to FE-ROUTELENS-007 (#2150): the control that picks whose route the
 * map draws.
 *
 * Two rules are pinned here. The map opens on the route the reader travels, so a trip
 * where people split up shows each of them their own journey without anyone having to
 * ask for it — and the reader is on the list of people even when nothing names them,
 * because they still travel everything that names nobody. And a person untagged from
 * the last stop that named them cannot stay the followed one: the choice is forgotten,
 * which brings back the default rather than a view nobody asked for.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { act, fireEvent, render, screen } from '../../../tests/helpers/render';
import { useAuthStore } from '../../store/authStore';
import { useRouteLensStore } from '../../store/routeLensStore';
import { useTripStore } from '../../store/tripStore';
import type { AssignmentsMap, Reservation } from '../../types';
import { RouteLensControl } from './RouteLens';

const TRIP = 4;

const anna = { user_id: 8, username: 'anna' };
const bo = { user_id: 9, username: 'bo' };
/** The reader: on the trip, but nothing on it names them. */
const ME = { id: 5, username: 'cleo' };

/** A day whose stops are split: one each for anna and bo, then a meeting point for both. */
const split = {
  1: [
    { id: 1, participants: [anna] },
    { id: 2, participants: [bo] },
    { id: 3, participants: [] },
  ],
} as unknown as AssignmentsMap;

function seed(assignments: AssignmentsMap, reservations: Reservation[] = []) {
  act(() => {
    useTripStore.setState({ assignments, reservations });
  });
}

const options = () => screen.getAllByRole('button').map((b) => b.textContent);
const pill = () => screen.getByTestId('route-lens-pill');
const chosen = () => useRouteLensStore.getState().byTrip;

beforeEach(() => {
  useRouteLensStore.setState({ byTrip: {} });
  useAuthStore.setState({ user: ME as never });
  seed({});
});

describe('RouteLensControl', () => {
  it('FE-ROUTELENS-001: stays off screen while everybody goes everywhere', () => {
    seed({ 1: [{ id: 1, participants: [] }] } as unknown as AssignmentsMap);
    render(<RouteLensControl tripId={TRIP} />);
    expect(screen.queryByTestId('route-lens-pill')).toBeNull();
  });

  it('FE-ROUTELENS-002: offers the people a stop or a booking names, and the reader', () => {
    seed(split, [{ id: 7, travelers: [bo] }] as unknown as Reservation[]);
    render(<RouteLensControl tripId={TRIP} />);
    fireEvent.click(pill());
    // By name, the reader among them though nothing on the trip names them.
    expect(options()).toEqual(['Everyone together', 'anna', 'bo', 'cleo', '']);
  });

  it('FE-ROUTELENS-003: opens on the route the reader travels, without being asked', () => {
    seed(split);
    render(<RouteLensControl tripId={TRIP} />);
    expect(pill().getAttribute('aria-label')).toBe('Route of cleo');
    expect(pill().getAttribute('aria-pressed')).toBeNull();
    // Nothing was chosen: the default decides, and a later choice still can.
    expect(chosen()).toEqual({});
  });

  it('FE-ROUTELENS-004: follows the person picked, and says whose route is drawn', () => {
    seed(split);
    render(<RouteLensControl tripId={TRIP} />);
    fireEvent.click(pill());
    fireEvent.click(screen.getByText('anna'));
    expect(chosen()[TRIP]).toBe(anna.user_id);
    // The list closes on the choice, and the pill carries the name from then on.
    expect(screen.queryByTestId('route-lens-panel')).toBeNull();
    expect(pill().getAttribute('aria-label')).toBe('Route of anna');
  });

  it('FE-ROUTELENS-005: takes the whole party as a choice, not as the absence of one', () => {
    seed(split);
    render(<RouteLensControl tripId={TRIP} />);
    fireEvent.click(pill());
    fireEvent.click(screen.getByText('Everyone together'));
    // Stored as null rather than forgotten: left unsaid, the default would draw the
    // reader's own route again on the next read.
    expect(chosen()).toEqual({ [TRIP]: null });
    expect(pill().getAttribute('aria-label')).toBe('Whose route is drawn');
  });

  it('FE-ROUTELENS-006: forgets a lens on somebody no stop names any more', () => {
    seed(split);
    render(<RouteLensControl tripId={TRIP} />);
    act(() => useRouteLensStore.getState().follow(TRIP, anna.user_id));
    expect(chosen()[TRIP]).toBe(anna.user_id);
    // A collaborator takes anna off the one stop that named her: her plan is gone, so
    // the choice goes with it and the map falls back to the reader's own route.
    seed({
      1: [
        { id: 1, participants: [] },
        { id: 2, participants: [bo] },
      ],
    } as unknown as AssignmentsMap);
    expect(chosen()).toEqual({});
    expect(pill().getAttribute('aria-label')).toBe('Route of cleo');
  });

  it('FE-ROUTELENS-007: draws the whole party for a reader nobody can identify', () => {
    // Signed out, or a user the page has not read yet: there is no "my route" to open
    // on, so the map draws what it always drew.
    useAuthStore.setState({ user: null });
    seed(split);
    render(<RouteLensControl tripId={TRIP} />);
    expect(pill().getAttribute('aria-label')).toBe('Whose route is drawn');
    fireEvent.click(pill());
    expect(options()).toEqual(['Everyone together', 'anna', 'bo', '']);
  });
});
