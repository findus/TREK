# TODO

Deferred findings. Each one is a real behaviour somebody tripped over, written down
with how it was reproduced so it can be picked up without rediscovering it.

## A stop does not take the time of the booking attached to it

Found while testing per-person routes (#2150) on day 4 of a shared trip.

A place was added to a day and a restaurant booking for 20:00–22:00 was linked to it.
The day plan renders that 20:00–22:00 badge under the stop, but the stop's own
`place_time` stays empty, and the day's order is taken from `place_time` (falling back
to the stored `order_index`). So the stop kept the position it was appended at — after
a 23:56 train — while reading on screen as if it happened at eight in the evening.

Two readings, and the choice is a product one:

- a stop with no time of its own sorts by the time of the booking linked to it, or
- the booking's time is shown differently, so it cannot be read as the stop's own.

The sort itself lives in `getMergedItems` (`client/src/utils/dayMerge.ts`), which reads
`place.place_time`; the server's own ordering is in `AssignmentsService` (`sortMinutes`).

## A stop that ends up alone draws no leg, and says nothing about it

Same day. Because that stop sorted last, after a booking that only contributes its
departure point on that day (the arrival belongs to the next day), it was left with no
waypoint before it. A run of one point is not a drive, so `buildDayRouteRuns` drops it
(pinned as FE-MAP-DRP-003) and the stop simply has no line — which reads as the route
being broken rather than as the stop being unreachable from the rest of the day.

Worth considering: say it on the stop, the way an off-route stop says it
(`dayplan.offRoute`), rather than leaving the line silently absent.

## Places

When I delete a place from a day, the place gets deleted everywhere

Also its weird that a place and reservations on top of a place can have dates and times, the places times should just be implicit from the reservations or activities on that place, and the place should just be a location pin for a day

## Roadtrip

Additional stops not honored