import React, { useEffect, useMemo, useState } from 'react';
import { Sensitivity } from './sensitivity.jsx';
import { api, cost, label } from './client.js';

const CHART_COLORS = {
  cyan: 'var(--cyan)',
  amber: 'var(--amber)',
  red: 'var(--red)',
  blue: '#5FA8FF',
  violet: '#A78BFA',
  muted: '#6E849B',
};

function formatCompactInr(value) {
  if (value == null || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 10000000) return `₹${(value / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `₹${(value / 1000).toFixed(0)}k`;
  return `₹${Math.round(value)}`;
}

function DonutChart({ title, subtitle, segments }) {
  const [hovered, setHovered] = useState(null);
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (!total) {
    return (
      <article className="panel analytics-card">
        <h2>{title}</h2>
        <p className="detail">No shipments to group. Select a dataset with shipments in Shipments.</p>
      </article>
    );
  }
  const size = 190;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 68;
  const strokeWidth = 26;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;
  const arcs = segments.map((seg) => {
    const fraction = total > 0 ? seg.value / total : 0;
    const dash = fraction * circumference;
    const arc = {
      ...seg,
      fraction,
      dash,
      offset,
    };
    offset += dash;
    return arc;
  });

  const active = hovered != null ? arcs[hovered] : null;

  return (
    <article className="panel analytics-card">
      <div className="analytics-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="detail">{subtitle}</p>}
        </div>
      </div>
      <div className="donut-layout">
        <div className="donut-svg-wrap">
          <svg viewBox={`0 0 ${size} ${size}`} className="donut-svg" role="img" aria-label={title}>
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke="rgba(244, 241, 232, 0.08)"
              strokeWidth={strokeWidth}
            />
            {arcs.map((arc, idx) =>
              arc.value > 0 ? (
                <circle
                  key={arc.label}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={hovered === idx ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${arc.dash} ${circumference - arc.dash}`}
                  strokeDashoffset={-arc.offset}
                  transform={`rotate(-90 ${cx} ${cy})`}
                  style={{ transition: 'stroke-width 150ms ease, opacity 150ms ease', cursor: 'pointer' }}
                  opacity={hovered == null || hovered === idx ? 1 : 0.45}
                  onMouseEnter={() => setHovered(idx)}
                  onMouseLeave={() => setHovered(null)}
                />
              ) : null,
            )}
            <text x={cx} y={cy - 4} textAnchor="middle" className="donut-center-num tabular">
              {active ? active.value : total}
            </text>
            <text x={cx} y={cy + 15} textAnchor="middle" className="donut-center-label">
              {active ? active.label : 'Total'}
            </text>
          </svg>
        </div>
        <ul className="chart-legend tabular">
          {arcs.map((arc, idx) => (
            <li
              key={arc.label}
              className={hovered === idx ? 'is-active' : ''}
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
            >
              <span className="legend-swatch" style={{ background: arc.color }} />
              <span className="legend-name">{arc.label}</span>
              <span className="legend-val">
                {arc.value} ({total > 0 ? Math.round(arc.fraction * 100) : 0}%)
              </span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

function GroupedBarChart({ title, subtitle, categories, series, formatValue = (v) => String(v), emptyText }) {
  const [hovered, setHovered] = useState(null);

  if (!categories.length) {
    return (
      <article className="panel analytics-card">
        <div className="analytics-card-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="detail">{subtitle}</p>}
          </div>
        </div>
        <p className="detail" style={{ padding: '1.5rem 0' }}>{emptyText || 'No activity recorded. Try a different dataset or disruption.'}</p>
      </article>
    );
  }

  const width = Math.max(540, categories.length * 74 + 90);
  const height = 260;
  const pad = { top: 20, right: 20, bottom: 56, left: 60 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(
    1,
    ...series.flatMap((s) => s.values.map((v) => (v == null ? 0 : Number(v)))),
  );

  const groupW = plotW / categories.length;
  const barGap = 4;
  const barW = Math.max(8, Math.min(24, (groupW - 18 - barGap * (series.length - 1)) / series.length));
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <article className="panel analytics-card">
      <div className="analytics-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="detail">{subtitle}</p>}
        </div>
        <div className="chart-inline-legend">
          {series.map((s) => (
            <span key={s.name} className="inline-legend-item">
              <span className="legend-swatch" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      </div>

      <div className="chart-scroll">
        <svg viewBox={`0 0 ${width} ${height}`} className="bar-svg" role="img" aria-label={title}>
          {ticks.map((t) => {
            const y = pad.top + plotH * (1 - t);
            return (
              <g key={t}>
                <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="rgba(244,241,232,0.08)" />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" className="chart-axis-text tabular">
                  {formatValue(Math.round(maxVal * t))}
                </text>
              </g>
            );
          })}

          {categories.map((cat, ci) => {
            const totalBarsW = series.length * barW + (series.length - 1) * barGap;
            const groupStart = pad.left + ci * groupW + (groupW - totalBarsW) / 2;
            const center = pad.left + ci * groupW + groupW / 2;
            return (
              <g key={cat}>
                {series.map((s, si) => {
                  const val = s.values[ci] == null ? 0 : Number(s.values[ci]);
                  const barH = (val / maxVal) * plotH;
                  const x = groupStart + si * (barW + barGap);
                  const y = pad.top + plotH - barH;
                  const isHover = hovered?.ci === ci && hovered?.si === si;
                  return (
                    <g
                      key={s.name}
                      onMouseEnter={() => setHovered({ ci, si, cat, name: s.name, val })}
                      onMouseLeave={() => setHovered(null)}
                      style={{ cursor: 'pointer' }}
                    >
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={Math.max(val > 0 ? 2 : 0, barH)}
                        rx={3}
                        fill={s.color}
                        opacity={hovered == null || isHover ? 0.92 : 0.45}
                      />
                      {isHover && (
                        <text x={x + barW / 2} y={Math.max(12, y - 6)} textAnchor="middle" className="chart-value-tip tabular">
                          {formatValue(val)}
                        </text>
                      )}
                    </g>
                  );
                })}
                <text x={center} y={height - 26} textAnchor="middle" className="chart-cat-text">
                  {cat.length > 13 ? `${cat.slice(0, 12)}…` : cat}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {hovered && (
        <p className="detail tabular chart-hover-readout">
          <strong>{hovered.cat}</strong> · {hovered.name}: <strong>{formatValue(hovered.val)}</strong>
        </p>
      )}
    </article>
  );
}

function LineChart({ title, subtitle, points, series, formatValue = (v) => String(v), emptyText }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  if (!points.length) {
    return (
      <article className="panel analytics-card">
        <div className="analytics-card-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="detail">{subtitle}</p>}
          </div>
        </div>
        <p className="detail" style={{ padding: '1.5rem 0' }}>{emptyText || 'No connected ports or delayed shipments in this dataset.'}</p>
      </article>
    );
  }

  const width = Math.max(520, points.length * 58 + 90);
  const height = 245;
  const pad = { top: 20, right: 24, bottom: 48, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(
    1,
    ...series.flatMap((s) => s.values.map((v) => (v == null ? 0 : Number(v)))),
  );
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const xFor = (i) => (points.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (points.length - 1)) * plotW);
  const yFor = (v) => pad.top + plotH - (Number(v) / maxVal) * plotH;

  return (
    <article className="panel analytics-card">
      <div className="analytics-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="detail">{subtitle}</p>}
        </div>
        <div className="chart-inline-legend">
          {series.map((s) => (
            <span key={s.name} className="inline-legend-item">
              <span className="legend-swatch" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      </div>

      <div className="chart-scroll">
        <svg viewBox={`0 0 ${width} ${height}`} className="bar-svg" role="img" aria-label={title}>
          {ticks.map((t) => {
            const y = pad.top + plotH * (1 - t);
            return (
              <g key={t}>
                <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="rgba(244,241,232,0.08)" />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" className="chart-axis-text tabular">
                  {formatValue(Math.round(maxVal * t))}
                </text>
              </g>
            );
          })}

          {series.map((s) => {
            const d = points
              .map((_, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(s.values[i] ?? 0).toFixed(1)}`)
              .join(' ');
            return (
              <g key={s.name}>
                <path d={d} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" />
                {points.map((pt, i) => (
                  <circle
                    key={`${s.name}-${pt}`}
                    cx={xFor(i)}
                    cy={yFor(s.values[i] ?? 0)}
                    r={hoveredIdx === i ? 5.5 : 3.8}
                    fill={s.color}
                    stroke="#091321"
                    strokeWidth={1.5}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setHoveredIdx(i)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  />
                ))}
              </g>
            );
          })}

          {points.map((pt, i) => (
            <text key={pt} x={xFor(i)} y={height - 20} textAnchor="middle" className="chart-cat-text">
              {pt}
            </text>
          ))}
        </svg>
      </div>
      {hoveredIdx != null && (
        <p className="detail tabular chart-hover-readout">
          <strong>{points[hoveredIdx]}</strong> ·{' '}
          {series.map((s) => `${s.name}: ${formatValue(s.values[hoveredIdx] ?? 0)}`).join(' · ')}
        </p>
      )}
    </article>
  );
}

export function AnalyticsDashboard({ form, appliedQuery, report }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [portFilter, setPortFilter] = useState('featured');

  const queryPayload = useMemo(() => {
    if (appliedQuery) return appliedQuery;
    return {
      as_of: report?.as_of || form.as_of || '2027-01-05',
      manufacturing: Boolean(form.manufacturing),
      shipment_id: form.shipment_id || null,
    };
  }, [appliedQuery, form.as_of, form.manufacturing, form.shipment_id, report?.as_of]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api('/analytics', { ...queryPayload, include_sensitivity: true }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setData(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [queryPayload]);

  const featuredPorts = useMemo(() => {
    if (!data?.port_activity) return [];
    const sorted = [...data.port_activity].sort((a, b) => {
      const scoreA = a.sim_wait_days * 20 + a.disruption_days * 5 + a.leg_visits + a.total_routes;
      const scoreB = b.sim_wait_days * 20 + b.disruption_days * 5 + b.leg_visits + b.total_routes;
      return scoreB - scoreA;
    });
    const top = sorted.slice(0, 6);
    const karnataka = data.port_activity.filter((p) => p.state === 'Karnataka');
    const seen = new Set(top.map((p) => p.port_id));
    for (const kp of karnataka) {
      if (!seen.has(kp.port_id)) top.push(kp);
    }
    return top;
  }, [data]);

  const filteredTablePorts = useMemo(() => {
    if (!data?.port_activity) return [];
    if (portFilter === 'karnataka') return data.port_activity.filter((p) => p.state === 'Karnataka');
    if (portFilter === 'disrupted') {
      return data.port_activity.filter((p) => p.disruption_count > 0 || p.sim_affected_calls > 0);
    }
    return data.port_activity;
  }, [data, portFilter]);

  if (loading && !data) {
    return (
      <section className="panel">
        <p className="loading" role="status">Computing live network & simulation analytics…</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="panel">
        <p className="notice" role="alert">{error}</p>
      </section>
    );
  }

  if (!data) return null;

  const sim = data.simulation_summary || {};
  const fin = sim.financial_impact || {};
  const statusSegments = (data.shipment_status_distribution || []).map((s) => ({
    label: label(s.status),
    value: s.count,
    color:
      s.status === 'delivered'
        ? CHART_COLORS.cyan
        : s.status === 'in_transit'
        ? CHART_COLORS.blue
        : s.status === 'planned'
        ? CHART_COLORS.amber
        : CHART_COLORS.red,
  }));

  const delayRows = sim.delay_distribution || [];
  const lineLabels = delayRows.length
    ? delayRows.map((d) => d.shipment_id)
    : featuredPorts.map((p) => p.port_id);
  const lineSeries = delayRows.length
    ? [
        { name: 'Total Delay (days)', color: CHART_COLORS.amber, values: delayRows.map((d) => d.delay_days) },
        { name: 'Past Deadline (days)', color: CHART_COLORS.red, values: delayRows.map((d) => d.late_days) },
      ]
    : [
        { name: 'Total Routes', color: CHART_COLORS.cyan, values: featuredPorts.map((p) => p.total_routes) },
        { name: 'Disruption Days (dataset)', color: CHART_COLORS.amber, values: featuredPorts.map((p) => p.disruption_days) },
      ];

  const financialCategories = ['Penalties', 'Baseline Freight', 'Fastest Reroute', 'Cheapest Reroute', 'Best Recovery'];
  const financialValues = [
    fin.estimated_penalties_inr ?? 0,
    fin.baseline_freight_inr ?? 0,
    fin.fastest_reroute_freight_inr ?? 0,
    fin.cheapest_reroute_freight_inr ?? 0,
    fin.best_recovery_total_inr ?? 0,
  ];

  const recoveryFeasible = (sim.recovery_comparison || [])
    .filter((r) => r.status !== 'rejected')
    .slice(0, 6);

  return (
    <div className="analytics-stack">
      <section className="panel analytics-header">
        <div>
          <h1>Statistics &amp; Analytics</h1>
          <p className="detail">
            Live metrics computed by the C backend from {data.port_activity.length} ports,{' '}
            {data.route_summary?.total_routes ?? 0} routes ({data.route_summary?.synthetic_routes ?? 0} synthetic Karnataka routes),
            and the active {sim.manufacturing ? 'manufacturing' : 'sample'} simulation.
          </p>
        </div>
        <div className="analytics-kpis tabular">
          <div className="kpi-chip">
            <span className="kpi-label">Ports (Karnataka)</span>
            <strong className="kpi-value">
              {data.port_activity.length} ({data.port_activity.filter((p) => p.state === 'Karnataka').length})
            </strong>
          </div>
          <div className="kpi-chip">
            <span className="kpi-label">Affected Shipments</span>
            <strong className="kpi-value" style={{ color: sim.affected_shipments > 0 ? 'var(--amber)' : 'var(--cyan)' }}>
              {sim.affected_shipments ?? 0} / {sim.total_shipments ?? 0}
            </strong>
          </div>
          <div className="kpi-chip">
            <span className="kpi-label">Estimated Penalties</span>
            <strong className="kpi-value" style={{ color: (sim.estimated_penalties_inr ?? 0) > 0 ? 'var(--red-text)' : 'var(--cyan)' }}>
              {cost(sim.estimated_penalties_inr ?? 0)}
            </strong>
          </div>
          <div className="kpi-chip">
            <span className="kpi-label">Best Recovery Total</span>
            <strong className="kpi-value" style={{ color: 'var(--cyan)' }}>
              {fin.best_recovery_total_inr != null ? cost(fin.best_recovery_total_inr) : 'No disruption'}
            </strong>
          </div>
        </div>
      </section>

      {data.sensitivity && <Sensitivity key={report.scenario_id} analysis={data.sensitivity} />}

      <div className="analytics-grid">
        <GroupedBarChart
          title="Port-wise Activity &amp; Disruption Statistics"
          subtitle="Top active ports &amp; Karnataka ports (routes, shipment leg visits, and disruption days)"
          categories={featuredPorts.map((p) => p.port_name)}
          series={[
            { name: 'Total Routes', color: CHART_COLORS.cyan, values: featuredPorts.map((p) => p.total_routes) },
            { name: 'Leg Visits', color: CHART_COLORS.blue, values: featuredPorts.map((p) => p.leg_visits) },
            { name: 'Disruption Days', color: CHART_COLORS.amber, values: featuredPorts.map((p) => p.disruption_days + p.sim_wait_days) },
          ]}
        />

        <DonutChart
          title="Shipment Status Distribution"
          subtitle={`Distribution across all ${statusSegments.reduce((s, x) => s + x.value, 0)} network shipments`}
          segments={statusSegments}
        />

        <LineChart
          title={delayRows.length ? 'Simulated Shipment Delay & Deadline Impact' : 'Port Connectivity & Disruption Exposure'}
          subtitle={
            delayRows.length
              ? 'Total arrival delay vs. days past contract deadline across affected shipments'
              : 'No active delay in current scenario — showing route count vs. dataset disruption days'
          }
          points={lineLabels}
          series={lineSeries}
          formatValue={(v) => delayRows.length ? `${v}d` : String(v)}
        />

        <GroupedBarChart
          title="Disruption Categories Breakdown"
          subtitle="Event count and total disruption duration days by event type"
          categories={(data.disruption_type_distribution || []).map((d) => label(d.event_type))}
          series={[
            { name: 'Events', color: CHART_COLORS.violet, values: (data.disruption_type_distribution || []).map((d) => d.count) },
            { name: 'Duration (days)', color: CHART_COLORS.red, values: (data.disruption_type_distribution || []).map((d) => d.total_days) },
          ]}
        />

        <GroupedBarChart
          title="Financial Impact &amp; Rerouting Costs"
          subtitle={financialValues.some(Boolean)
            ? 'Penalties, baseline wait freight, rerouting freight, and best recovery total (INR)'
            : 'No recovery costs recorded. Apply a disruption that affects a shipment to compare costs.'}
          categories={financialCategories}
          series={[
            { name: 'Amount (INR)', color: CHART_COLORS.cyan, values: financialValues },
          ]}
          formatValue={formatCompactInr}
        />

        <GroupedBarChart
          title="Recovery Strategy Comparisons"
          subtitle="Freight/purchase cost vs. late penalty across backend-generated feasible strategies"
          categories={recoveryFeasible.map((r) => `${r.shipment_id}:${r.option_id}`)}
          series={[
            { name: 'Freight / Direct Cost', color: CHART_COLORS.blue, values: recoveryFeasible.map((r) => r.freight_inr ?? 0) },
            { name: 'Penalty Cost', color: CHART_COLORS.red, values: recoveryFeasible.map((r) => r.penalty_inr ?? 0) },
            { name: 'Total Cost', color: CHART_COLORS.cyan, values: recoveryFeasible.map((r) => r.total_cost_inr ?? 0) },
          ]}
          formatValue={formatCompactInr}
          emptyText="Apply a disruption event in Disruptions to compare recovery strategies."
        />
      </div>

      <section className="panel analytics-table-panel">
        <div className="analytics-card-head">
          <div>
            <h2>Port Activity &amp; Disruption Ledger</h2>
            <p className="detail">Exact backend-computed activity for every port in the network.</p>
          </div>
          <div className="filter-pills" role="group" aria-label="Filter port table">
            <button type="button" className={portFilter === 'featured' ? 'primary' : ''} onClick={() => setPortFilter('featured')}>
              All Ports ({data.port_activity.length})
            </button>
            <button type="button" className={portFilter === 'karnataka' ? 'primary' : ''} onClick={() => setPortFilter('karnataka')}>
              Karnataka Ports (3)
            </button>
            <button type="button" className={portFilter === 'disrupted' ? 'primary' : ''} onClick={() => setPortFilter('disrupted')}>
              Disrupted
            </button>
          </div>
        </div>
        <div className="scroll-table">
          <table className="tabular">
            <thead>
              <tr>
                <th>Port</th>
                <th>Location</th>
                <th>Out / In Routes</th>
                <th>Origin / Dest Shipments</th>
                <th>Leg Visits</th>
                <th>Disruptions (Days)</th>
                <th>Sim Wait Days</th>
              </tr>
            </thead>
            <tbody>
              {filteredTablePorts.map((p) => (
                <tr key={p.port_id}>
                  <td>
                    <strong>{p.port_name}</strong> <span className="detail">({p.port_id})</span>
                  </td>
                  <td>{p.state ? `${p.state}, ${p.country}` : p.country}</td>
                  <td>{p.outgoing_routes} / {p.incoming_routes}</td>
                  <td>{p.shipments_origin} / {p.shipments_destination}</td>
                  <td>{p.leg_visits}</td>
                  <td>{p.disruption_count} ({p.disruption_days}d)</td>
                  <td style={p.sim_wait_days > 0 ? { color: 'var(--amber)', fontWeight: 650 } : undefined}>
                    {p.sim_wait_days}d
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
