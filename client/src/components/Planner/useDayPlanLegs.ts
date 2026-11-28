import { useEffect, useRef, useState } from 'react';

import { withinDriveRange } from '@trek/shared/roadtrip';

import type { Accommodation, AssignmentsMap, Day, Place, RouteSegment } from '../../types';
import {
  getSpanPhase,
  getTransportRouteEndpoints,
  hidesOnMiddleDay,
  isCarrierTransport,
  type MergedItem,
} from '../../utils/dayMerge';
import {
  getDayBookendHotels,
  shouldDrawEveningLeg,
  shouldDrawMorningLeg,
  type CarrierEdge,
} from '../../utils/dayOrder';
import { dayViaLookup, type ViasByDay } from '../../utils/dayRouteVias';
import { routeLeg, type LegEnd } from '../Map/dayRouteLeg';
import type { DayRoutePoint } from '../Map/dayRoutePlan';
import { projectedById, type TourStageStops } from '../Map/dayTourProjection';
import { resolveLegMode } from './legMode';

/** A hotel bookend leg of one day: the drive out of the morning stay, or back into the evening one. */
export interface HotelLeg {
  seg: RouteSegment;
  name: string;
  targetId?: number;
}

/** The legs of one day, by the id of the row each is shown under. */
export type DayLegs = Record<number, RouteSegment>;

/** A point of a day's drive, carrying the id of the row the leg leaving it belongs to. */
type RunPoint = DayRoutePoint & { id: number };

/** Where the tours of a day run, as `projectedById` answers it. */
type Projected = ReturnType<typeof projectedById>;

/** A row that is on the day but not on the drive: taken out of the route, or somebody else's. */
type OffRoute = (item: MergedItem) => boolean;

/**
 * A waypoint for the bookend decision. Transport endpoints count too, so the hotel legs
 * connect even when the day starts or ends with a booking rather than a place.
 */
interface WayPoint {
  lat: number;
  lng: number;
  isPlace: boolean;
  time: string | null;
  carrierEdge?: CarrierEdge;
  leg_transport_mode?: string | null;
  incoming_leg_transport_mode?: string | null;
  id?: number;
}

/** The run being built, and the finished ones beside it. */
interface RunState {
  runs: RunPoint[][];
  cur: RunPoint[];
  /**
   * A run is only a real drive when it holds an actual place. Two back-to-back transports
   * (two flights on one day) would otherwise pair the first's arrival with the second's
   * departure into a phantom airport→airport leg — the flight, not a drive — and surface
   * it as a bogus connector distance (#1394).
   */
  hasPlace: boolean;
}

const closeRun = (s: RunState): void => {
  if (s.cur.length >= 2 && s.hasPlace) s.runs.push(s.cur);
  s.cur = [];
  s.hasPlace = false;
};

/**
 * The open run may hold nothing but a far-away arrival endpoint, which is no more
 * drivable in this direction than the other way round (#2133).
 */
const breakIfUnreachable = (s: RunState, at: { lat: number; lng: number }): void => {
  const prev = s.cur[s.cur.length - 1];
  if (prev && !prev.isPlace && !withinDriveRange(prev, at)) closeRun(s);
};

/** A tour fills the stretch between its own ends, so the day's drive stops at one and resumes at the other. */
function addTour(
  s: RunState,
  data: MergedItem['data'] & { id: number },
  tour: NonNullable<ReturnType<Projected['get']>>
): void {
  const stop = data as { id: number; incoming_leg_transport_mode?: string | null; leg_transport_mode?: string | null };
  if (tour.kind !== 'tour') return;
  if (tour.start) {
    breakIfUnreachable(s, tour.start);
    s.cur.push({
      id: stop.id,
      ...tour.start,
      isPlace: true,
      incoming_leg_transport_mode: stop.incoming_leg_transport_mode ?? null,
    });
    s.hasPlace = true;
  }
  closeRun(s);
  if (tour.end) {
    s.cur.push({ id: stop.id, ...tour.end, isPlace: true, leg_transport_mode: stop.leg_transport_mode ?? null });
    s.hasPlace = true;
  }
}

