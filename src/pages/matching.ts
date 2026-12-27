/**
 * Defensive normalisation for the Matching board.
 *
 * The order-inflow processing contract (pool filters + aggregates, runs,
 * batches, fleet-eligibility, health) is landing in parallel with this UI, so
 * every reader here treats fields as optional, accepts the plausible alias
 * spellings, and never throws on an unexpected shape. Anything unrecognised
 * is surfaced by the page as a raw-JSON fallback instead of breaking render.
 */

export type Rec = Record<string, unknown>;

export const GPS_FRESHNESS_SECONDS = 300;

const ROW_KEYS = [
  'items',
  'data',
  'results',
  'rows',
  'records',
  'runs',
  'batches',
  'shipments',
  'tasks',
  'riders',
  'fleet',
  'eligibility',
  'eligibleRiders',
  'unallocated',
  'offers',
  'stops',
  'assignments',
  'groups',
  'aggregates',
] as const;

export function isRec(value: unknown): value is Rec {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function rowsOf(value: unknown, ...extraKeys: string[]): Rec[] {
  if (Array.isArray(value)) return value.filter(isRec);
  if (!isRec(value)) return [];
  for (const key of [...extraKeys, ...ROW_KEYS]) {
    if (Array.isArray(value[key])) return (value[key] as unknown[]).filter(isRec);
  }
  return [];
}

export function nested(record: Rec | undefined, ...keys: string[]): Rec | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    if (isRec(record[key])) return record[key] as Rec;
  }
  return undefined;
}

export function str(record: Rec | undefined, ...keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

export function num(record: Rec | undefined, ...keys: string[]): number | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value)))
      return Number(value);
  }
  return undefined;
}

export function bool(record: Rec | undefined, ...keys: string[]): boolean | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      if (/^(true|yes|online|eligible|available)$/i.test(value.trim())) return true;
      if (/^(false|no|offline|ineligible|unavailable)$/i.test(value.trim())) return false;
    }
  }
  return undefined;
}

/** Total for a paginated payload, falling back to the loaded row count. */
export function totalOf(value: unknown, rowCount: number): number {
  if (isRec(value)) {
    const total = num(value, 'total', 'totalCount', 'count');
    // `count` alone is ambiguous on non-paginated payloads; only trust it
    // when it is at least the number of rows actually returned.
    if (total !== undefined && total >= rowCount) return total;
    const pagination = nested(value, 'pagination', 'meta', 'pageInfo');
    const paged = num(pagination, 'total', 'totalCount', 'count');
    if (paged !== undefined && paged >= rowCount) return paged;
  }
  return rowCount;
}

export function ageSeconds(iso: string | undefined, now = Date.now()): number | undefined {
  if (!iso) return undefined;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return undefined;
  return Math.max(0, Math.round((now - at) / 1000));
}

export function formatAge(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  if (seconds < 86_400)
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  return `${Math.floor(seconds / 86_400)}d ${Math.floor((seconds % 86_400) / 3600)}h`;
}

export function formatAgeFrom(iso: string | undefined, now = Date.now()): string {
  const age = ageSeconds(iso, now);
  return age === undefined ? '—' : `${formatAge(age)} ago`;
}

