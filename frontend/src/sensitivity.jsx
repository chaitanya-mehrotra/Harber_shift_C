import React, { useState } from 'react';
import { cost, label } from './client.js';
import { formatShortDate } from './geo.js';

function recommendationText(choices) {
  return Object.entries(choices).map(([shipment, choice]) => {
    let strategy = 'No feasible option';
    if (choice === 'wait') strategy = 'Wait';
    else if (choice?.startsWith('reroute-')) strategy = choice.endsWith('fastest') ? 'Fastest reroute' : 'Cheapest reroute';
    else if (choice) strategy = 'Supplier ' + choice;
    return shipment + ' · ' + strategy;
  }).join(', ') || 'No recovery needed';
}

export function Sensitivity({ analysis }) {
  const { event, durations, closures, example } = analysis;
  const [day, setDay] = useState(Math.max(1, Math.min(event.duration_days, 14)));
  const ranked = [...closures].sort((a, b) => b.penalty_inr - a.penalty_inr || a.port_id.localeCompare(b.port_id));
  const port = closures.find(row => row.port_id === event.port_id);
  const maximum = Math.max(0, ...durations.map(row => row.penalty_inr));
  const peak = Math.max(1, ranked[0]?.penalty_inr ?? 0);
  const axis = new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1,
  });
  const changes = durations.filter((row, index) => index > 0 &&
    JSON.stringify(row.recommendations) !== JSON.stringify(durations[index - 1].recommendations));
  const active = durations[day - 1];
  return (
    <div className="analytics-grid sensitivity">
      <article className="panel analytics-card" aria-label="Breaking-point analysis">
        <div>
          <h2>Breaking point</h2>
          <p className="detail">Synthetic · {example && 'E001 preset · '}{port?.port_name} {label(event.event_type)}
            {' · '}{event.port_status} from {formatShortDate(event.start)}</p>
        </div>
        {analysis.ml_unavailable && <p role="alert">ML unavailable. Some waits use rule-based estimates.</p>}
        <div className="penalty-readout tabular" aria-live="polite">
          <strong>Day {day} · {cost(active.penalty_inr)}</strong>
          <span>{recommendationText(active.recommendations)}</span>
        </div>
        <div className="duration-chart" role="group" aria-label="Penalty before recovery by disruption duration">
          <span aria-hidden="true" className="penalty-axis">
            <span>{maximum > 0 && axis.format(maximum)}</span>
            <span>{maximum > 0 && axis.format(maximum / 2)}</span>
            <span>₹0</span>
          </span>
          {durations.map(row => {
            const changed = changes.includes(row);
            return (
              <button type="button" key={row.days} aria-pressed={day === row.days}
                aria-label={'Day ' + row.days + ', ' + cost(row.penalty_inr) + ', ' + recommendationText(row.recommendations)}
                className={changed ? 'strategy-change' : ''}
                onClick={() => setDay(row.days)} onFocus={() => setDay(row.days)}>
                <span className="duration-column">
                  <i style={{ height: (100 * row.penalty_inr / (maximum || 1)) + '%' }} />
                </span>
                {row.days}
              </button>
            );
          })}
        </div>
        <p className="detail">Duration in days · Penalty before recovery</p>
        {changes.length ? (
          <ul className="strategy-changes" aria-label="Recovery changes">
            {changes.map(row => <li key={row.days}><strong>Day {row.days}</strong> · {recommendationText(durations[row.days - 2].recommendations)} → {recommendationText(row.recommendations)}</li>)}
          </ul>
        ) : <p className="detail">The recommendation stays the same across all 14 durations.</p>}
      </article>
      <article className="panel analytics-card" aria-label="Chokepoint ranking">
        <div>
          <h2>Chokepoint ranking</h2>
          <p className="detail">Synthetic · Each port closed separately for {event.duration_days} days from {formatShortDate(event.start)}. Ranked by penalty before recovery.</p>
        </div>
        {!ranked.some(row => row.penalty_inr) && <p className="detail">No penalties for this window. Try a longer closure or change the start date.</p>}
        <ol className="port-ranking tabular" tabIndex={0} aria-label="Port closure penalties">
          {ranked.map(row => (
            <li key={row.port_id}>
              <div>
                <span>{row.port_name}</span><strong>{cost(row.penalty_inr)}</strong>
                <i style={{ width: 100 * row.penalty_inr / peak + '%' }} />
              </div>
            </li>
          ))}
        </ol>
      </article>
    </div>
  );
}