/**
 * Each run point carries the ORIGIN assignment's per-segment travel mode (#1281): the leg
 * from this point to the next is routed with it (null = inherit the day default).
 */
function addPlace(
  s: RunState,
  data: {
    id: number;
    place: { lat: number; lng: number };
    leg_transport_mode?: string | null;
    incoming_leg_transport_mode?: string | null;
  }
): void {
  breakIfUnreachable(s, { lat: data.place.lat, lng: data.place.lng });
  s.cur.push({
    id: data.id,
    assignmentId: data.id,
    lat: data.place.lat,
    lng: data.place.lng,
    isPlace: true,
    leg_transport_mode: data.leg_transport_mode ?? null,
    incoming_leg_transport_mode: data.incoming_leg_transport_mode ?? null,
  });
  s.hasPlace = true;
}

/** A booking either breaks the drive at its own two ends, or is a row the drive passes through. */
function addTransport(s: RunState, r: MergedItem['data'] & { id: number; type?: string }, dayId: number): void {
  const { from, to } = getTransportRouteEndpoints(r as never, dayId);
  if (from || to) {
    // Located transport: route to its departure point, break the run (the flight/train
    // itself isn't driven), and let its arrival start the next. ...but only when you could
    // have driven there from the stop before it. A long-haul departure airport that sorted
    // in after the day's local stops is not the end of a drive, and pairing them produces a
    // phantom connector with an ocean-crossing distance (#2133).
    const prev = s.cur[s.cur.length - 1];
    if (from && (!prev || withinDriveRange(prev, from)))
      s.cur.push({ id: r.id, lat: from.lat, lng: from.lng, isPlace: false });
    closeRun(s);
    if (to) s.cur.push({ id: r.id, lat: to.lat, lng: to.lng, isPlace: false });
    return;
  }
  // No location: ignore for routing, but attribute the through-leg to the booking so its
  // distance/duration shows under it (purely cosmetic). Not for a car rental's middle days
  // or a multi-day parking's though: those rows aren't rendered in the timeline, so
  // re-keying would drop the leg entirely (#1504).
  const spansMiddle = r.type === 'car' && getSpanPhase(r as never, dayId) === 'middle';
  if (s.cur.length > 0 && !spansMiddle && !hidesOnMiddleDay(r as never, dayId)) {
    s.cur[s.cur.length - 1] = { ...s.cur[s.cur.length - 1], id: r.id };
  }
}

/** The day's located stops grouped into drives, split at the bookings you do not drive. */
function runsOfDay(merged: MergedItem[], projected: Projected, dayId: number, offRoute: OffRoute): RunPoint[][] {
  const s: RunState = { runs: [], cur: [], hasPlace: false };
  for (const it of merged) {
    if (offRoute(it)) continue;
    const tour = it.type === 'place' ? projected.get(it.data.id) : undefined;
    if (tour?.kind === 'tour') addTour(s, it.data as never, tour);
    else if (it.type === 'place' && it.data.place?.lat && it.data.place?.lng) addPlace(s, it.data as never);
    else if (it.type === 'transport') addTransport(s, it.data as never, dayId);
  }
  closeRun(s);
  return s.runs;
}

/**
 * Every located waypoint of the day in order, transport endpoints included.
 *
 * Whether each is a place and its time let the bookend decision drop a leg that isn't
 * real: a check-in hotel never drove to a departure airport (#1321), and a place timed
 * before check-in / after check-out means you weren't at the hotel then (#1465). A carrier
 * endpoint (flight/train/ferry/cruise/coach — not a hire car you keep driving) also records
 * WHICH end it is, so a leg you flew rather than drove can be dropped (#2133).
 */
function waypointsOfDay(merged: MergedItem[], projected: Projected, dayId: number, offRoute: OffRoute): WayPoint[] {
  return merged.filter((it) => !offRoute(it)).flatMap((it) => waypointsOfItem(it, projected, dayId));
}