const HOLD_REASONS: Record<string, { label: string; nextAction: string }> = {
  FLEET_STALE: {
    label: `Rider GPS is stale — no rider with a location fresher than ${GPS_FRESHNESS_SECONDS}s can take this yet`,
    nextAction: 'Wait for a rider location refresh, then re-run matching.',
  },
  GPS_STALE: {
    label: `Rider GPS is stale — no rider with a location fresher than ${GPS_FRESHNESS_SECONDS}s can take this yet`,
    nextAction: 'Wait for a rider location refresh, then re-run matching.',
  },
  STALE_GPS: {
    label: `Rider GPS is stale — no rider with a location fresher than ${GPS_FRESHNESS_SECONDS}s can take this yet`,
    nextAction: 'Wait for a rider location refresh, then re-run matching.',
  },
  NO_FLEET_SNAPSHOT: {
    label: 'No fleet snapshot is available yet',
    nextAction: 'Refresh the fleet, then re-run matching.',
  },
  FLEET_UNAVAILABLE: {
    label: 'No available rider can accept this shipment',
    nextAction: 'Hold for the next matching run.',
  },
  NO_ELIGIBLE_RIDER: {
    label: 'No eligible rider right now (online, fresh GPS, right vehicle and state)',
    nextAction: 'Check the eligible-fleet panel, then re-run matching.',
  },
  UNSUITABLE_VEHICLE: {
    label: 'No available rider has a suitable vehicle',
    nextAction: 'Escalate to a different vehicle type.',
  },
  OUTSIDE_PROXIMITY: {
    label: 'Suitable riders are outside the pickup proximity',
    nextAction: 'Hold, or review with an audited manual assignment.',
  },
  CAPACITY_EXCEEDED: {
    label: 'Suitable riders have no remaining capacity',
    nextAction: 'Hold for the next run or use a larger vehicle.',
  },
  SCHEDULE_INFEASIBLE: {
    label: 'No safe route can meet the scheduled delivery window',
    nextAction: 'Flag to operations for manual dispatch.',
  },
  MAPS_UNCERTAIN: {
    label: 'Routing could not safely promise the delivery window',
    nextAction: 'Re-run when road routing is available.',
  },
  SCOPE_NOT_SUPPORTED: {
    label: 'Only last-mile shipments are eligible for automated matching',
    nextAction: 'Flag for operations manual policy.',
  },
  STATE_MISMATCH: {
    label: 'Pickup and delivery are not within the same state',
    nextAction: 'Flag for operations manual policy.',
  },
  CONCURRENTLY_ALLOCATED: {
    label: 'Allocated by another matching run',
    nextAction: 'Refresh — this should leave the pool.',
  },
  INVALID_INPUT: {
    label: 'Shipment data is invalid for matching',
    nextAction: 'Flag to operations for correction.',
  },
  NOT_YET_ELIGIBLE: {
    label: 'Not yet eligible (scheduled for later)',
    nextAction: 'It enters matching at its eligible time.',
  },
  WAITING_DEBOUNCE: {
    label: 'Waiting for the grouping window to close',
    nextAction: 'The next automatic run will include it.',
  },
};

export function holdReason(
  code: string | undefined,
  fallbackText?: string,
  fallbackNextAction?: string,
): { code?: string; label: string; nextAction?: string } {
  const normalized = code?.trim().toUpperCase();
  const known = normalized ? HOLD_REASONS[normalized] : undefined;
  if (known)
    return {
      code: normalized,
      label: fallbackText?.trim() ? fallbackText.trim() : known.label,
      nextAction: fallbackNextAction?.trim() ? fallbackNextAction.trim() : known.nextAction,
    };
  if (fallbackText?.trim())
    return { code: normalized, label: fallbackText.trim(), nextAction: fallbackNextAction };
  if (normalized)
    return {
      code: normalized,
      label: normalized.replaceAll('_', ' ').toLowerCase(),
      nextAction: fallbackNextAction,
    };
  return { label: 'Held — no reason reported', nextAction: fallbackNextAction };
}

/** GPS age in seconds from whichever field the payload carries. */
export function gpsAgeSeconds(record: Rec | undefined, now = Date.now()): number | undefined {
  const direct = num(
    record,
    'gpsAgeSeconds',
    'locationAgeSeconds',
    'gpsAge',
    'locationAge',
    'ageSeconds',
  );
  if (direct !== undefined) return Math.max(0, Math.round(direct));
  const observed = str(
    record,
    'locationObservedAt',
    'lastLocationAt',
    'gpsUpdatedAt',
    'locationUpdatedAt',
    'lastGpsAt',
    'observedAt',
  );
  return ageSeconds(observed, now);
}

export function gpsFreshnessLimit(record: Rec | undefined): number {
  return (
    num(record, 'gpsFreshnessSeconds', 'freshnessSeconds', 'fleetFreshnessSeconds') ??
    GPS_FRESHNESS_SECONDS
  );
}

export interface PoolGroup {
  key: string;
  state: string;
  partner: string;
  partnerId?: string;
  mobility: string;
  count: number;
  oldestAt?: string;
  oldestAgeSeconds?: number;
  holdReasons: Array<{ code?: string; label: string; count?: number }>;
  shipmentIds: string[];
  rows: Rec[];
  /** True when count comes from server aggregates (may exceed loaded rows). */
  aggregated: boolean;
}

function shipmentIdOf(row: Rec): string | undefined {
  return str(row, 'shipmentId', 'id');
}

