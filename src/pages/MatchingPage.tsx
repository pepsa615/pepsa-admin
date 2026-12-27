import { Fragment, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import {
  DetailPanel,
  ReasonModal,
  formatMaybeDate,
  scalar,
  type JsonRecord,
} from '../components/OpsUi.js';
import { Page } from '../components/Page.js';
import { EmptyState, LoadingState, StatusBadge } from '../components/States.js';
import { Metric, SectionCard } from '../components/ui.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';
import {
  GPS_FRESHNESS_SECONDS,
  ageSeconds,
  bool,
  formatAge,
  formatAgeFrom,
  healthFields,
  holdReason,
  isRec,
  isZeroState,
  nested,
  num,
  offerView,
  poolGroups,
  rawPreview,
  riderView,
  rowsOf,
  runRepeatCount,
  str,
  totalOf,
  unallocatedItems,
  type PoolGroup,
  type Rec,
} from './matching.js';

const PLATFORM = 'pepsa-order';
const POLL_MS = 8_000;
const PAGE_SIZE = 25;
const MOBILITY_TYPES = [
  'MOTORCYCLE',
  'MOTORCYCLE_CART',
  'TRICYCLE',
  'CAR',
  'VAN',
  'TRUCK',
  'LONG_TRUCK',
] as const;
const HOLD_CODES = [
  'FLEET_STALE',
  'FLEET_UNAVAILABLE',
  'NO_FLEET_SNAPSHOT',
  'UNSUITABLE_VEHICLE',
  'OUTSIDE_PROXIMITY',
  'CAPACITY_EXCEEDED',
  'SCHEDULE_INFEASIBLE',
  'SCOPE_NOT_SUPPORTED',
  'STATE_MISMATCH',
  'MAPS_UNCERTAIN',
  'INVALID_INPUT',
] as const;

type RunAction =
  | { kind: 'automatic' | 'optimize'; shipmentIds?: string[]; label: string }
  | { kind: 'manual'; shipmentIds?: string[]; label: string };

function SectionError(props: { label: string; error?: Error; retry: () => void }) {
  if (!props.error) return null;
  return (
    <div className="banner danger" role="alert">
      {props.label} could not be loaded: {props.error.message}{' '}
      <button className="text-link" type="button" onClick={props.retry}>
        Retry
      </button>
    </div>
  );
}

function RawFallback(props: { value: unknown; label: string }) {
  const raw = rawPreview(props.value);
  if (!raw) return null;
  return (
    <details>
      <summary className="muted">{props.label} (raw response)</summary>
      <pre className="code-block">{raw}</pre>
    </details>
  );
}

function GpsCell(props: { ageSeconds?: number; fresh?: boolean }) {
  if (props.ageSeconds === undefined) return <span className="muted">No GPS reported</span>;
  const fresh = props.fresh ?? props.ageSeconds <= GPS_FRESHNESS_SECONDS;
  return (
    <>
      {formatAge(props.ageSeconds)} old{' '}
      <span className="status-badge">
        {fresh ? `fresh (≤${GPS_FRESHNESS_SECONDS}s)` : `stale (>${GPS_FRESHNESS_SECONDS}s)`}
      </span>
    </>
  );
}

function expiryNote(expiresAt: string | undefined, now: number): string {
  if (!expiresAt) return '—';
  const remaining = Math.round((Date.parse(expiresAt) - now) / 1000);
  if (!Number.isFinite(remaining)) return formatMaybeDate(expiresAt);
  return remaining > 0
    ? `expires in ${formatAge(remaining)}`
    : `expired ${formatAge(-remaining)} ago`;
}

export function OrderMatchingPage() {
  const auth = useAuth();
  const canRun = auth.can('order.processing.run');
  const canManual = auth.can('order.processing.manual');
  const canDispatch = auth.can('order.dispatch.read');

  const [stateFilter, setStateFilter] = useState('');
  const [partnerFilter, setPartnerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [holdFilter, setHoldFilter] = useState('');
  const [mobilityFilter, setMobilityFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [action, setAction] = useState<RunAction>();
  const [manualRiderId, setManualRiderId] = useState('');
  const [manualShipmentIds, setManualShipmentIds] = useState('');
  const [inspectId, setInspectId] = useState('');
  const [detail, setDetail] = useState<Rec>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<number>();

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const filtersActive = Boolean(
    stateFilter || partnerFilter || statusFilter || holdFilter || mobilityFilter || search,
  );
  const poolQuery = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (stateFilter) params.set('state', stateFilter);
    if (partnerFilter) params.set('partnerId', partnerFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (holdFilter) params.set('holdCode', holdFilter);
    if (mobilityFilter) params.set('mobility', mobilityFilter);
    if (search) params.set('search', search);
    return `?${params}`;
  }, [page, stateFilter, partnerFilter, statusFilter, holdFilter, mobilityFilter, search]);

  const health = useAsync(() => api.operation<unknown>(PLATFORM, 'processing-health'), [], {
    pollMs: POLL_MS,
  });
  const eligibility = useAsync(
    () => api.operation<unknown>(PLATFORM, 'processing-fleet-eligibility'),
    [],
    { pollMs: POLL_MS },
  );
  const pool = useAsync(
    () => api.operation<unknown>(PLATFORM, 'processing-pool', poolQuery),
    [poolQuery],
    { pollMs: POLL_MS },
  );
  const runs = useAsync(
    () => api.operation<unknown>(PLATFORM, 'processing-runs', '?page=1&pageSize=25'),
    [],
    { pollMs: POLL_MS },
  );
  const batches = useAsync(
    () => api.operation<unknown>(PLATFORM, 'processing-batches', '?page=1&pageSize=25'),
    [],
    { pollMs: POLL_MS },
  );
  const dispatch = useAsync(
    () =>
      canDispatch
        ? api.operation<unknown>(PLATFORM, 'dispatch-tasks', '?page=1&pageSize=50')
        : Promise.resolve(undefined),
    [canDispatch],
    { pollMs: POLL_MS },
  );

  useEffect(() => {
    if (pool.data !== undefined || health.data !== undefined) setUpdatedAt(Date.now());
  }, [pool.data, health.data, runs.data, batches.data]);

  const healthRec = isRec(health.data) ? health.data : undefined;
  const healthInfo = healthFields(healthRec);
  const poolRows = rowsOf(pool.data);
  const poolTotal = totalOf(pool.data, poolRows.length);
  const groups = useMemo(
    () => poolGroups(pool.data, poolRows, now),
    // `now` only ages the labels; regrouping each second is cheap at page size.
    [pool.data, poolRows, now],
  );
  const runRows = rowsOf(runs.data, 'runs');
  const runsTotal = totalOf(runs.data, runRows.length);
  const batchRows = rowsOf(batches.data, 'batches');
  const batchesTotal = totalOf(batches.data, batchRows.length);
  const taskRows = rowsOf(dispatch.data, 'tasks');
  const fleetRows = rowsOf(eligibility.data, 'riders', 'fleet', 'eligibility');
  const fleetSummary = isRec(eligibility.data)
    ? (nested(eligibility.data, 'summary', 'counts', 'totals') ?? eligibility.data)
    : undefined;
  const unallocated = useMemo(
    () => unallocatedItems([...runRows, ...batchRows]),
    [runRows, batchRows],
  );
  const zeroState =
    !pool.loading &&
    !runs.loading &&
    !pool.error &&
    !runs.error &&
    isZeroState({ poolTotal, runsTotal, filtersActive, health: healthInfo });
  const eligibleCount =
    num(fleetSummary, 'eligible', 'eligibleCount', 'eligibleRiders') ??
    fleetRows.filter((row) => riderView(row, now).eligible === true).length;
  const onlineCount =
    num(fleetSummary, 'online', 'onlineCount', 'ridersOnline') ??
    fleetRows.filter((row) => riderView(row, now).online === true).length;
  const staleGpsCount = fleetRows.filter((row) => riderView(row, now).gpsFresh === false).length;

  const reloadAll = () => {
    void health.reload({ soft: true });
    void eligibility.reload({ soft: true });
    void pool.reload({ soft: true });
    void runs.reload({ soft: true });
    void batches.reload({ soft: true });
    void dispatch.reload({ soft: true });
  };

  const startManual = (shipmentIds: string[]) => {
    setManualShipmentIds(shipmentIds.join(', '));
    setAction({ kind: 'manual', shipmentIds, label: 'Manual assignment' });
  };

  const inspect = (kind: 'run' | 'batch', id: string) => {
    if (!id.trim()) return;
    setError('');
    void api
      .operation<JsonRecord>(
        PLATFORM,
        kind === 'run' ? 'processing-run-get' : 'processing-batch-get',
        `?${new URLSearchParams(kind === 'run' ? { runId: id.trim() } : { batchId: id.trim() })}`,
      )
      .then((loaded) => setDetail(loaded as Rec))
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Load failed'));
  };

  const resetPage = () => setPage(1);

  return (
    <Page
      eyebrow="Pepsa Order"
      title="Matching"
      description="Live order-inflow matching: pool grouped by state, partner and mobility, grouping runs, rider batches and dispatch offers. Refreshes automatically."
      action={
        <div className="inline-actions">
          <span className="muted" aria-live="polite">
            {updatedAt
              ? `Updated ${formatAge(Math.max(0, Math.round((now - updatedAt) / 1000)))} ago`
              : 'Loading…'}
          </span>
          <button className="button secondary" type="button" onClick={reloadAll}>
            Refresh now
          </button>
          {canRun ? (
            <>
              <button
                className="button secondary"
                type="button"
                onClick={() =>
                  setAction({ kind: 'automatic', label: 'Automatic run (whole pool)' })
                }
              >
                Run automatic
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => setAction({ kind: 'optimize', label: 'Optimize run (whole pool)' })}
              >
                Run optimize
              </button>
            </>
          ) : null}
          {canManual ? (
            <button className="button primary" type="button" onClick={() => startManual([])}>
              Manual assign
            </button>
          ) : null}
        </div>
      }
    >
      {message ? (
        <div className="banner success" role="status">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="banner danger" role="alert">
          {error}
        </div>
      ) : null}

      <SectionCard
        eyebrow="Wiring & worker"
        title="Order-inflow health"
        description="If matching looks empty, this strip shows whether orders can reach the engine at all."
      >
        <SectionError
          label="Processing health"
          error={health.error}
          retry={() => void health.reload({ soft: true })}
        />
        {health.loading && !health.data ? (
          <LoadingState label="Loading health" />
        ) : (
          <div className="metric-grid">
            <Metric
              label="Order API target"
              value={healthInfo.target ?? 'Not exposed'}
              note={
                healthInfo.environment
                  ? `Environment: ${healthInfo.environment}`
                  : healthInfo.status
                    ? `Service status: ${healthInfo.status}`
                    : 'Target not reported by processing health'
              }
            />
            <Metric
              label="Grouping worker"
              value={
                healthInfo.workerStatus ?? (healthInfo.workerHeartbeatAt ? 'Reporting' : 'Unknown')
              }
              note={
                healthInfo.workerHeartbeatAt
                  ? `Heartbeat ${formatAgeFrom(healthInfo.workerHeartbeatAt, now)}`
                  : 'No heartbeat reported'
              }
            />
            <Metric
              label="Last fleet sync"
              value={
                healthInfo.lastFleetSyncAt
                  ? formatAgeFrom(healthInfo.lastFleetSyncAt, now)
                  : 'Never reported'
              }
              note={healthInfo.lastFleetSyncAt ? formatMaybeDate(healthInfo.lastFleetSyncAt) : '—'}
            />
            <Metric
              label="Last grouping run"
              value={
                healthInfo.lastGroupingRunAt
                  ? formatAgeFrom(healthInfo.lastGroupingRunAt, now)
                  : 'No run yet'
              }
              note={
                healthInfo.lastGroupingRunAt
                  ? formatMaybeDate(healthInfo.lastGroupingRunAt)
                  : `${runsTotal} run${runsTotal === 1 ? '' : 's'} on record`
              }
            />
            <Metric
              label="Last assignment"
              value={
                healthInfo.lastAssignmentAt
                  ? formatAgeFrom(healthInfo.lastAssignmentAt, now)
                  : 'No assignment yet'
              }
              note={
                healthInfo.lastAssignmentAt
                  ? formatMaybeDate(healthInfo.lastAssignmentAt)
                  : `${batchesTotal} batch${batchesTotal === 1 ? '' : 'es'} on record`
              }
            />
            <Metric
              label="Pool / runs"
              value={`${poolTotal} / ${runsTotal}`}
              note="Shipments waiting / grouping runs recorded"
            />
          </div>
        )}
        {zeroState ? (
          <div className="notice" role="status">
            <strong>No orders have entered order inflow yet in this environment.</strong> The
            matching pool is empty and no grouping run has been recorded, so there is nothing to
            match — this is an honest empty state, not a matching failure. Orders will appear here
            once a partner (for example BAS Open Dispatch) sends them into order inflow.
          </div>
        ) : null}
        {health.data !== undefined && !healthRec ? (
          <RawFallback value={health.data} label="Unrecognised health payload" />
        ) : null}
      </SectionCard>

      <SectionCard
        eyebrow="Fleet"
        title="Eligible fleet now"
        description={`A rider can only be matched while online with GPS fresher than ${GPS_FRESHNESS_SECONDS}s — stale GPS is the most common hold.`}
      >
        <SectionError
          label="Fleet eligibility"
          error={eligibility.error}
          retry={() => void eligibility.reload({ soft: true })}
        />
        {eligibility.loading && !eligibility.data ? (
          <LoadingState label="Loading fleet eligibility" />
        ) : !fleetRows.length ? (
          <>
            <EmptyState
              title="No fleet eligibility reported"
              description="No riders are in the current fleet snapshot, so nothing can be matched until the fleet syncs."
            />
            <RawFallback value={eligibility.data} label="Fleet eligibility payload" />
          </>
        ) : (
          <>
            <div className="metric-grid">
              <Metric label="Eligible now" value={eligibleCount} note="Can accept a match" />
              <Metric label="Online" value={onlineCount} note={`${fleetRows.length} in snapshot`} />
              <Metric
                label="Stale GPS"
                value={staleGpsCount}
                note={`Location older than ${GPS_FRESHNESS_SECONDS}s`}
              />
            </div>
            <div className="table-panel">
              <table aria-label="Eligible fleet">
                <thead>
                  <tr>
                    <th>Rider</th>
                    <th>Online</th>
                    <th>GPS age</th>
                    <th>State</th>
                    <th>Mobility</th>
                    <th>Vendor</th>
                    <th>Eligible</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {fleetRows.map((row, index) => {
                    const rider = riderView(row, now);
                    return (
                      <tr key={rider.riderId ?? index}>
                        <td>
                          {rider.name}
                          {rider.phone ? (
                            <>
                              <br />
                              <small className="muted">{rider.phone}</small>
                            </>
                          ) : null}
                        </td>
                        <td>
                          <StatusBadge
                            value={
                              rider.online === undefined
                                ? 'UNKNOWN'
                                : rider.online
                                  ? 'ONLINE'
                                  : 'OFFLINE'
                            }
                          />
                        </td>
                        <td>
                          <GpsCell ageSeconds={rider.gpsAgeSeconds} fresh={rider.gpsFresh} />
                        </td>
                        <td>{rider.state ?? '—'}</td>
                        <td>{rider.mobility ?? '—'}</td>
                        <td>{rider.vendor ?? '—'}</td>
                        <td>
                          <StatusBadge
                            value={
                              rider.eligible === undefined
                                ? 'UNKNOWN'
                                : rider.eligible
                                  ? 'ELIGIBLE'
                                  : 'NOT ELIGIBLE'
                            }
                          />
                        </td>
                        <td>{rider.reason ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SectionCard>

      <SectionCard
        eyebrow="Pool"
        title="Unmatched pool by state → partner → mobility"
        description="Shipments waiting to be matched, oldest first. Expand a group to see its shipments."
      >
        <div className="filter-bar">
          <label>
            State
            <input
              aria-label="Filter by state"
              value={stateFilter}
              onChange={(event) => {
                setStateFilter(event.target.value);
                resetPage();
              }}
              placeholder="e.g. Lagos"
            />
          </label>
          <label>
            Partner ID
            <input
              aria-label="Filter by partner ID"
              value={partnerFilter}
              onChange={(event) => {
                setPartnerFilter(event.target.value);
                resetPage();
              }}
              placeholder="Partner UUID"
            />
          </label>
          <label>
            Status
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                resetPage();
              }}
            >
              <option value="">All statuses</option>
              <option value="PENDING">Pending</option>
              <option value="HELD">Held</option>
            </select>
          </label>
          <label>
            Hold reason
            <select
              aria-label="Filter by hold reason"
              value={holdFilter}
              onChange={(event) => {
                setHoldFilter(event.target.value);
                resetPage();
              }}
            >
              <option value="">All hold reasons</option>
              {HOLD_CODES.map((code) => (
                <option key={code} value={code}>
                  {holdReason(code).label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Mobility
            <select
              aria-label="Filter by mobility"
              value={mobilityFilter}
              onChange={(event) => {
                setMobilityFilter(event.target.value);
                resetPage();
              }}
            >
              <option value="">All mobility</option>
              {MOBILITY_TYPES.map((mobility) => (
                <option key={mobility} value={mobility}>
                  {mobility.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="search-control">
            Search
            <input
              aria-label="Search pool"
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value);
                resetPage();
              }}
              placeholder="Reference or shipment ID"
            />
          </label>
          {filtersActive ? (
            <button
              className="button secondary"
              type="button"
              onClick={() => {
                setStateFilter('');
                setPartnerFilter('');
                setStatusFilter('');
                setHoldFilter('');
                setMobilityFilter('');
                setSearchInput('');
                setSearch('');
                resetPage();
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>

        <SectionError label="Matching pool" error={pool.error} retry={() => void pool.reload()} />
        {pool.loading && !pool.data ? (
          <LoadingState label="Loading pool" />
        ) : !groups.length ? (
          <>
            <EmptyState
              title={filtersActive ? 'No shipments match these filters' : 'Pool is empty'}
              description={
                filtersActive
                  ? 'Try clearing a filter — the pool itself may not be empty.'
                  : 'No shipments are waiting to be matched in this environment.'
              }
            />
            {poolRows.length === 0 ? <RawFallback value={pool.data} label="Pool payload" /> : null}
          </>
        ) : (
          <>
            <p className="muted">
              Showing {poolRows.length} of {poolTotal} pool shipment{poolTotal === 1 ? '' : 's'}
              {groups.some((group) => group.aggregated)
                ? ' — group counts cover the whole filtered pool.'
                : ' on this page.'}
            </p>
            <div className="metric-grid">
              {groups.map((group) => (
                <PoolGroupCard
                  key={group.key}
                  group={group}
                  now={now}
                  expanded={Boolean(expandedGroups[group.key])}
                  expandedRows={expandedRows}
                  canRun={canRun}
                  canManual={canManual}
                  onToggle={() =>
                    setExpandedGroups((current) => ({
                      ...current,
                      [group.key]: !current[group.key],
                    }))
                  }
                  onToggleRow={(id) =>
                    setExpandedRows((current) => ({ ...current, [id]: !current[id] }))
                  }
                  onRunGroup={(shipmentIds) =>
                    setAction({
                      kind: 'automatic',
                      shipmentIds,
                      label: `Automatic run for ${group.state} · ${group.partner} · ${group.mobility}`,
                    })
                  }
                  onManual={startManual}
                />
              ))}
            </div>
            <nav className="pagination" aria-label="Pool pages">
              <button
                className="button secondary"
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </button>
              <span>
                Page {page} · {poolTotal} shipment{poolTotal === 1 ? '' : 's'}
              </span>
              <button
                className="button secondary"
                type="button"
                disabled={page * PAGE_SIZE >= poolTotal}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </nav>
          </>
        )}
      </SectionCard>

      <SectionCard
        eyebrow="Runs & batches"
        title="Grouping runs and rider batches"
        description="Repeated no-op runs are collapsed and shown as ×N. Batches are grouped by rider with their stops, dispatch and offer state."
      >
        <SectionError
          label="Grouping runs"
          error={runs.error}
          retry={() => void runs.reload({ soft: true })}
        />
        <SectionError
          label="Rider batches"
          error={batches.error}
          retry={() => void batches.reload({ soft: true })}
        />
        {runs.loading && !runs.data ? (
          <LoadingState label="Loading runs" />
        ) : !runRows.length ? (
          <>
            <EmptyState
              title="No grouping runs yet"
              description="Runs will appear here once the grouping worker or an operator runs matching over a non-empty pool."
            />
            <RawFallback value={runs.data} label="Runs payload" />
          </>
        ) : (
          <div className="table-panel">
            <table aria-label="Grouping runs">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Mode</th>
                  <th>Status</th>
                  <th>Started</th>
                  <th>Allocated</th>
                  <th>Unallocated</th>
                  <th>Batches</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {runRows.map((run, index) => {
                  const runId = str(run, 'runId', 'id');
                  const repeats = runRepeatCount(run);
                  return (
                    <tr key={runId ?? index}>
                      <td>
                        <code>{runId ?? '—'}</code>
                        {repeats ? (
                          <>
                            {' '}
                            <span className="status-badge" title="Collapsed repeated no-op runs">
                              ×{repeats}
                            </span>
                          </>
                        ) : null}
                      </td>
                      <td>{str(run, 'mode', 'type', 'trigger', 'source') ?? '—'}</td>
                      <td>
                        <StatusBadge value={str(run, 'status', 'state') ?? 'UNKNOWN'} />
                      </td>
                      <td>
                        {formatMaybeDate(str(run, 'startedAt', 'createdAt', 'runAt'))}
                        {str(run, 'finishedAt', 'completedAt') ? (
                          <>
                            <br />
                            <small className="muted">
                              finished {formatAgeFrom(str(run, 'finishedAt', 'completedAt'), now)}
                            </small>
                          </>
                        ) : null}
                      </td>
                      <td>
                        {scalar(num(run, 'allocatedCount', 'allocated', 'matchedCount') ?? '—')}
                      </td>
                      <td>
                        {scalar(
                          num(run, 'unallocatedCount', 'unallocated', 'heldCount') ??
                            rowsOf(run, 'unallocated').length,
                        )}
                      </td>
                      <td>
                        {scalar(num(run, 'batchCount', 'batches') ?? rowsOf(run, 'batches').length)}
                      </td>
                      <td>
                        {runId ? (
                          <button
                            className="text-link"
                            type="button"
                            onClick={() => inspect('run', runId)}
                          >
                            Inspect
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {batches.loading && !batches.data ? (
          <LoadingState label="Loading batches" />
        ) : !batchRows.length ? (
          <>
            <EmptyState
              title="No rider batches yet"
              description="Batches appear when a grouping run allocates shipments to a rider."
            />
            <RawFallback value={batches.data} label="Batches payload" />
          </>
        ) : (
          <div className="metric-grid">
            {batchRows.map((batch, index) => (
              <BatchCard
                key={str(batch, 'batchId', 'id') ?? index}
                batch={batch}
                now={now}
                onInspect={(id) => inspect('batch', id)}
              />
            ))}
          </div>
        )}

        <div className="filter-bar">
          <label>
            Inspect run or batch ID
            <input
              aria-label="Inspect run or batch ID"
              value={inspectId}
              onChange={(event) => setInspectId(event.target.value)}
              placeholder="Paste a run or batch UUID"
            />
          </label>
          <button
            className="button secondary"
            type="button"
            disabled={!inspectId.trim()}
            onClick={() => inspect('run', inspectId)}
          >
            Load run
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={!inspectId.trim()}
            onClick={() => inspect('batch', inspectId)}
          >
            Load batch
          </button>
        </div>
        {detail ? (
          <>
            <DetailPanel
              title="Run / batch detail"
              entries={Object.entries(detail)
                .filter(([, value]) => value === null || typeof value !== 'object')
                .slice(0, 16)
                .map(([label, value]) => ({ label, value: scalar(value) }))}
            />
            <RawFallback value={detail} label="Full detail" />
          </>
        ) : null}
      </SectionCard>

      <SectionCard
        eyebrow="Unallocated"
        title="Unallocated shipments and next actions"
        description="Why the latest runs could not allocate these shipments, and what to do next."
      >
        {!unallocated.length ? (
          <EmptyState
            title="Nothing unallocated"
            description="No unallocated shipments were reported by the latest runs or batches."
          />
        ) : (
          <div className="table-panel">
            <table aria-label="Unallocated shipments">
              <thead>
                <tr>
                  <th>Shipment</th>
                  <th>Reason</th>
                  <th>Next action</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {unallocated.map((item, index) => (
                  <tr key={`${item.shipmentId ?? index}-${item.code ?? ''}`}>
                    <td>
                      <code>{item.shipmentId ?? '—'}</code>
                      {item.reference ? (
                        <>
                          <br />
                          <small className="muted">{item.reference}</small>
                        </>
                      ) : null}
                    </td>
                    <td>
                      {item.label}
                      {item.code ? (
                        <>
                          {' '}
                          <span className="status-badge">{item.code}</span>
                        </>
                      ) : null}
                    </td>
                    <td>{item.nextAction ?? 'Re-run matching once the cause clears.'}</td>
                    <td>
                      <div className="inline-actions">
                        {canRun && item.shipmentId ? (
                          <button
                            className="text-link"
                            type="button"
                            onClick={() =>
                              setAction({
                                kind: 'automatic',
                                shipmentIds: [item.shipmentId!],
                                label: `Re-run matching for ${item.reference ?? item.shipmentId}`,
                              })
                            }
                          >
                            Re-run
                          </button>
                        ) : null}
                        {canManual && item.shipmentId ? (
                          <button
                            className="text-link"
                            type="button"
                            onClick={() => startManual([item.shipmentId!])}
                          >
                            Manual assign
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard
        eyebrow="Dispatch"
        title="Dispatch by batch / rider"
        description="Offer wave and expiry for work already matched to a rider."
      >
        {!canDispatch ? (
          <p className="muted">
            Dispatch tasks need the dispatch read permission; batch dispatch state above is still
            visible.
          </p>
        ) : null}
        <SectionError
          label="Dispatch tasks"
          error={dispatch.error}
          retry={() => void dispatch.reload({ soft: true })}
        />
        {canDispatch && dispatch.loading && !dispatch.data ? (
          <LoadingState label="Loading dispatch tasks" />
        ) : canDispatch && !taskRows.length && !batchRows.length ? (
          <>
            <EmptyState
              title="No dispatch work yet"
              description="Dispatch tasks and offers appear once batches are allocated to riders."
            />
            <RawFallback value={dispatch.data} label="Dispatch payload" />
          </>
        ) : (
          <DispatchGroups batches={batchRows} tasks={taskRows} now={now} />
        )}
      </SectionCard>

      {action ? (
        <ReasonModal
          title={action.label}
          description={
            action.kind === 'manual'
              ? 'Assign the listed shipments to one rider. Hard safety constraints still apply and the override is audited.'
              : action.shipmentIds?.length
                ? `Run matching for ${action.shipmentIds.length} shipment${action.shipmentIds.length === 1 ? '' : 's'} only.`
                : 'Run matching over the whole pool.'
          }
          confirmLabel={action.kind === 'manual' ? 'Assign' : 'Start run'}
          error={error}
          onClose={() => setAction(undefined)}
          onSubmit={async (reason) => {
            try {
              setError('');
              const operation =
                action.kind === 'automatic'
                  ? 'processing-run-automatic'
                  : action.kind === 'optimize'
                    ? 'processing-run-optimize'
                    : 'processing-run-manual';
              const payload =
                action.kind === 'manual'
                  ? {
                      assignments: [
                        {
                          riderId: manualRiderId.trim(),
                          shipmentIds: manualShipmentIds
                            .split(/[\s,]+/)
                            .map((entry) => entry.trim())
                            .filter(Boolean),
                        },
                      ],
                    }
                  : action.shipmentIds?.length
                    ? { shipmentIds: action.shipmentIds.slice(0, 500) }
                    : {};
              await api.mutate(PLATFORM, operation, reason, payload);
              setAction(undefined);
              setMessage(`${action.label} submitted. The board refreshes automatically.`);
              reloadAll();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Run failed');
            }
          }}
        >
          {action.kind === 'manual' ? (
            <>
              <label>
                Rider ID
                <input
                  aria-label="Manual rider ID"
                  value={manualRiderId}
                  onChange={(event) => setManualRiderId(event.target.value)}
                />
              </label>
              <label>
                Shipment IDs
                <textarea
                  aria-label="Manual shipment IDs"
                  rows={3}
                  value={manualShipmentIds}
                  onChange={(event) => setManualShipmentIds(event.target.value)}
                  placeholder="Comma or whitespace separated UUIDs"
                />
              </label>
            </>
          ) : null}
        </ReasonModal>
      ) : null}
    </Page>
  );
}

function PoolGroupCard(props: {
  group: PoolGroup;
  now: number;
  expanded: boolean;
  expandedRows: Record<string, boolean>;
  canRun: boolean;
  canManual: boolean;
  onToggle: () => void;
  onToggleRow: (id: string) => void;
  onRunGroup: (shipmentIds: string[]) => void;
  onManual: (shipmentIds: string[]) => void;
}) {
  const { group } = props;
  const loadedIds = group.shipmentIds.slice(0, 500);
  return (
    <article className="metric">
      <span>
        {group.state} · {group.partner} · {group.mobility.replaceAll('_', ' ')}
      </span>
      <strong>{group.count}</strong>
      <small>
        shipment{group.count === 1 ? '' : 's'}
        {group.oldestAgeSeconds !== undefined
          ? ` · oldest waiting ${formatAge(group.oldestAgeSeconds)}`
          : ''}
        {group.aggregated && group.rows.length < group.count
          ? ` · ${group.rows.length} loaded on this page`
          : ''}
      </small>
      {group.holdReasons.length ? (
        <div className="inline-actions" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          {group.holdReasons.map((reason, index) => (
            <span key={`${reason.code ?? reason.label}-${index}`} className="status-badge">
              {reason.label}
              {reason.count ? ` (${reason.count})` : ''}
            </span>
          ))}
        </div>
      ) : (
        <small className="muted">No hold reported — waiting for the next run.</small>
      )}
      <div className="inline-actions">
        <button className="text-link" type="button" onClick={props.onToggle}>
          {props.expanded ? 'Hide shipments' : 'Show shipments'}
        </button>
        {props.canRun ? (
          <button
            className="text-link"
            type="button"
            disabled={!loadedIds.length}
            title={
              loadedIds.length
                ? undefined
                : 'No shipment IDs loaded for this group on this page — use the whole-pool run'
            }
            onClick={() => props.onRunGroup(loadedIds)}
          >
            Run for this group
            {group.count > loadedIds.length ? ` (${loadedIds.length} loaded)` : ''}
          </button>
        ) : null}
        {props.canManual && loadedIds.length ? (
          <button className="text-link" type="button" onClick={() => props.onManual(loadedIds)}>
            Manual assign
          </button>
        ) : null}
      </div>
      {props.expanded ? (
        group.rows.length ? (
          <div className="table-panel">
            <table aria-label={`Shipments in ${group.state} ${group.partner} ${group.mobility}`}>
              <thead>
                <tr>
                  <th>Shipment</th>
                  <th>Status</th>
                  <th>Waiting</th>
                  <th>Hold</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row, index) => {
                  const shipmentId = str(row, 'shipmentId', 'id') ?? String(index);
                  const reason = holdReason(
                    str(row, 'holdCode'),
                    str(row, 'holdReason', 'reason'),
                    str(row, 'nextAction'),
                  );
                  const waiting = ageSeconds(
                    str(row, 'eligibleAt', 'createdAt', 'enteredAt', 'queuedAt'),
                    props.now,
                  );
                  const rowExpanded = Boolean(props.expandedRows[shipmentId]);
                  return (
                    <Fragment key={shipmentId}>
                      <tr>
                        <td>
                          <code>{shipmentId}</code>
                          {str(row, 'externalReference', 'reference') ? (
                            <>
                              <br />
                              <small className="muted">
                                {str(row, 'externalReference', 'reference')}
                              </small>
                            </>
                          ) : null}
                        </td>
                        <td>
                          <StatusBadge value={str(row, 'status', 'state') ?? 'UNKNOWN'} />
                          {str(row, 'timing') ? (
                            <>
                              <br />
                              <small className="muted">{str(row, 'timing')}</small>
                            </>
                          ) : null}
                        </td>
                        <td>{waiting === undefined ? '—' : formatAge(waiting)}</td>
                        <td>
                          {str(row, 'holdCode') ? (
                            <>
                              {reason.label}
                              {reason.nextAction ? (
                                <>
                                  <br />
                                  <small className="muted">{reason.nextAction}</small>
                                </>
                              ) : null}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <button
                            className="text-link"
                            type="button"
                            onClick={() => props.onToggleRow(shipmentId)}
                          >
                            {rowExpanded ? 'Less' : 'Details'}
                          </button>
                        </td>
                      </tr>
                      {rowExpanded ? (
                        <tr key={`${shipmentId}-detail`}>
                          <td colSpan={5}>
                            <DetailPanel
                              entries={Object.entries(row)
                                .filter(([, value]) => value === null || typeof value !== 'object')
                                .map(([label, value]) => ({ label, value: scalar(value) }))}
                            />
                            <RawFallback value={row} label="Full shipment row" />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">
            Group count comes from pool aggregates; no shipment rows for this group are loaded on
            this page. Filter or page to load them.
          </p>
        )
      ) : null}
    </article>
  );
}

function BatchCard(props: { batch: Rec; now: number; onInspect: (id: string) => void }) {
  const { batch } = props;
  const batchId = str(batch, 'batchId', 'id');
  const rider = riderView(batch, props.now);
  const shipments = rowsOf(batch, 'shipments', 'assignments', 'items');
  const shipmentIds = Array.isArray(batch.shipmentIds)
    ? (batch.shipmentIds as unknown[]).filter((id): id is string => typeof id === 'string')
    : shipments
        .map((shipment) => str(shipment, 'shipmentId', 'id'))
        .filter((id): id is string => Boolean(id));
  const stops = rowsOf(batch, 'stops', 'routeStops', 'waypoints');
  const dispatch = nested(batch, 'dispatch', 'dispatchTask', 'task');
  const offer = offerView(dispatch ?? batch);
  const assignment = nested(batch, 'assignment');
  const distanceKm =
    num(batch, 'distanceKm', 'totalDistanceKm') ??
    (() => {
      const meters = num(batch, 'distanceMeters', 'totalDistanceMeters', 'distance');
      return meters === undefined ? undefined : meters / 1000;
    })();
  return (
    <article className="metric">
      <span>
        {rider.name}
        {rider.mobility ? ` · ${rider.mobility.replaceAll('_', ' ')}` : ''}
        {rider.vendor ? ` · ${rider.vendor}` : ''}
      </span>
      <strong>{shipmentIds.length || num(batch, 'shipmentCount', 'count') || 0}</strong>
      <small>
        shipment{shipmentIds.length === 1 ? '' : 's'}
        {stops.length ? ` · ${stops.length} stop${stops.length === 1 ? '' : 's'}` : ''}
        {distanceKm !== undefined ? ` · ${distanceKm.toFixed(1)} km` : ''}
      </small>
      <small>
        <StatusBadge value={str(batch, 'status', 'state') ?? 'UNKNOWN'} />{' '}
        {rider.phone ? `${rider.phone} · ` : ''}
        GPS: <GpsCell ageSeconds={rider.gpsAgeSeconds} fresh={rider.gpsFresh} />
      </small>
      <small>
        Dispatch:{' '}
        {str(dispatch, 'status', 'state') ?? str(batch, 'dispatchStatus') ?? 'not reported'}
        {offer.wave ? ` · offer wave ${offer.wave}` : ''}
        {offer.status ? ` · offer ${offer.status}` : ''}
        {offer.expiresAt ? ` · ${expiryNote(offer.expiresAt, props.now)}` : ''}
      </small>
      <small>
        Assignment:{' '}
        {str(assignment, 'status', 'state', 'mode') ??
          str(batch, 'assignmentStatus', 'assignmentMode') ??
          (bool(batch, 'assigned') === true ? 'assigned' : 'not reported')}
        {str(batch, 'runId') ? ` · run ${str(batch, 'runId')}` : ''}
      </small>
      {stops.length ? (
        <details>
          <summary className="muted">Stops in order</summary>
          <ol>
            {stops.map((stop, index) => (
              <li key={str(stop, 'id', 'shipmentId') ?? index}>
                {str(stop, 'type', 'kind', 'action') ?? 'Stop'}{' '}
                {str(stop, 'label', 'address', 'reference', 'externalReference') ??
                  str(stop, 'shipmentId', 'id') ??
                  ''}
                {str(stop, 'eta', 'arriveAt', 'scheduledAt')
                  ? ` · ${formatMaybeDate(str(stop, 'eta', 'arriveAt', 'scheduledAt'))}`
                  : ''}
                {str(stop, 'status') ? ` · ${str(stop, 'status')}` : ''}
              </li>
            ))}
          </ol>
        </details>
      ) : shipmentIds.length ? (
        <details>
          <summary className="muted">Shipments</summary>
          <ul>
            {shipmentIds.map((id) => (
              <li key={id}>
                <code>{id}</code>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {batchId ? (
        <div className="inline-actions">
          <code>{batchId}</code>
          <button className="text-link" type="button" onClick={() => props.onInspect(batchId)}>
            Inspect batch
          </button>
        </div>
      ) : null}
    </article>
  );
}

function DispatchGroups(props: { batches: Rec[]; tasks: Rec[]; now: number }) {
  const groups = new Map<string, { label: string; tasks: Rec[]; batch?: Rec }>();
  for (const batch of props.batches) {
    const batchId = str(batch, 'batchId', 'id') ?? 'unknown-batch';
    const rider = riderView(batch, props.now);
    groups.set(batchId, { label: `${rider.name} · batch ${batchId}`, tasks: [], batch });
  }
  for (const task of props.tasks) {
    const batchId = str(task, 'batchId') ?? str(nested(task, 'batch'), 'id', 'batchId');
    const rider = riderView(task, props.now);
    const key = batchId ?? `rider:${rider.riderId ?? rider.name}`;
    const existing = groups.get(key);
    if (existing) existing.tasks.push(task);
    else
      groups.set(key, {
        label: batchId ? `${rider.name} · batch ${batchId}` : rider.name,
        tasks: [task],
      });
  }
  const visible = [...groups.values()].filter((group) => group.tasks.length || group.batch);
  if (!visible.length)
    return (
      <EmptyState
        title="No dispatch work yet"
        description="Dispatch tasks and offers appear once batches are allocated to riders."
      />
    );
  return (
    <div className="metric-grid">
      {visible.map((group) => {
        const batchOffer = group.batch ? offerView(group.batch) : undefined;
        return (
          <article className="metric" key={group.label}>
            <span>{group.label}</span>
            <strong>{group.tasks.length || '—'}</strong>
            <small>
              dispatch task{group.tasks.length === 1 ? '' : 's'}
              {batchOffer?.wave ? ` · offer wave ${batchOffer.wave}` : ''}
              {batchOffer?.expiresAt ? ` · ${expiryNote(batchOffer.expiresAt, props.now)}` : ''}
            </small>
            {group.tasks.length ? (
              <ul>
                {group.tasks.map((task, index) => {
                  const offer = offerView(task);
                  const rider = riderView(task, props.now);
                  return (
                    <li key={str(task, 'taskId', 'id') ?? index}>
                      <code>{str(task, 'taskId', 'id') ?? 'task'}</code>{' '}
                      <StatusBadge value={str(task, 'status', 'state') ?? 'UNKNOWN'} />{' '}
                      {rider.name !== 'Unassigned' ? `${rider.name} ` : ''}
                      {offer.wave ? `· wave ${offer.wave} ` : ''}
                      {offer.status ? `· offer ${offer.status} ` : ''}
                      {offer.expiresAt ? `· ${expiryNote(offer.expiresAt, props.now)}` : ''}
                      {str(task, 'reference', 'shipmentId') ? (
                        <>
                          <br />
                          <small className="muted">{str(task, 'reference', 'shipmentId')}</small>
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <small className="muted">Batch allocated; no dispatch task loaded for it yet.</small>
            )}
          </article>
        );
      })}
    </div>
  );
}
