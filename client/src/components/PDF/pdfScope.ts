import type { AssignmentsMap } from '../../types'
import { isServiceStopType } from '../Roadtrip/roadtripModel'

/**
 * The stops the day plan lists, out of everything the store holds for the trip.
 *
 * The stop a booked night wrote onto its check-in day is out whatever the switch says:
 * the day already shows that booking as its accommodation block, and the row would be
 * the same hotel a second time. The service stops go with the setting. One predicate
 * for the whole document, so the day lists, the route map, the cover's planned count
 * and every cost total agree with the plan and with each other, whichever shell asked.
 *
 * Narrowing the document to one person is `planForPerson` in `utils/planScope`, which
 * the planner map's route lens reads too.
 */
export function planAssignments(assignments: AssignmentsMap, showServiceStops: boolean): AssignmentsMap {
  return Object.fromEntries(Object.entries(assignments).map(([dayId, list]) => [
    dayId,
    (list || []).filter(a => a.accommodation_id == null && (showServiceStops || !isServiceStopType(a.place?.stop_type))),
  ]))
}
