import { useCallback, useEffect, useMemo, useState } from 'react';

import { useAuthStore } from '../../store/authStore';
import { useRouteLensStore, useRouteLensUserId } from '../../store/routeLensStore';
import { useTripStore } from '../../store/tripStore';
import { planPeople, type PlanPerson } from '../../utils/planScope';

/** The route lens as both shells hold it: who can be followed, who is, and the menu's state. */
interface RouteLens {
  /**
   * Nobody on this trip has their own part of it, so every stop is everybody's and the
   * party route is the only route there is. The control stays off screen.
   */
  available: boolean;
  people: PlanPerson[];
  /** The person the route follows, null for the whole party. */
  activeId: number | null;
  /** That person's name, for the control's label; null while the party route is drawn. */
  activeName: string | null;
  /** Whether the list of people is open. */
  open: boolean;
  toggle: () => void;
  /** Follows one person's plan, or the whole party's again with null; closes the list. */
  follow: (userId: number | null) => void;
}

/**
 * The map control behind the route lens (#2150), shared by the desktop planner and the
 * phone map so both offer the same choice and read the same answer.
 *
 * The people on offer are the ones a stop or a booking actually names — not the roster.
 * A member who goes everywhere has no route of their own to pick out, and a trip where
 * nobody was given a part has nothing to choose between at all.
 */
export function useRouteLens(tripId: number | null): RouteLens {
  const assignments = useTripStore((state) => state.assignments);
  const reservations = useTripStore((state) => state.reservations);
  const activeId = useRouteLensUserId(tripId);
  const followInTrip = useRouteLensStore((state) => state.follow);
  const resetTrip = useRouteLensStore((state) => state.reset);
  const [open, setOpen] = useState(false);

  const named = useMemo(() => planPeople(assignments || {}, reservations || []), [assignments, reservations]);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const myName = useAuthStore((state) => state.user?.username ?? '');
  // The reader is on the list whether or not anything names them, because the map opens
  // on their route: somebody who was given no part of their own still travels everything
  // that names nobody, and that is a plan the control has to be able to show as followed.
  const people = useMemo(() => {
    if (!named.length || myId == null || named.some((person) => person.user_id === myId)) return named;
    return [...named, { user_id: myId, username: myName }].sort((a, b) => a.username.localeCompare(b.username));
  }, [named, myId, myName]);
  const active = useMemo(() => people.find((person) => person.user_id === activeId) ?? null, [people, activeId]);

  const follow = useCallback(
    (userId: number | null) => {
      if (tripId != null) followInTrip(tripId, userId);
      setOpen(false);
    },
    [tripId, followInTrip]
  );

  // The followed person was untagged from the last stop that named them, by this user or
  // a collaborator: there is no such plan to follow any more. The choice is forgotten
  // rather than turned into one for the whole party, so the map falls back to the route
  // it would have opened on instead of to a view nobody asked for.
  useEffect(() => {
    if (tripId != null && activeId != null && !active) resetTrip(tripId);
  }, [tripId, activeId, active, resetTrip]);

  const toggle = useCallback(() => setOpen((shown) => !shown), []);

  return {
    available: people.length > 0,
    people,
    activeId: active?.user_id ?? null,
    activeName: active?.username ?? null,
    open: open && people.length > 0,
    toggle,
    follow,
  };
}
