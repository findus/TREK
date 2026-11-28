/**
 * FE-LENS-STORE-001 to FE-LENS-STORE-004 (#2150): what the map draws, which is not the
 * same question as what the control shows.
 *
 * Reported from a trip where two people leave one city, sleep in two different ones and
 * meet again on the third day. "Everyone together" threaded all of it into one sequence:
 * a leg from one person's bed to the other's, and a third day starting from a town only
 * one of them woke up in. A route has to be somebody's, so the whole party is drawn as
 * every person's route at once — which is what `focus` and `everyone` say apart.
 */
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useAuthStore } from './authStore';
import { useRouteLensStore, useRouteLensUserId, useRouteLensView } from './routeLensStore';

const TRIP = 3;
const ME = 1;
const OTHER = 2;

const view = () => renderHook(() => useRouteLensView(TRIP)).result.current;
const shown = () => renderHook(() => useRouteLensUserId(TRIP)).result.current;

beforeEach(() => {
  useRouteLensStore.setState({ byTrip: {} });
  useAuthStore.setState({ user: { id: ME, username: 'alice' } as never });
});

describe('useRouteLensView', () => {
  it('FE-LENS-STORE-001: draws the reader own route until somebody chooses', () => {
    expect(view()).toEqual({ focus: ME, everyone: false });
    expect(shown()).toBe(ME);
  });

  it('FE-LENS-STORE-002: follows the person chosen', () => {
    useRouteLensStore.getState().follow(TRIP, OTHER);
    expect(view()).toEqual({ focus: OTHER, everyone: false });
    expect(shown()).toBe(OTHER);
  });

  it('FE-LENS-STORE-003: keeps a route of its own when the whole party is chosen', () => {
    useRouteLensStore.getState().follow(TRIP, null);
    // The others are drawn in full beside it rather than faintly under it, and the line
    // in full is still one person's: there is no such thing as the party's own route.
    expect(view()).toEqual({ focus: ME, everyone: true });
    // The control, unlike the map, has nobody to tick but "everyone together".
    expect(shown()).toBeNull();
  });

  it('FE-LENS-STORE-004: has no route of the reader to draw when nobody is signed in', () => {
    useAuthStore.setState({ user: null });
    expect(view()).toEqual({ focus: null, everyone: false });
    useRouteLensStore.getState().follow(TRIP, null);
    expect(view()).toEqual({ focus: null, everyone: true });
  });
});