function partnerOf(row: Rec): { name: string; id?: string } {
  const partner = nested(row, 'partner');
  return {
    name:
      str(row, 'partnerName', 'partner') ??
      str(partner, 'name', 'apiId', 'id') ??
      str(row, 'partnerId') ??
      'Unknown partner',
    id: str(row, 'partnerId') ?? str(partner, 'id', 'partnerId'),
  };
}

function mobilityOf(row: Rec): string {
  const mobility = nested(row, 'mobility', 'preferredMobility', 'requiredMobility');
  return (
    str(row, 'mobility', 'mobilityType', 'preferredMobility', 'requiredMobility') ??
    str(mobility, 'code', 'name', 'type') ??
    'Any mobility'
  );
}

function holdReasonsOf(node: Rec): PoolGroup['holdReasons'] {
  const out: PoolGroup['holdReasons'] = [];
  const raw =
    node.holdReasons ?? node.holds ?? node.holdReasonCounts ?? node.reasons ?? node.holdBreakdown;
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') out.push(holdReason(entry));
      else if (isRec(entry))
        out.push({
          ...holdReason(
            str(entry, 'code', 'holdCode', 'reasonCode'),
            str(entry, 'label', 'reason', 'holdReason', 'message'),
          ),
          count: num(entry, 'count', 'total'),
        });
    }
  } else if (isRec(raw)) {
    for (const [code, count] of Object.entries(raw)) {
      out.push({ ...holdReason(code), count: typeof count === 'number' ? count : undefined });
    }
  }
  const single = str(node, 'holdCode');
  if (!out.length && single)
    out.push(holdReason(single, str(node, 'holdReason', 'reason'), str(node, 'nextAction')));
  return out;
}

interface GroupSeed {
  state?: string;
  partner?: string;
  partnerId?: string;
  mobility?: string;
}

/** Flatten a possibly-nested state → partner → mobility aggregate tree. */
function flattenAggregates(node: Rec, seed: GroupSeed, out: PoolGroup[], now: number) {
  const partner = partnerOf(node);
  const next: GroupSeed = {
    state:
      str(node, 'state', 'senderState') ??
      (seed.state === undefined && Array.isArray(node.partners)
        ? str(node, 'name', 'key')
        : undefined) ??
      seed.state,
    partner:
      seed.partner ?? (str(node, 'partnerName', 'partner', 'partnerId') ? partner.name : undefined),
    partnerId: seed.partnerId ?? partner.id,
    mobility:
      seed.mobility ??
      (str(node, 'mobility', 'mobilityType', 'preferredMobility', 'requiredMobility')
        ? mobilityOf(node)
        : undefined),
  };
  const children: Rec[] = [];
  for (const key of ['partners', 'mobilities', 'mobilityTypes', 'groups', 'children', 'states']) {
    if (Array.isArray(node[key])) children.push(...(node[key] as unknown[]).filter(isRec));
  }
  const count = num(node, 'count', 'total', 'shipmentCount', 'poolCount');
  if (children.length && (count === undefined || next.mobility === undefined)) {
    for (const child of children) flattenAggregates(child, next, out, now);
    return;
  }
  if (count === undefined && !children.length) return;
  const oldestAt = str(node, 'oldestAt', 'oldestEligibleAt', 'oldestCreatedAt', 'oldest');
  const ids = Array.isArray(node.shipmentIds)
    ? (node.shipmentIds as unknown[]).filter((id): id is string => typeof id === 'string')
    : [];
  out.push({
    key: `${next.state ?? ''}|${next.partnerId ?? next.partner ?? ''}|${next.mobility ?? ''}`,
    state: next.state ?? 'Unknown state',
    partner: next.partner ?? 'Unknown partner',
    partnerId: next.partnerId,
    mobility: next.mobility ?? 'Any mobility',
    count: count ?? ids.length,
    oldestAt,
    oldestAgeSeconds: num(node, 'oldestAgeSeconds', 'oldestAge') ?? ageSeconds(oldestAt, now),
    holdReasons: holdReasonsOf(node),
    shipmentIds: ids,
    rows: [],
    aggregated: true,
  });
}

/**
 * Pool groups by state → partner → mobility. Prefers server aggregates when
 * present (counts then cover the whole pool, not just this page) and merges
 * the loaded rows into their groups for expansion / per-group runs; otherwise
 * derives groups from the loaded rows alone.
 */