/** The waypoints one row of the day contributes: a tour's two ends, a stop, or a booking's. */
function waypointsOfItem(it: MergedItem, projected: Projected, dayId: number): WayPoint[] {
  if (it.type === 'transport') {
    const { from, to } = getTransportRouteEndpoints(it.data, dayId);
    const edge = (p: { lat: number; lng: number }, role: CarrierEdge): WayPoint => ({
      lat: p.lat,
      lng: p.lng,
      isPlace: false,
      time: null,
      carrierEdge: isCarrierTransport(it.data) ? role : null,
    });
    return [...(from ? [edge(from, 'departure')] : []), ...(to ? [edge(to, 'arrival')] : [])];
  }
  if (it.type !== 'place') return [];
  const stop = it.data;
  const time = stop.place?.place_time ?? null;
  const tour = projected.get(stop.id);
  if (tour?.kind === 'tour') {
    return [
      ...(tour.start
        ? [
            {
              ...tour.start,
              isPlace: true,
              time,
              id: stop.id,
              incoming_leg_transport_mode: stop.incoming_leg_transport_mode ?? null,
            },
          ]
        : []),
      ...(tour.end
        ? [{ ...tour.end, isPlace: true, time, id: stop.id, leg_transport_mode: stop.leg_transport_mode ?? null }]
        : []),
    ];
  }
  if (!stop.place?.lat || !stop.place?.lng) return [];
  return [
    {
      lat: stop.place.lat,
      lng: stop.place.lng,
      isPlace: true,
      time,
      id: stop.id,
      leg_transport_mode: stop.leg_transport_mode ?? null,
      incoming_leg_transport_mode: stop.incoming_leg_transport_mode ?? null,
    },
  ];
}

/** Whether a row puts a point on the day's drive at all, which is what makes it an edge of it. */
function routeWaypointOf(projected: Projected, dayId: number, offRoute: OffRoute) {
  return (item: MergedItem): boolean => {
    if (item.type === 'place') {
      if (offRoute(item)) return false;
      const tour = projected.get(item.data.id);
      if (tour?.kind === 'tour') return !!tour.start || !!tour.end;
      return !!item.data.place?.lat && !!item.data.place?.lng;
    }
    if (item.type !== 'transport') return false;
    const { from, to } = getTransportRouteEndpoints(item.data, dayId);
    return !!from || !!to;
  };
}

/** A hotel leg is only real when the hotel could have been driven to from that waypoint. */
function reachableFrom(
  h: { place_lat?: number | null; place_lng?: number | null } | undefined,
  w: WayPoint | undefined
): boolean {
  if (!h || !w || w.isPlace || h.place_lat == null || h.place_lng == null) return true;
  return withinDriveRange({ lat: h.place_lat, lng: h.place_lng }, w);
}

/** What one day's connectors need: its drives, and which hotel bookend legs to draw. */
interface DayLegPlan {
  runs: RunPoint[][];
  startHotel?: Accommodation;
  endHotel?: Accommodation;
  firstWay?: WayPoint;
  lastWay?: WayPoint;
  wantTop: boolean;
  wantBottom: boolean;
}

/** One day's rows, as the bookend decision reads them. */
interface DayRows {
  merged: MergedItem[];
  projected: Projected;
  wayPts: WayPoint[];
  offRoute: OffRoute;
}

/** Where the trip sleeps, and whether the day's drive is bookended by it at all. */
interface StayContext {
  days: Day[];
  accommodations: Accommodation[];
  optimizeFromAccommodation: boolean | undefined;
}

/**
 * The hotel bookend legs: the drive from the day's accommodation to its first located
 * waypoint (morning) and from the last one back (evening). Only when the "optimize from
 * accommodation" setting is on and the day has a hotel.
 */
