import { useMemo } from 'react';
import { create } from 'zustand';

import { useAuthStore } from './authStore';

interface RouteLensState {
  /**
   * Whose plan the drawn route follows, per trip, for the trips somebody has chosen for.
   * A trip is absent until then and takes the default; null is a chosen whole party,
   * which is not the same thing and has to survive the next read.
   */
  byTrip: Record<number, number | null>;
  /** Draws the route one person travels, or the whole party's again with null. */
  follow: (tripId: number, userId: number | null) => void;
  /** Forgets the choice made for a trip, so the default decides again. */
  reset: (tripId: number) => void;
}

/**
 * The route lens (#2150): which person's plan the map routes.
 *
 * A trip where people split up and meet again holds one shared sequence of stops, and
 * drawing all of it as one drive invents a journey nobody makes. The lens draws only the
 * stops and bookings one person is on — a view over the stored plan, not a second plan,
 * so there is nothing here to keep in step with the server.
 *
 * It lives outside the trip store because every route reader needs it without a prop
 * path between them: the selected day's route in `useRouteCalculation`, the whole trip's
 * in `useTripRouteOverview`, and the faint lines of everyone else in `useGhostRoutes`.
 * A choice is held for this visit only; the next one opens on the default again.
 */
export const useRouteLensStore = create<RouteLensState>((set) => ({
  byTrip: {},
  follow: (tripId, userId) => set((state) => ({ byTrip: { ...state.byTrip, [tripId]: userId } })),
  reset: (tripId) =>
    set((state) => {
      if (!(tripId in state.byTrip)) return state;
      const { [tripId]: _gone, ...rest } = state.byTrip;
      return { byTrip: rest };
    }),
}));

/**
 * The person this trip's route follows, null for the whole party.
 *
 * Until somebody chooses, that is the person reading: a map opens on the journey they
 * are on, and everyone else's is the faint line beside it. On a trip where nobody was
 * given their own part this changes nothing — every stop names nobody, so one person's
 * plan is the whole plan — which is why the default needs no trip to be split to be
 * safe. Choosing the whole party is a choice like any other and is remembered as one.
 */
export function useRouteLensUserId(tripId: number | null | undefined): number | null {
  const chosenFor = useRouteLensStore((state) => (tripId == null ? undefined : state.byTrip[tripId]));
  const me = useAuthStore((state) => state.user?.id ?? null);
  if (tripId == null) return null;
  return chosenFor === undefined ? me : chosenFor;
}

/**
 * What the map draws, which is not quite the same question as what the control shows.
 *
 * `focus` is whose route is drawn in full: the person chosen, else the reader. It stays
 * the reader even when the whole party is chosen, because a route has to be somebody's —
 * threading every person's stops into one sequence is what draws a leg between two beds
 * in different cities that nobody ever travelled between.
 *
 * `everyone` says the whole party was chosen, which is the one thing that changes: the
 * other people's routes are drawn in full beside the focus instead of faintly under it.
 * So "everyone together" means every journey at once, not one journey through all of them.
 */
export function useRouteLensView(tripId: number | null | undefined): { focus: number | null; everyone: boolean } {
  const chosenFor = useRouteLensStore((state) => (tripId == null ? undefined : state.byTrip[tripId]));
  const me = useAuthStore((state) => state.user?.id ?? null);
  const { focus, everyone } = routeLensView(chosenFor, me);
  return useMemo(() => ({ focus, everyone }), [focus, everyone]);
}

/** The view a stored choice and a reader make, apart from how either is read. */
function routeLensView(chosen: number | null | undefined, me: number | null) {
  return { focus: chosen == null ? me : chosen, everyone: chosen === null };
}

/**
 * The same answer outside React, for the GL booking overlay: an imperative map layer
 * rather than a component, so it reads the lens itself and re-renders on
 * `useRouteLensStore.subscribe` instead of taking a prop down through two renderers.
 */
export function routeLensViewNow(tripId: number | null): { focus: number | null; everyone: boolean } {
  const chosen = tripId == null ? undefined : useRouteLensStore.getState().byTrip[tripId];
  return routeLensView(chosen, useAuthStore.getState().user?.id ?? null);
}