export function poolGroups(payload: unknown, rows: Rec[], now = Date.now()): PoolGroup[] {
  const aggregates: PoolGroup[] = [];
  if (isRec(payload)) {
    const raw = payload.aggregates ?? payload.groups ?? payload.groupAggregates;
    const nodes = Array.isArray(raw)
      ? raw.filter(isRec)
      : isRec(payload.aggregates)
        ? [payload.aggregates]
        : [];
    for (const node of nodes) flattenAggregates(node, {}, aggregates, now);
  }

  const derived = new Map<string, PoolGroup>();
  for (const row of rows) {
    const partner = partnerOf(row);
    const state = str(row, 'state', 'senderState') ?? 'Unknown state';
    const mobility = mobilityOf(row);
    const key = `${state}|${partner.id ?? partner.name}|${mobility}`;
    let group = derived.get(key);
    if (!group) {
      group = {
        key,
        state,
        partner: partner.name,
        partnerId: partner.id,
        mobility,
        count: 0,
        holdReasons: [],
        shipmentIds: [],
        rows: [],
        aggregated: false,
      };
      derived.set(key, group);
    }
    group.count += 1;
    group.rows.push(row);
    const id = shipmentIdOf(row);
    if (id) group.shipmentIds.push(id);
    const eligibleAt = str(row, 'eligibleAt', 'createdAt', 'enteredAt', 'queuedAt');
    if (eligibleAt && (!group.oldestAt || eligibleAt < group.oldestAt)) group.oldestAt = eligibleAt;
    const code = str(row, 'holdCode');
    if (code) {
      const existing = group.holdReasons.find((reason) => reason.code === code.toUpperCase());
      if (existing) existing.count = (existing.count ?? 1) + 1;
      else
        group.holdReasons.push({
          ...holdReason(code, str(row, 'holdReason', 'reason'), str(row, 'nextAction')),
          count: 1,
        });
    }
  }
  for (const group of derived.values()) group.oldestAgeSeconds = ageSeconds(group.oldestAt, now);

  if (!aggregates.length) return [...derived.values()].sort(byOldestThenCount);

  // Merge loaded rows into aggregate groups (matched loosely: an aggregate
  // may omit partner/mobility, in which case it absorbs matching rows).
  const unmatched = new Set(derived.values());
  for (const group of aggregates) {
    for (const candidate of [...unmatched]) {
      const stateOk = group.state === 'Unknown state' || group.state === candidate.state;
      const partnerOk =
        group.partner === 'Unknown partner' ||
        group.partner === candidate.partner ||
        (group.partnerId !== undefined && group.partnerId === candidate.partnerId);
      const mobilityOk = group.mobility === 'Any mobility' || group.mobility === candidate.mobility;
      if (stateOk && partnerOk && mobilityOk) {
        group.rows.push(...candidate.rows);
        group.shipmentIds = [...new Set([...group.shipmentIds, ...candidate.shipmentIds])];
        if (!group.holdReasons.length) group.holdReasons = candidate.holdReasons;
        if (group.oldestAgeSeconds === undefined)
          group.oldestAgeSeconds = candidate.oldestAgeSeconds;
        unmatched.delete(candidate);
      }
    }
  }
  return [...aggregates, ...unmatched].sort(byOldestThenCount);
}

function byOldestThenCount(a: PoolGroup, b: PoolGroup): number {
  const ageDiff = (b.oldestAgeSeconds ?? -1) - (a.oldestAgeSeconds ?? -1);
  return ageDiff !== 0 ? ageDiff : b.count - a.count;
}

/** Collapsed no-op repeat count for a run (×N), if reported. */
export function runRepeatCount(run: Rec): number | undefined {
  const count = num(
    run,
    'repeatCount',
    'collapsedCount',
    'collapsedRepeats',
    'noOpCount',
    'noopCount',
    'repeats',
    'occurrences',
  );
  return count !== undefined && count > 1 ? count : undefined;
}

export interface UnallocatedItem {
  shipmentId?: string;
  reference?: string;
  code?: string;
  label: string;
  nextAction?: string;
  runId?: string;
  batchId?: string;
}

