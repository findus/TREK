import { useEffect, useMemo, useState } from 'react';

import type { RoadtripVia } from '@trek/shared';
import { useRouteLensView } from '../../store/routeLensStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripAddonEnabled } from '../../store/tripAddonsStore';
import { useTripStore } from '../../store/tripStore';
import type { Accommodation, Day } from '../../types';
import { bookingsNotFor, planForPerson, planPeople, staysForPerson } from '../../utils/planScope';
import type { RouteProfileKey } from './RouteCalculator';
import type { TourStageStops } from './dayTourProjection';
import { ghostColor, NO_GHOST_ROUTES, type GhostRoutes } from './ghostRoutes';
import { assembleTripRoute, emptyAnswers, planTripRoute, routeTripLegs, summariseTripRoute } from './tripRouteGeometry';

const NO_ACCOMMODATIONS: Accommodation[] = [];

/** One person's days, planned but not yet routed. */
interface GhostPlan {
  userId: number;
  plan: ReturnType<typeof planTripRoute>;
}

/** Every other person's polylines in one list, each carrying the colour of whose journey it is. */
function ghostLinesOf(plans: GhostPlan[], perPerson: [number, number][][][], faded: boolean): GhostRoutes {
  const lines: [number, number][][] = [];
  const colors: { line: string; casing: string }[] = [];
  plans.forEach(({ userId }, i) => {
    for (const line of perPerson[i] ?? []) {
      lines.push(line);
      colors.push(ghostColor(userId, faded));
    }
  });
  return lines.length ? { lines, colors } : NO_GHOST_ROUTES;
}

/** The polylines of planned days before any leg has answered: their straight lines. */
const straightLinesOf = (plan: ReturnType<typeof planTripRoute>): [number, number][][] =>
  summariseTripRoute(assembleTripRoute(plan, emptyAnswers(plan))).lines;

/** What the people layer is asked to draw, and over which days. */
export interface GhostRoutesInput {
  /** The day the map is showing, or null when it is showing the whole trip. */
  dayId: number | null;
  /** The whole trip is drawn (the overview), so every travel day of it counts. */
  wholeTrip: boolean;
  /** The day plan's manual route switch. The lines follow it; the bookings do not. */
  routesShown: boolean;
  profile: RouteProfileKey;
  accommodations?: Accommodation[];
  roadtripVias?: Record<number, RoadtripVia[]>;
  tourStageStops?: TourStageStops;
}

/**
 * Where everyone except the followed person goes, drawn beside the route the map is
 * following (#2150).
 *
 * A route lens answers "where do I go"; the question right behind it is "and where are
 * the others while I do". Both are on the same screen: the followed person in full
 * colour, everyone else in the colour their avatar carries elsewhere in the app, faint
 * while one person is being followed and in full when the whole party is chosen. That
 * second mode is what "everyone together" means — every journey at once, rather than one
 * line threaded through all of their stops, which draws drives nobody ever made.
 *
 * Each person is planned and routed by `tripRouteGeometry`, the same pipeline the trip
 * overview and the PDF use, over the day on screen or over the whole trip when the
 * overview is open. Nothing here knows how to route: it scopes the plan per person and
 * hands it over. The router's answers are cached by coordinates, so the legs people share
 * — everything they travel together — cost nothing to draw again for the next of them.
 */