function bookendsOfDay(
  dayId: number,
  { merged, projected, wayPts, offRoute }: DayRows,
  { days, accommodations, optimizeFromAccommodation }: StayContext
): Omit<DayLegPlan, 'runs'> {
  const day = days.find((d) => d.id === dayId);
  const bookends = day && optimizeFromAccommodation !== false ? getDayBookendHotels(day, days, accommodations) : null;
  const startHotel = bookends?.morning;
  const endHotel = bookends?.evening;
  const firstWay = wayPts[0];
  const lastWay = wayPts[wayPts.length - 1];
  const onRoute = routeWaypointOf(projected, dayId, offRoute);
  // Same carrier evidence the map route uses (#2157): with a located carrier endpoint on
  // the day, the no-time default must not open a hotel leg.
  const dayHasCarrier = wayPts.some((w) => w.carrierEdge != null);
  const tourOf = (item: MergedItem | undefined) => (item?.type === 'place' ? projected.get(item.data.id) : undefined);
  const firstTour = tourOf(merged.find(onRoute));
  const lastTour = tourOf([...merged].reverse().find(onRoute));
  const drawn = (hotel: Accommodation | undefined, way: WayPoint | undefined, morning: boolean) =>
    !!(
      hotel &&
      way &&
      bookends &&
      day &&
      (morning ? shouldDrawMorningLeg : shouldDrawEveningLeg)(bookends, day, way, dayHasCarrier)
    ) && reachableFrom(hotel, way);
  const wantTop = !(firstTour?.kind === 'tour' && !firstTour.start) && drawn(startHotel, firstWay, true);
  const wantBottom = !(lastTour?.kind === 'tour' && !lastTour.end) && drawn(endHotel, lastWay, false);
  return { startHotel, endHotel, firstWay, lastWay, wantTop, wantBottom };
}

const hotelName = (a: Accommodation) =>
  (a as unknown as { place_name?: string; reservation_title?: string }).place_name ||
  (a as unknown as { reservation_title?: string }).reservation_title ||
  '';

export interface DayPlanLegsInput {
  tripId: number;
  /** The days whose legs are wanted: the selected one on the desktop, each Route-toggled one on a phone (#1374). */
  routeDayIds: number[];
  /** `routeDayIds` as a string, which is what the round is keyed on. */
  routeDayKey: string;
  mergedItemsMap: Record<number, MergedItem[]>;
  assignments: AssignmentsMap;
  days: Day[];
  places: Place[];
  accommodations: Accommodation[];
  roadtripViasByDay?: ViasByDay;
  tourStageStops?: TourStageStops;
  toursEnabled: boolean;
  optimizeFromAccommodation: boolean | undefined;
  distanceUnit: string | undefined;
  routeProfile: string;
  /**
   * Whether a stop is on the plan of the person the day is read as (#2150). One somebody
   * else goes to is no waypoint of this person's drive, so the legs step over it exactly
   * as they step over a stop taken out of the route by hand.
   */
  onMyPlan: (row: { participants?: { user_id: number }[]; travelers?: { user_id: number }[] }) => boolean;
}

/** Everything the routing round needs that is not the plan itself. */
interface RoundContext {
  tripId: number;
  days: Day[];
  assignments: AssignmentsMap;
  roadtripViasByDay?: ViasByDay;
  distanceUnit: string | undefined;
  routeProfile: string;
  signal: AbortSignal;
}

/**
 * Ask the router for every leg of every day on the list, a few at a time.
 *
 * Answers what each day drew; the caller decides whether it is still the round it
 * wanted. Nothing here touches React, which is what keeps the hook below short enough
 * to read in one go.
 */