/** Unallocated shipments with reasons, collected from runs and/or batches. */
export function unallocatedItems(sources: Rec[]): UnallocatedItem[] {
  const out: UnallocatedItem[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const runId = str(source, 'runId', 'id');
    const batchId = str(source, 'batchId');
    for (const entry of rowsOf(source, 'unallocated', 'unallocatedShipments', 'held')) {
      const shipmentId = str(entry, 'shipmentId', 'id');
      const code = str(entry, 'code', 'holdCode', 'reasonCode', 'unallocatedCode');
      const key = `${shipmentId ?? ''}|${code ?? ''}`;
      if (shipmentId && seen.has(key)) continue;
      seen.add(key);
      const reason = holdReason(
        code,
        str(entry, 'label', 'reason', 'holdReason', 'message'),
        str(entry, 'nextAction'),
      );
      out.push({
        shipmentId,
        reference: str(entry, 'externalReference', 'reference'),
        code: reason.code,
        label: reason.label,
        nextAction: reason.nextAction,
        runId,
        batchId,
      });
    }
    // Some shapes report unallocated as bare ids + a run-level reason map.
    const ids = source.unallocatedShipmentIds;
    if (Array.isArray(ids)) {
      for (const id of ids) {
        if (typeof id !== 'string' || seen.has(`${id}|`)) continue;
        seen.add(`${id}|`);
        out.push({ shipmentId: id, label: 'Not allocated in this run', runId, batchId });
      }
    }
  }
  return out;
}

export interface HealthFields {
  status?: string;
  target?: string;
  environment?: string;
  workerStatus?: string;
  workerHeartbeatAt?: string;
  lastFleetSyncAt?: string;
  lastGroupingRunAt?: string;
  lastAssignmentAt?: string;
  zeroState?: boolean;
  poolCount?: number;
  runCount?: number;
  batchCount?: number;
  assignmentCount?: number;
}

/** Wiring / worker health, tolerant of nesting (worker/service/wiring/counts). */
export function healthFields(health: Rec | undefined): HealthFields {
  if (!health) return {};
  const worker = nested(health, 'worker', 'groupingWorker', 'processingWorker');
  const service = nested(health, 'service', 'orderApi', 'api', 'wiring', 'target');
  const counts = nested(health, 'counts', 'totals', 'zeroStateCounts');
  const pick = (...keys: string[]) =>
    str(health, ...keys) ?? str(worker, ...keys) ?? str(service, ...keys);
  const pickNum = (...keys: string[]) => num(health, ...keys) ?? num(counts, ...keys);
  return {
    status: pick('status', 'state', 'health'),
    target:
      pick('target', 'baseUrl', 'orderApiTarget', 'orderApiUrl', 'apiTarget', 'url', 'host') ??
      str(service, 'baseUrl', 'url', 'host', 'name'),
    environment: pick('environment', 'env', 'environmentKey'),
    workerStatus: str(worker, 'status', 'state') ?? pick('workerStatus'),
    workerHeartbeatAt: pick(
      'workerHeartbeatAt',
      'heartbeatAt',
      'lastHeartbeatAt',
      'workerLastSeenAt',
      'lastWorkerHeartbeatAt',
    ),
    lastFleetSyncAt: pick('lastFleetSyncAt', 'fleetSyncedAt', 'lastSyncAt', 'fleetSyncAt'),
    lastGroupingRunAt: pick(
      'lastGroupingRunAt',
      'lastRunAt',
      'lastGroupingAt',
      'lastProcessingRunAt',
    ),
    lastAssignmentAt: pick('lastAssignmentAt', 'lastAssignedAt', 'assignmentAt'),
    zeroState:
      bool(health, 'zeroState', 'isZeroState', 'empty') ?? bool(counts, 'zeroState', 'isZeroState'),
    poolCount: pickNum('poolCount', 'pool', 'pendingCount', 'poolTotal'),
    runCount: pickNum('runCount', 'runs', 'groupingRunCount', 'totalRuns'),
    batchCount: pickNum('batchCount', 'batches', 'totalBatches'),
    assignmentCount: pickNum('assignmentCount', 'assignments', 'totalAssignments'),
  };
}

/**
 * Honest zero-state: nothing has entered order inflow in this environment.
 * Only claimed when the unfiltered pool and runs are both empty and health
 * does not report historical orders.
 */