export function useGhostRoutes(input: GhostRoutesInput): GhostRoutes {
  const { dayId, wholeTrip, routesShown, profile, accommodations = NO_ACCOMMODATIONS } = input;
  const tripId = useTripStore((s) => s.trip?.id ?? null);
  const { focus, everyone } = useRouteLensView(tripId);
  const assignments = useTripStore((s) => s.assignments);
  const reservations = useTripStore((s) => s.reservations);
  const places = useTripStore((s) => s.places);
  const days = useTripStore((s) => s.days);
  const toursEnabled = useTripAddonEnabled(tripId, 'tours');
  const optimizeFromAccommodation = useSettingsStore((s) => s.settings.optimize_from_accommodation);
  const distanceUnit = useSettingsStore((s) => s.settings.distance_unit);

  // Everyone the trip names except the one being followed. On a trip where nobody was
  // given their own part there is nobody to draw beside the route: it is already theirs.
  const others = useMemo(
    () => (routesShown ? planPeople(assignments || {}, reservations || []).filter((p) => p.user_id !== focus) : []),
    [routesShown, focus, assignments, reservations]
  );

  const scope = useMemo<Day[]>(() => {
    if (wholeTrip) return days || [];
    const day = (days || []).find((d) => d.id === dayId);
    return day ? [day] : [];
  }, [wholeTrip, days, dayId]);

  const plans = useMemo<GhostPlan[]>(() => {
    if (!scope.length || !others.length) return [];
    return others.map((person) => {
      const scoped = planForPerson(assignments || {}, reservations || [], person.user_id);
      return {
        userId: person.user_id,
        plan: planTripRoute(
          {
            days: scope,
            assignments: scoped.assignments,
            reservations: scoped.reservations,
            accommodations: staysForPerson(accommodations, reservations || [], person.user_id),
            optimizeFromAccommodation,
            toursEnabled,
            places,
            storedAssignments: assignments || {},
            viasByDay: input.roadtripVias,
            tourStageStops: input.tourStageStops,
          },
          profile
        ),
      };
    });
  }, [
    scope,
    others,
    assignments,
    reservations,
    accommodations,
    optimizeFromAccommodation,
    toursEnabled,
    places,
    profile,
    input.roadtripVias,
    input.tourStageStops,
  ]);

  // Only the geometry decides whether the legs have to be asked for again — renaming a
  // place must not start a routing round for every other person on the trip.
  const planKey = useMemo(
    () =>
      plans
        .map(
          ({ userId, plan }) =>
            `${userId}@${plan
              .flatMap(({ runs }) =>
                runs.map((chunks) =>
                  chunks
                    .map(
                      (c) => `${c.mode}>${c.waypoints.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|')}`
                    )
                    .join('+')
                )
              )
              .join('/')}`
        )
        .join(';'),
    [plans]
  );

  const straight = useMemo(
    () =>
      ghostLinesOf(
        plans,
        plans.map(({ plan }) => straightLinesOf(plan)),
        !everyone
      ),
    [plans, everyone]
  );
  // What the router has answered, and for which plan. Keyed rather than cleared, so a
  // plan that changed shows its own straight lines without the effect having to reset
  // state on the way in — and an answer that arrives for a plan already replaced is
  // simply not the one being drawn.
  const [answered, setAnswered] = useState<{ key: string; perPerson: [number, number][][][] } | null>(null);

  // A round restarted because the plans were rebuilt costs nothing it did not already
  // cost: `routeTripLegs` paces only what goes to the network, and every leg it asked
  // for before comes straight back out of the route cache.
  useEffect(() => {
    if (!plans.length) return;
    const controller = new AbortController();
    const perPerson = plans.map(({ plan }) => straightLinesOf(plan));
    void (async () => {
      for (const [i, { plan }] of plans.entries()) {
        const routed = await routeTripLegs(plan, { tripId, signal: controller.signal, unit: distanceUnit });
        if (controller.signal.aborted) return;
        perPerson[i] = summariseTripRoute(assembleTripRoute(plan, routed)).lines;
        setAnswered({ key: planKey, perPerson: [...perPerson] });
      }
    })();
    return () => controller.abort();
  }, [plans, planKey, tripId, distanceUnit]);

  return useMemo(
    () => (answered?.key === planKey ? ghostLinesOf(plans, answered.perPerson, !everyone) : straight),
    [answered, planKey, plans, everyone, straight]
  );
}

/**
 * The bookings somebody else travels, which the booking overlay draws faint (#2150).
 *
 * Trip-wide rather than per day, because that overlay is: a flight across two days is
 * one booking and one arc. A carrier booking is never a route line of its own — you do
 * not drive the flight — so this is the only way somebody else's long journey shows at
 * all, and a day with nothing but their train on it is exactly where it matters.
 *
 * Read where the overlay is drawn rather than passed down through the map, so neither
 * renderer carries a prop for it. With the whole party chosen nothing is somebody
 * else's, so nothing fades.
 */
export function useGhostBookingIds(): number[] {
  const tripId = useTripStore((s) => s.trip?.id ?? null);
  const { focus, everyone } = useRouteLensView(tripId);
  const reservations = useTripStore((s) => s.reservations);
  return useMemo(
    () => (focus == null || everyone ? [] : bookingsNotFor(reservations || [], focus)),
    [focus, everyone, reservations]
  );
}
