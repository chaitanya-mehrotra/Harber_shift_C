import React from 'react';
import { cost, label } from './client.js';
import { addDays, daysBetween, formatFullDate, formatRange, formatShortDate } from './geo.js';

function strategyTitle(option, disruptedPortName, activeEvent) {
  if (option.kind === 'wait') {
    return activeEvent?.port_status === 'restricted'
      ? `Wait at ${disruptedPortName}`
      : `Wait for ${disruptedPortName} to reopen`;
  }
  if (option.option_id === 'reroute-fastest') return 'Fastest alternative route';
  if (option.option_id === 'reroute-cheapest') return 'Cheapest alternative route';
  if (option.kind === 'reroute') return `Alternative route (${option.option_id})`;
  return `Replacement supplier (${option.option_id})`;
}

export function Recovery({ report, ports = [], selected, select, onGoToDisruptions }) {
  const activeEvent = report.events[0] ?? null;
  const disruptedPortName =
    (activeEvent && ports.find((p) => p.port_id === activeEvent.port_id)?.port_name) ??
    activeEvent?.port_id ??
    'Port';

  if (!report.recovery.length) {
    return (
      <section className="panel">
        <div className="recovery-header">
          <h1>Recovery Options</h1>
          <p className="detail">
            Apply a disruption event that affects a shipment to compare waiting vs. alternative sourcing or rerouting.
          </p>
        </div>
        {onGoToDisruptions && (
          <button type="button" className="primary" onClick={onGoToDisruptions}>
            Go to Disruptions →
          </button>
        )}
      </section>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      {report.recovery.map((item) => {
        const impact = report.impacts.find((imp) => imp.shipment_id === item.shipment_id);
        const deadline = report.customer_deadline ?? impact?.deadline;
        const feasibleOptions = item.options.filter((opt) => opt.status !== 'rejected');
        const rejectedOptions = item.options.filter((opt) => opt.status === 'rejected');
        const baselineEta = report.manufacturing
          ? report.cascade.find((task) => task.task_id === 'delivery')?.baseline.finish
          : impact?.baseline_eta;

        const activeOption =
          (selected?.shipment_id === item.shipment_id
            ? feasibleOptions.find((opt) => opt.option_id === selected.option_id)
            : null) ??
          feasibleOptions.find((opt) => opt.option_id === item.recommended_id) ??
          feasibleOptions[0] ??
          null;

        const renderMetrics = (option) => {
          const isWait = option.kind === 'wait';
          const isSupplier = option.kind === 'supplier';
          const lateDays =
            option.late_days ?? (deadline && option.eta ? Math.max(0, daysBetween(option.eta, deadline)) : 0);
          const beforeDeadlineDays =
            deadline && option.eta ? Math.max(0, daysBetween(deadline, option.eta)) : 0;
          const delayFromBaseline =
            baselineEta && option.eta ? Math.max(0, daysBetween(option.eta, baselineEta)) : 0;
          const additionalCostDisplay = !isSupplier
            ? cost(option.freight_inr)
            : option.purchase_inr != null
            ? cost(option.purchase_inr)
            : '—';
          const totalCost =
            option.total_future_inr != null
              ? cost(option.total_future_inr)
              : cost((option.freight_inr ?? 0) + (option.penalty_inr ?? 0));

          return {
            isWait,
            isSupplier,
            lateDays,
            beforeDeadlineDays,
            delayFromBaseline,
            additionalCostDisplay,
            totalCost,
          };
        };

        return (
          <section key={item.shipment_id} aria-label={`Recovery options for ${item.shipment_id}`}>
            <div className="recovery-header">
              <h1>
                Recovery Options · {item.shipment_id} · Contract {item.contract_id}
              </h1>
              <p className="detail tabular">
                {activeEvent
                  ? `${disruptedPortName} ${label(activeEvent.port_status)} (${formatRange(
                      activeEvent.start,
                      addDays(activeEvent.start, Math.max(0, activeEvent.duration_days - 1)),
                    )})`
                  : 'Active disruption'}
                {deadline ? ` · Customer Deadline: ${formatFullDate(deadline)}` : ''}
              </p>
            </div>

            {feasibleOptions.length > 0 && activeOption && (() => {
              const m = renderMetrics(activeOption);
              const isRec = activeOption.option_id === item.recommended_id;
              return (
                <div className="panel recovery-selector-panel">
                  <div className="recovery-dropdown-row">
                    <label className="recovery-dropdown-label">
                      <span>Select recovery strategy</span>
                      <select
                        aria-label={`Select recovery strategy for ${item.shipment_id}`}
                        value={activeOption.option_id}
                        onChange={(e) => {
                          const found = feasibleOptions.find((opt) => opt.option_id === e.target.value);
                          if (found) select({ ...found, shipment_id: item.shipment_id });
                        }}
                      >
                        {feasibleOptions.map((opt) => (
                          <option key={opt.option_id} value={opt.option_id}>
                            {strategyTitle(opt, disruptedPortName, activeEvent)}
                            {opt.option_id === item.recommended_id ? ' (Recommended)' : ''}
                            {opt.status === 'conditional' ? ' · Conditional' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="recovery-selector-badges">
                      {isRec && <span className="badge cyan">Backend Recommended</span>}
                      <span className={`badge ${m.lateDays > 0 ? 'red' : 'cyan'}`}>
                        {m.lateDays > 0
                          ? `${m.lateDays} ${m.lateDays === 1 ? 'day' : 'days'} past deadline`
                          : `Meets ${deadline ? formatShortDate(deadline) : ''} deadline`}
                      </span>
                    </div>
                  </div>

                  <div className="recovery-selected-summary tabular" aria-live="polite">
                    <div className="summary-metric">
                      <span className="recovery-row-label">Estimated Arrival</span>
                      <strong style={{ color: m.lateDays === 0 ? 'var(--cyan)' : 'var(--amber)' }}>
                        {activeOption.eta ? formatFullDate(activeOption.eta) : '—'}
                      </strong>
                    </div>
                    <div className="summary-metric">
                      <span className="recovery-row-label">Schedule Delay</span>
                      <strong>
                        {m.delayFromBaseline > 0
                          ? `${m.delayFromBaseline} ${m.delayFromBaseline === 1 ? 'day' : 'days'} delayed`
                          : 'On baseline schedule'}
                      </strong>
                    </div>
                    <div className="summary-metric">
                      <span className="recovery-row-label">
                        {m.isSupplier ? 'Supplier / Freight Cost' : 'Remaining Freight'}
                      </span>
                      <strong>
                        {m.isSupplier
                          ? `${m.additionalCostDisplay} + ${cost(activeOption.freight_inr)} freight`
                          : m.additionalCostDisplay}
                      </strong>
                    </div>
                    <div className="summary-metric">
                      <span className="recovery-row-label">Estimated Penalty / Total</span>
                      <strong>
                        {cost(activeOption.penalty_inr)} / {m.totalCost}
                      </strong>
                    </div>
                  </div>

                  <p className="detail recovery-reasoning">
                    <strong>Recommendation reasoning:</strong> {activeOption.reason}
                    {activeOption.route_ids?.length > 0 && ` (Routes: ${activeOption.route_ids.join(' → ')})`}
                  </p>
                </div>
              );
            })()}

            <div className="recovery-cards">
              {feasibleOptions.map((option, idx) => {
                const m = renderMetrics(option);
                const isRecommended = option.option_id === item.recommended_id;
                const isSelected =
                  selected?.option_id === option.option_id && selected?.shipment_id === item.shipment_id;

                return (
                  <article
                    key={option.option_id}
                    className={`recovery-card${isRecommended ? ' recommended' : ''}${
                      isSelected ? ' selected-option' : ''
                    }`}
                  >
                    <div className="recovery-card-head">
                      <h2 style={{ fontSize: '1.12rem' }}>
                        Option {idx + 1}:{' '}
                        {m.isWait
                          ? (activeEvent?.port_status === 'restricted' ? `Wait at ${disruptedPortName}` : `Wait for ${disruptedPortName} to reopen`)
                          : option.kind === 'reroute'
                          ? `Reroute (${option.option_id})`
                          : `Use replacement supplier ${option.option_id}`}
                      </h2>
                      <span className={`badge ${m.lateDays === 0 ? 'cyan' : 'neutral'}`}>
                        {m.isWait
                          ? 'Baseline action'
                          : m.lateDays === 0
                          ? 'Available · Meets deadline'
                          : label(option.status)}
                      </span>
                    </div>

                    <div className="recovery-rows tabular">
                      <div className="recovery-row">
                        <span className="recovery-row-label">
                          {m.isSupplier ? 'Replacement delivery' : 'Original shipment arrival'}
                        </span>
                        <span
                          className="recovery-row-value"
                          style={{ color: m.lateDays === 0 ? 'var(--cyan)' : 'var(--amber)' }}
                        >
                          {option.eta ? formatFullDate(option.eta) : '—'}
                          {m.isWait && m.delayFromBaseline > 0 && ` (${m.delayFromBaseline} days delayed)`}
                          {!m.isWait && m.beforeDeadlineDays > 0 && ` (${m.beforeDeadlineDays} days before deadline)`}
                        </span>
                      </div>

                      <div className="recovery-row">
                        <span className="recovery-row-label">Deadline status</span>
                        <span className="recovery-row-value">
                          {m.lateDays > 0 ? (
                            <span className="badge red">
                              {m.lateDays} {m.lateDays === 1 ? 'day' : 'days'} past{' '}
                              {deadline ? formatShortDate(deadline) : ''} deadline
                            </span>
                          ) : (
                            <span className="badge cyan">
                              Meets {deadline ? formatShortDate(deadline) : ''} deadline
                            </span>
                          )}
                        </span>
                      </div>

                      <div className="recovery-row">
                        <span className="recovery-row-label">Estimated penalty</span>
                        <span
                          className="recovery-row-value"
                          style={!m.isWait ? { color: 'var(--text-primary)' } : { color: 'var(--amber)' }}
                        >
                          {cost(option.penalty_inr)}
                          {!m.isWait && m.lateDays === 0 && deadline ? ` (meets ${formatShortDate(deadline)} deadline)` : ''}
                        </span>
                      </div>

                      <div className="recovery-row">
                        <span className="recovery-row-label">
                          {m.isSupplier ? 'Supplier quote / cost' : 'Remaining freight'}
                        </span>
                        <span className="recovery-row-value">{m.additionalCostDisplay}</span>
                      </div>

                      <div className="recovery-row">
                        <span className="recovery-row-label">Notes</span>
                        <span className="recovery-row-value" style={{ fontWeight: 450, color: 'var(--text-muted)' }}>
                          {option.reason}
                        </span>
                      </div>
                    </div>

                    <div className="recovery-card-foot">
                      <button
                        type="button"
                        className={!m.isWait || isRecommended ? 'primary' : ''}
                        aria-pressed={isSelected}
                        onClick={() => select({ ...option, shipment_id: item.shipment_id })}
                      >
                        {isSelected
                          ? `Selected: ${m.isWait ? 'Wait' : option.option_id}`
                          : m.isWait
                          ? 'Select Wait'
                          : `Select ${option.option_id} →`}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {rejectedOptions.length > 0 && (
              <section className="panel unavailable-options" aria-label={`Unavailable options for ${item.shipment_id}`}>
                <h2 style={{ fontSize: '1.02rem', marginBottom: '0.5rem' }}>
                  Unavailable Options &amp; Rejection Reasons ({rejectedOptions.length})
                </h2>
                <ul className="rejected-list">
                  {rejectedOptions.map((opt) => (
                    <li key={opt.option_id}>
                      <span className="badge red" style={{ marginRight: '0.5rem' }}>Unavailable</span>
                      <strong>{strategyTitle(opt, disruptedPortName, activeEvent)}</strong> ({label(opt.kind)}) —{' '}
                      <span className="detail">{opt.reason}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </section>
        );
      })}
    </div>
  );
}