export function isZeroState(input: {
  poolTotal: number;
  runsTotal: number;
  filtersActive: boolean;
  health: HealthFields;
}): boolean {
  if (input.filtersActive) return false;
  if (input.poolTotal > 0 || input.runsTotal > 0) return false;
  if ((input.health.runCount ?? 0) > 0 || (input.health.batchCount ?? 0) > 0) return false;
  if ((input.health.assignmentCount ?? 0) > 0) return false;
  return true;
}

export interface RiderView {
  riderId?: string;
  name: string;
  phone?: string;
  mobility?: string;
  vendor?: string;
  state?: string;
  online?: boolean;
  eligible?: boolean;
  reason?: string;
  gpsAgeSeconds?: number;
  gpsFresh?: boolean;
}

export function riderView(record: Rec | undefined, now = Date.now()): RiderView {
  const rider = nested(record, 'rider', 'assignedRider', 'dispatcher') ?? record;
  const gpsAge = gpsAgeSeconds(rider, now) ?? gpsAgeSeconds(record, now);
  const limit = gpsFreshnessLimit(record) ?? GPS_FRESHNESS_SECONDS;
  const eligible =
    bool(record, 'eligible', 'isEligible', 'canAccept') ?? bool(rider, 'eligible', 'isEligible');
  const reasonCode = str(record, 'reasonCode', 'ineligibleCode', 'holdCode', 'code');
  const reasonText = str(
    record,
    'eligibleReason',
    'eligibilityReason',
    'reason',
    'ineligibleReason',
    'message',
  );
  return {
    riderId: str(rider, 'riderId', 'id') ?? str(record, 'riderId', 'assignedRiderId'),
    name:
      str(rider, 'name', 'riderName', 'fullName') ??
      ([str(rider, 'firstName'), str(rider, 'lastName')].filter(Boolean).join(' ') || undefined) ??
      str(record, 'riderName') ??
      str(rider, 'riderId', 'id') ??
      str(record, 'riderId', 'assignedRiderId') ??
      'Unassigned',
    phone: str(rider, 'phone', 'phoneNumber') ?? str(record, 'riderPhone', 'phone'),
    mobility: str(rider, 'mobilityType', 'mobility') ?? str(record, 'mobilityType', 'mobility'),
    vendor:
      str(rider, 'vendorName', 'vendor') ??
      str(nested(rider, 'vendor'), 'name', 'id') ??
      str(record, 'vendorName', 'vendorId'),
    state: str(rider, 'state', 'operatingState') ?? str(record, 'state'),
    online:
      bool(rider, 'online', 'isOnline', 'riderAvailable', 'available') ??
      bool(record, 'online', 'isOnline'),
    eligible,
    reason:
      reasonText ??
      (reasonCode
        ? holdReason(reasonCode).label
        : eligible === true
          ? 'Eligible now'
          : eligible === false
            ? 'Not eligible — no reason reported'
            : undefined),
    gpsAgeSeconds: gpsAge,
    gpsFresh:
      bool(rider, 'fresh', 'gpsFresh', 'locationFresh') ??
      (gpsAge !== undefined ? gpsAge <= limit : undefined),
  };
}

/** Offer wave / expiry from a batch, task or offer record. */
export function offerView(record: Rec | undefined): {
  wave?: string;
  status?: string;
  expiresAt?: string;
  offeredAt?: string;
} {
  const offer = nested(record, 'offer', 'currentOffer', 'dispatchOffer') ?? record;
  const wave = num(offer, 'wave', 'offerWave', 'waveNumber', 'attempt');
  return {
    wave: wave !== undefined ? String(wave) : str(offer, 'wave', 'offerWave'),
    status: str(offer, 'offerStatus', 'status', 'state'),
    expiresAt: str(offer, 'offerExpiresAt', 'expiresAt', 'expiryAt', 'offerExpiryAt'),
    offeredAt: str(offer, 'offeredAt', 'offerCreatedAt', 'createdAt'),
  };
}

/** Short raw-JSON fallback for payloads we could not recognise. */
export function rawPreview(value: unknown, maxLength = 4000): string | undefined {
  if (value === undefined || value === null) return undefined;
  try {
    const text = JSON.stringify(value, null, 2);
    if (!text || text === '{}' || text === '[]') return undefined;
    return text.length > maxLength ? `${text.slice(0, maxLength)}\n… (truncated)` : text;
  } catch {
    return undefined;
  }
}
