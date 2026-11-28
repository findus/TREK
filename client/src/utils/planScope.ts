import type { AssignmentsMap } from '../types';

/**
 * A person named on a part of the trip. Stops carry them as `participants` and
 * bookings as `travelers`; both are `users` rows, a named guest included, so one
 * shape labels either.
 */
export interface PlanPerson {
  user_id: number;
  username: string;
}

/** A booking, which names its people where a stop names its participants. */
interface WithTravelers {
  travelers?: { user_id: number; username?: string }[] | null;
}

/** A booking that is a stay: `accommodation_id` is the row the day's bookends are read off. */
interface WithStayLink extends WithTravelers {
  accommodation_id?: number | string | null;
}

/**
 * Nobody named means everybody (the convention the participant picker writes —
 * selecting every member stores an empty list), so a stop or booking without
 * people is on every person's plan.
 */
const names = (people: { user_id: number }[] | null | undefined, userId: number): boolean =>
  !people?.length || people.some((p) => p.user_id === userId);

/**
 * Whether anyone on the trip has been given their own part of it (#2168): a stop with
 * participants or a booking with travellers. Without either, everybody goes everywhere
 * and there is nothing to tell apart — no personal plan to export, and no route to
 * draw per person.
 */
export function hasPersonalPlan(assignments: AssignmentsMap, reservations: WithTravelers[]): boolean {
  return (
    Object.values(assignments).some((list) => (list || []).some((a) => (a.participants || []).length > 0)) ||
    reservations.some((r) => (r.travelers || []).length > 0)
  );
}

/**
 * Whether one stop or booking is on the plan of the person being followed: it names
 * them, or it names nobody and is therefore everybody's. Without a person to follow,
 * everything is.
 */
export function isOnPlanOf(people: { user_id: number }[] | null | undefined, userId: number | null): boolean {
  return userId == null || names(people, userId);
}

/**
 * Everyone who has been given a part of this trip, each once, by name. Only people
 * actually named somewhere: the roster is longer, and a member who goes everywhere
 * has no route of their own to pick out.
 */
export function planPeople(assignments: AssignmentsMap, reservations: WithTravelers[]): PlanPerson[] {
  const byId = new Map<number, PlanPerson>();
  const add = (person: { user_id: number; username?: string }): void => {
    if (!byId.has(person.user_id))
      byId.set(person.user_id, { user_id: person.user_id, username: person.username ?? '' });
  };
  for (const list of Object.values(assignments)) {
    for (const assignment of list || []) (assignment.participants || []).forEach(add);
  }
  for (const reservation of reservations) (reservation.travelers || []).forEach(add);
  return [...byId.values()].sort((a, b) => a.username.localeCompare(b.username));
}

/**
 * The plan one person travels (#2168, #2150). A stop or booking that names its people
 * stays only when it names them; one that names nobody is everybody's and stays.
 *
 * This is the whole of the per-person route: the day's stops keep their stored order,
 * so filtering the list the route is built from is enough to turn one shared sequence
 * into the sequence each person actually travels.
 */
export function planForPerson<R extends WithTravelers>(
  assignments: AssignmentsMap,
  reservations: R[],
  userId: number
): { assignments: AssignmentsMap; reservations: R[] } {
  return {
    assignments: Object.fromEntries(
      Object.entries(assignments).map(([dayId, list]) => [
        dayId,
        (list || []).filter((a) => names(a.participants, userId)),
      ])
    ),
    reservations: reservations.filter((r) => names(r.travelers, userId)),
  };
}

/**
 * The stays one person sleeps in (#2150), which are the stays that bookend their days.
 *
 * A stay carries no people of its own; the booking that wrote it does, and points at it
 * with `accommodation_id` (the same link the day header reads to put a booking's name on
 * a stay). So the travellers of that booking are who the room is for. A stay nobody
 * booked, or a booking that names nobody, is everybody's and stays on every plan — which
 * is every trip that has not split its lodging.
 */
export function staysForPerson<A extends { id: number }>(
  stays: A[],
  reservations: WithStayLink[],
  userId: number
): A[] {
  const bookingOf = (stay: A) =>
    reservations.find((r) => r.accommodation_id != null && Number(r.accommodation_id) === stay.id);
  return stays.filter((stay) => {
    const booking = bookingOf(stay);
    return !booking || names(booking.travelers, userId);
  });
}

/**
 * The bookings somebody else travels (#2150): the ones that name people, none of whom is
 * this person. The map draws them faintly rather than dropping them, so a flight or a
 * train another traveller is on stays readable as part of the trip without being read as
 * part of this person's day.
 *
 * A booking that names nobody is everybody's and is never somebody else's.
 */
export function bookingsNotFor<R extends WithTravelers & { id: number }>(reservations: R[], userId: number): number[] {
  return reservations.filter((r) => !names(r.travelers, userId)).map((r) => r.id);
}
