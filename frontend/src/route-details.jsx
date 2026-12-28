import React, { useState } from 'react';
import { cost } from './client.js';

function describeRoute(route) {
  return [route.route_id, route.transit_days + (route.transit_days === 1 ? ' day' : ' days'),
    cost(route.cost_inr_per_container) + ' per container'].join(' · ');
}

export function useRouteDetails() {
  const [active, setActive] = useState(null);
  function hitArea(route, line) {
    const show = () => setActive(route);
    const hide = () => setActive(null);
    return (
      <path
        className="route-hit" d={line} tabIndex={0} role="button"
        aria-label={describeRoute(route)}
        onPointerEnter={event => { if (event.pointerType === 'mouse') show(); }}
        onPointerLeave={event => { if (event.pointerType === 'mouse') hide(); }}
        onFocus={show} onBlur={hide} onClick={show}
        onKeyDown={event => {
          if (event.key === 'Escape') hide();
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            show();
          }
        }}
      />
    );
  }

  return {
    hitArea,
    dismiss: () => setActive(null),
    tooltip: active && <div role="tooltip" className="route-tip tabular">{describeRoute(active)}</div>,
  };
}
