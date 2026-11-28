import { colorForUserId } from '../Budget/BudgetPanel.helpers';

/** The lines of the people the map is not following, and the colour each is drawn in. */
export interface GhostRoutes {
  lines: [number, number][][];
  colors: { line: string; casing: string }[];
}

export const NO_GHOST_ROUTES: GhostRoutes = { lines: [], colors: [] };

/**
 * How faint another person's route is. Enough to read where they go and that the two
 * lines are different journeys, not so much that it competes with the route being
 * followed — the casing is fainter still, so a ghost reads as one thin line rather than
 * as the two-tone road the followed route is drawn as.
 */
const GHOST_ALPHA = 0.32;
const GHOST_CASING_ALPHA = 0.14;

/**
 * What a booking somebody else travels keeps of its usual strength. A booking is drawn
 * by its own overlay in its own colours, so it is faded by a factor rather than given a
 * ghost colour: a dimmed flight arc still reads as a flight arc.
 */
export const GHOST_BOOKING_DIM = 0.35;

/** `#rrggbb` at `alpha`, so a ghost keeps the person's own colour and only loses weight. */
function fade(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value;
  const n = Number.parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * The colour one person's route is drawn in: their own, faded while somebody else's is
 * the one being followed. It is the colour their avatar carries in the traveller picker
 * and the cost split, so a line on the map is traceable to the chip beside their name
 * without a legend — which is what makes several journeys at once readable.
 */
export function ghostColor(userId: number, faded = true): { line: string; casing: string } {
  const own = colorForUserId(userId).solid;
  if (!faded) return { line: own, casing: fade(own, 0.45) };
  return { line: fade(own, GHOST_ALPHA), casing: fade(own, GHOST_CASING_ALPHA) };
}

/**
 * The ghosts laid under the drawn route, as the one `route`/`routeColors`/`routeWalking`
 * set both map renderers take — the same way the trip overview hands them every day of
 * the trip in its own colour.
 *
 * Ghosts go first so the followed route draws over them rather than tinting it. Every
 * one of the three arrays is indexed by the same position, so the followed route's
 * colours and walked flags move along with it: a ghost that took an index and left the
 * flags where they were would dash somebody else's drive.
 */
export function withGhostRoutes(
  route: [number, number][][] | null | undefined,
  colors: ({ line: string; casing: string } | undefined)[] | null | undefined,
  walking: boolean[] | null | undefined,
  ghosts: GhostRoutes
): {
  route: [number, number][][] | null | undefined;
  colors: ({ line: string; casing: string } | undefined)[] | null | undefined;
  walking: boolean[] | null | undefined;
} {
  // Handed straight back without a ghost to lay under them, down to whether a caller
  // passes no colours as null or as undefined: the map is given what it was given.
  if (!ghosts.lines.length) return { route, colors, walking };
  const own = route ?? [];
  return {
    route: [...ghosts.lines, ...own],
    colors: [...ghosts.colors, ...own.map((_, i) => colors?.[i])],
    // A ghost is never dashed: it is drawn thin and faint already, and the mode it was
    // walked in is detail about a journey the reader is not following.
    walking: walking ? [...ghosts.lines.map(() => false), ...walking] : undefined,
  };
}