async function routeTheDays(
  routeDayIds: number[],
  planDay: (dayId: number) => DayLegPlan,
  ctx: RoundContext
): Promise<{ legsByDay: Record<number, DayLegs>; hotelByDay: Record<number, { top?: HotelLeg; bottom?: HotelLeg }> }> {
  const { tripId, days, assignments, roadtripViasByDay, distanceUnit, routeProfile, signal } = ctx;
  const legsByDay: Record<number, DayLegs> = {};
  const hotelByDay: Record<number, { top?: HotelLeg; bottom?: HotelLeg }> = {};

  // One cached OSRM/plugin call per leg, through the road trip's vias (#2580); shares
  // RouteCalculator's cache. tripId/dayId ride along for plugin route profiles (the
  // server access-checks them). Resolve a leg's mode (#1281): an explicit per-segment
  // override wins, then the day's saved default, then the live picker value. Sticky by
  // design — the day default never touches a leg that carries its own mode.
  const dayDefaultMode = (dayId: number): string =>
    days.find((d) => d.id === dayId)?.default_transport_mode || routeProfile;

  const viaLookup = dayViaLookup(assignments, roadtripViasByDay);
  const legBetween = (a: LegEnd, b: LegEnd, dayId: number, mode: string) =>
    routeLeg(a, b, viaLookup, { signal, profile: mode, tripId, dayId }, distanceUnit as never);

  // Collect every leg of every day first, then fetch them a few at a time. Each result
  // is stored under its own key, so nothing here depends on the order they come back
  // in — which is what lets them overlap at all.
  const tasks: (() => Promise<void>)[] = [];

  for (const dayId of routeDayIds) {
    const { runs, startHotel, endHotel, firstWay, lastWay, wantTop, wantBottom } = planDay(dayId);
    const dfMode = dayDefaultMode(dayId);
    const dayLegs: DayLegs = {};
    legsByDay[dayId] = dayLegs;
    for (const run of runs) {
      // One routing call per LEG, each with its own resolved mode, so a day can mix
      // walking/driving/plugin legs. RouteCalculator's cache is keyed per profile+coords,
      // so per-leg calls stay cheap and each leg is tagged with the mode it was drawn in.
      for (let i = 0; i < run.length - 1; i++) {
        const from = run[i];
        const to = run[i + 1];
        // A booking whose station is the stop itself leaves a leg that goes nowhere, as on the phone (CW-08).
        if ((!from.isPlace || !to.isPlace) && from.lat === to.lat && from.lng === to.lng) continue;
        const mode = resolveLegMode(from, to, dfMode);
        tasks.push(async () => {
          const seg = await legBetween(from, to, dayId, mode);
          if (seg) dayLegs[from.id] = seg;
        });
      }
    }
    const hotel: { top?: HotelLeg; bottom?: HotelLeg } = {};
    hotelByDay[dayId] = hotel;
    if (wantTop) {
      const mode = resolveLegMode({ isPlace: false }, firstWay!, dfMode);
      tasks.push(async () => {
        const seg = await legBetween(
          { lat: startHotel!.place_lat as number, lng: startHotel!.place_lng as number },
          { lat: firstWay!.lat, lng: firstWay!.lng },
          dayId,
          mode
        );
        if (seg)
          hotel.top = { seg, name: hotelName(startHotel!), targetId: firstWay!.isPlace ? firstWay!.id : undefined };
      });
    }
    if (wantBottom) {
      const mode = resolveLegMode(lastWay!, { isPlace: false }, dfMode);
      tasks.push(async () => {
        const seg = await legBetween(
          { lat: lastWay!.lat, lng: lastWay!.lng },
          { lat: endHotel!.place_lat as number, lng: endHotel!.place_lng as number },
          dayId,
          mode
        );
        if (seg)
          hotel.bottom = { seg, name: hotelName(endHotel!), targetId: lastWay!.isPlace ? lastWay!.id : undefined };
      });
    }
  }

  // Small pool on purpose: a week of days is dozens of legs and the routing host is
  // often a shared OSRM.
  let nextTask = 0;
  const runTasks = async () => {
    while (nextTask < tasks.length && !signal.aborted) await tasks[nextTask++]();
  };
  await Promise.all(Array.from({ length: Math.min(6, tasks.length) }, runTasks));

  if (signal.aborted) return { legsByDay, hotelByDay };
  // Days that ended up without a single leg were never in the map before.
  for (const dayId of Object.keys(legsByDay).map(Number)) {
    if (!Object.keys(legsByDay[dayId]).length) delete legsByDay[dayId];
  }
  for (const dayId of Object.keys(hotelByDay).map(Number)) {
    if (!hotelByDay[dayId].top && !hotelByDay[dayId].bottom) delete hotelByDay[dayId];
  }
  return { legsByDay, hotelByDay };
}

