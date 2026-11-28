// FE-GHOST-001 to FE-GHOST-004 (#2150): the faint lines of everyone the map is not
// following, laid under the route it is.
//
// What is pinned here is the index contract. All three arrays the renderers take —
// lines, colours, walked flags — are read at the same position, so a ghost that took an
// index without the other two moving along would paint somebody else's colour on the
// followed route, or dash a drive nobody walked.
import { describe, expect, it } from 'vitest';

import { colorForUserId } from '../Budget/BudgetPanel.helpers';
import { ghostColor, NO_GHOST_ROUTES, withGhostRoutes } from './ghostRoutes';

const own: [number, number][][] = [
  [
    [1, 1],
    [2, 2],
  ],
  [
    [2, 2],
    [3, 3],
  ],
];
const ownColors = [
  { line: '#a', casing: '#b' },
  { line: '#c', casing: '#d' },
];
const ghosts = {
  lines: [
    [
      [9, 9],
      [8, 8],
    ],
  ] as [number, number][][],
  colors: [{ line: 'rgba(1, 2, 3, 0.32)', casing: 'rgba(1, 2, 3, 0.14)' }],
};

describe('ghostRoutes', () => {
  it('FE-GHOST-001: fades the colour the person already carries elsewhere', () => {
    const { solid } = colorForUserId(2);
    const faded = ghostColor(2);
    const channels = [1, 3, 5].map((at) => Number.parseInt(solid.slice(at, at + 2), 16));
    expect(faded.line).toBe(`rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, 0.32)`);
    // The casing is fainter than the line, so a ghost reads as one thin stroke.
    expect(faded.casing).toBe(`rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, 0.14)`);
    // Two different people are told apart, and one person is always the same colour.
    expect(ghostColor(1).line).not.toBe(ghostColor(2).line);
    expect(ghostColor(2)).toEqual(faded);
  });

  it('FE-GHOST-002: leaves the drawn route exactly as it was when there is no ghost', () => {
    const walking = [false, true];
    expect(withGhostRoutes(own, ownColors, walking, NO_GHOST_ROUTES)).toEqual({
      route: own,
      colors: ownColors,
      walking,
    });
    // Down to the spelling of "no colours": the map props are handed back untouched, so
    // a day without a lens passes exactly what it passed before the ghosts existed.
    expect(withGhostRoutes(own, undefined, undefined, NO_GHOST_ROUTES).colors).toBeUndefined();
  });

  it('FE-GHOST-003: puts ghosts first and moves the colours and flags with the route', () => {
    const merged = withGhostRoutes(own, ownColors, [false, true], ghosts);
    expect(merged.route).toEqual([...ghosts.lines, ...own]);
    // Index 0 is the ghost's own colour; the followed route keeps its two, shifted along.
    expect(merged.colors).toEqual([ghosts.colors[0], ...ownColors]);
    // The walked flag still lands on the leg that was walked, now at index 2.
    expect(merged.walking).toEqual([false, false, true]);
  });

  it('FE-GHOST-004: survives a route with no colours and no flags of its own', () => {
    const merged = withGhostRoutes(own, undefined, undefined, ghosts);
    expect(merged.route).toEqual([...ghosts.lines, ...own]);
    expect(merged.colors).toEqual([ghosts.colors[0], undefined, undefined]);
    expect(merged.walking).toBeUndefined();
  });
});
