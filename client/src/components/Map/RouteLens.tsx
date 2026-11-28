import { Check, Users } from 'lucide-react';

import { useTranslation } from '../../i18n';
import { MAP_CARD_GLASS } from './mapControlShadow';
import { MapTogglePill } from './MapTogglePill';
import { useRouteLens } from './useRouteLens';

const CAPTION = 'calc(11px * var(--fs-scale-caption, 1))';
const ROW_TEXT = 'calc(12px * var(--fs-scale-body, 1))';

/**
 * The route lens (#2150): whose plan the map routes.
 *
 * A trip where people travel apart and meet again keeps one shared list of stops per
 * day, and a route drawn straight through all of it is a journey nobody makes — two
 * people starting in different cities get a line between their two homes. Picking a
 * person here draws the stops and bookings that person is on, in the order the day
 * already holds them; what names nobody is everybody's and stays on every route.
 *
 * One component for both shells, pill and list together, so the desktop planner and
 * the phone map each add it to their map stack with a single line and cannot drift.
 * It renders a fragment: the list sits above the pill in whichever column holds it,
 * the way the trip overview's panel sits above its own pill.
 */
export function RouteLensControl({ tripId, maxWidth = 240 }: { tripId: number | null; maxWidth?: number }) {
  const { t } = useTranslation();
  const lens = useRouteLens(tripId);

  // Nobody has their own part of this trip: there is one route and no choice to offer.
  if (!lens.available) return null;

  const option = (userId: number | null, name: string) => {
    const on = lens.activeId === userId;
    return (
      <button
        key={userId ?? 'party'}
        type="button"
        onClick={() => lens.follow(userId)}
        aria-pressed={on}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          width: '100%',
          padding: '7px 14px',
          textAlign: 'start',
          fontSize: ROW_TEXT,
          background: on ? 'var(--bg-hover)' : 'transparent',
          border: 'none',
          cursor: 'pointer',
        }}
      >
        <span
          className="text-content"
          style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {name}
        </span>
        {on && (
          <Check
            size={13}
            strokeWidth={2.5}
            className="text-accent"
            style={{ marginInlineStart: 'auto', flexShrink: 0 }}
            aria-hidden
          />
        )}
      </button>
    );
  };

  return (
    <>
      {lens.open && (
        <div
          data-testid="route-lens-panel"
          style={{
            pointerEvents: 'auto',
            borderRadius: 14,
            overflow: 'hidden',
            width: 'fit-content',
            maxWidth,
            ...MAP_CARD_GLASS,
          }}
        >
          <div
            className="text-content-muted"
            style={{ padding: '10px 14px 8px', fontSize: CAPTION, textTransform: 'uppercase', letterSpacing: 0.4 }}
          >
            {t('map.routeLens.label')}
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto', borderTop: '1px solid var(--border-primary)' }}>
            {option(null, t('map.routeLens.everyone'))}
            {lens.people.map((person) => option(person.user_id, person.username))}
          </div>
        </div>
      )}
      <MapTogglePill
        active={lens.activeId != null}
        onToggle={lens.toggle}
        label={lens.activeName ? t('map.routeLens.following', { name: lens.activeName }) : t('map.routeLens.label')}
        testId="route-lens-pill"
        icon={<Users size={17} strokeWidth={2} />}
        opensDialog
      />
    </>
  );
}