/**
 * Per-segment travel times shown as connectors between a day's located stops.
 *
 * Groups located places into runs (split at transports), one cached OSRM call per leg,
 * plus the hotel bookend legs. Shares RouteCalculator's cache with the map. Runs for
 * every day in `routeDayIds` — one selected day on the desktop, each Route-toggled day
 * on a phone (#1374).
 *
 * Lifted out of `DayPlanSidebar`: it is the day list's own copy of the run building the
 * map does in `buildDayRouteRuns`, and it was the largest single concern in a file that
 * had reached its size cap.
 */
export function useDayPlanLegs(input: DayPlanLegsInput): {
  routeLegs: Record<number, DayLegs>;
  hotelLegs: Record<number, { top?: HotelLeg; bottom?: HotelLeg }>;
} {
  const {
    tripId,
    routeDayIds,
    routeDayKey,
    mergedItemsMap,
    assignments,
    days,
    places,
    accommodations,
    roadtripViasByDay,
    tourStageStops,
    toursEnabled,
    optimizeFromAccommodation,
    distanceUnit,
    routeProfile,
    onMyPlan,
  } = input;
  // Nested per day so several Route-toggled phone days can't collide in one flat map —
  // assignment ids and reservation ids come from independent sequences and would
  // overwrite each other across days (#1374).
  const [routeLegs, setRouteLegs] = useState<Record<number, DayLegs>>({});
  const [hotelLegs, setHotelLegs] = useState<Record<number, { top?: HotelLeg; bottom?: HotelLeg }>>({});
  const legsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (legsAbortRef.current) legsAbortRef.current.abort();
    if (routeDayIds.length === 0) {
      setRouteLegs({});
      setHotelLegs({});
      return;
    }

    // Pure per-day plan. Side-effect free, so the async loop below only does OSRM I/O.
    const planDay = (dayId: number): DayLegPlan => {
      const merged = mergedItemsMap[dayId] || [];
      const projected = projectedById(assignments[String(dayId)] || [], toursEnabled, places, tourStageStops);
      // A booking counts as much as a stop: its endpoints are waypoints of the drive, so
      // one somebody else travels would otherwise put this person's day on a train they
      // are not on — and the leg out of its arrival station is a drive nobody makes.
      const offRoute: OffRoute = (it) =>
        it.type === 'place'
          ? !!it.data.route_excluded || !onMyPlan(it.data)
          : it.type === 'transport' && !onMyPlan(it.data);
      const wayPts = waypointsOfDay(merged, projected, dayId, offRoute);
      return {
        runs: runsOfDay(merged, projected, dayId, offRoute),
        ...bookendsOfDay(
          dayId,
          { merged, projected, wayPts, offRoute },
          { days, accommodations, optimizeFromAccommodation }
        ),
      };
    };

    const controller = new AbortController();
    legsAbortRef.current = controller;
    void routeTheDays(routeDayIds, planDay, {
      tripId,
      days,
      assignments,
      roadtripViasByDay,
      distanceUnit,
      routeProfile,
      signal: controller.signal,
    }).then(({ legsByDay, hotelByDay }) => {
      if (controller.signal.aborted) return;
      setRouteLegs(legsByDay);
      setHotelLegs(hotelByDay);
    });
    // routeDayIds is memoized from the same inputs as routeDayKey, so keying the effect
    // on the string is equivalent while staying stable across unrelated renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    routeDayKey,
    routeProfile,
    mergedItemsMap,
    accommodations,
    days,
    optimizeFromAccommodation,
    distanceUnit,
    toursEnabled,
    places,
    roadtripViasByDay,
    tourStageStops,
    onMyPlan,
  ]);

  return { routeLegs, hotelLegs };
}
