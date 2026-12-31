import { useMemo, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import {
  ReasonModal,
  asRecords,
  formatMaybeDate,
  pickString,
  scalar,
  type JsonRecord,
} from '../components/OpsUi.js';
import { Page } from '../components/Page.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { Metric, SectionCard } from '../components/ui.js';
import { api } from '../core/api.js';
import { criticalRequestMessage, executeCriticalOperation } from '../core/criticalOperation.js';
import { useAsync } from '../core/useAsync.js';

const VENDOR_PLATFORM = 'vendor';
const ORDER_PLATFORM = 'pepsa-order';

/**
 * External-order money is shown to the kobo (2dp) on these pages: rates and
 * totals are minor-unit exact, and rounding to whole naira (the shared
 * formatMoney default) made displayed totals disagree with server totals.
 * Scoped to external orders/settlements — other pages keep formatMoney.
 */
export const moneyMinor = (minor: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);

/** A settlement may be retried while PENDING (unknown outcome) or FAILED. */
export const canRetrySettlement = (status: unknown) => status === 'PENDING' || status === 'FAILED';

export interface AllPagesResult {
  items: JsonRecord[];
  /** Server-reported total rows for the filter (not just this page). */
  total: number;
  /** Server aggregate over the full filtered set, when provided. */
  totalAmountMinor?: number;
}

/**
 * Fetch every page of a list operation. The server caps pageSize at 100;
 * grouping/previewing only the first page silently truncated batches with
 * more than 100 orders and understated the preview total. Rows are deduped
 * by id in case the set shifts between pages.
 */
export async function fetchAllPages(
  fetchPage: (page: number, pageSize: number) => Promise<unknown>,
  pageSize = 100,
): Promise<AllPagesResult> {
  const MAX_PAGES = 1000;
  const items: JsonRecord[] = [];
  const seen = new Set<string>();
  let total = 0;
  let totalAmountMinor: number | undefined;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await fetchPage(page, pageSize);
    const rows = asRecords(data);
    const record =
      data && typeof data === 'object' && !Array.isArray(data) ? (data as JsonRecord) : undefined;
    if (typeof record?.total === 'number') total = record.total;
    if (page === 1 && typeof record?.totalAmountMinor === 'number')
      totalAmountMinor = record.totalAmountMinor;
    for (const row of rows) {
      const id = typeof row.id === 'string' ? row.id : undefined;
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      items.push(row);
    }
    if (!rows.length) break;
    if (total > 0 ? items.length >= total : rows.length < pageSize) break;
    if (page === MAX_PAGES)
      throw new Error(
        `List exceeds ${MAX_PAGES * pageSize} rows; narrow the vendor/partner filter`,
      );
  }
  return { items, total: total || items.length, totalAmountMinor };
}

/** fetchAllPages bound to an admin operation with base query params. */
function fetchOperationAllPages(
  operation: string,
  baseParams: URLSearchParams,
): Promise<AllPagesResult> {
  return fetchAllPages((page, pageSize) => {
    const params = new URLSearchParams(baseParams);
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    return api.operation<unknown>(VENDOR_PLATFORM, operation, `?${params}`);
  });
}

/** Parse a naira amount typed by an admin ("1,250.50") into minor units. */
export function parseNairaToMinor(input: string): number | null {
  const cleaned = input.replace(/[,\s₦]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const minor = Math.round(Number(cleaned) * 100);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** Optional distance per order typed in km ("12.5") -> metres, cap 2000km. */
export function parseDistanceKmToMetres(input: string): number | null | undefined {
  const cleaned = input.trim();
  if (!cleaned) return undefined;
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) return null;
  const metres = Math.round(Number(cleaned) * 1000);
  return metres >= 0 && metres <= 2_000_000 ? metres : null;
}
export const formatDistanceMetres = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  const metres = Number(value);
  return Number.isFinite(metres) ? `${(metres / 1000).toLocaleString()} km` : '—';
};

export const minorToNairaInput = (minor: unknown): string => {
  const value = Number(minor);
  return Number.isFinite(value) && value > 0 ? String(value / 100) : '';
};

export const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Africa/Lagos is UTC+01:00 year-round (no DST). */
const LAGOS_OFFSET_MS = 60 * 60_000;

/** Format an instant as a Lagos wall-time value for <input type="datetime-local">. */
export function toLagosDateTimeLocal(date: Date): string {
  return new Date(date.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 16);
}

/** Parse a Lagos wall-time datetime-local value back to a UTC instant. */
export function lagosDateTimeLocalToIso(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, sec] = match;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(sec ?? 0)) - LAGOS_OFFSET_MS;
  return Number.isNaN(utc) ? null : new Date(utc).toISOString();
}

/** Display an instant in Africa/Lagos, e.g. "30 Dec 2026, 15:10 WAT". */
export function formatLagosDateTime(value: unknown): string {
  if (typeof value !== 'string' || !value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)} WAT`;
}

export const partnerIdOf = (row: JsonRecord) => pickString(row, 'partnerId', 'id') ?? '';
export const vendorIdOf = (row: JsonRecord) => pickString(row, 'vendorId', 'tenantId', 'id') ?? '';
export const dispatcherIdOf = (row: JsonRecord) => pickString(row, 'dispatcherId', 'id') ?? '';
export const batchIdOf = (row: JsonRecord) =>
  pickString(row, 'batchId', 'generationBatchId', 'externalOrderBatchId', 'id') ?? '';
export const settlementIdOf = (row: JsonRecord) => pickString(row, 'settlementId', 'id') ?? '';

/** Only active partners explicitly enabled for external orders may be generated for. */
export function isExternalPartnerEligible(row: JsonRecord): boolean {
  return row.active === true && row.externalOrdersEnabled === true;
}

export function personName(row: JsonRecord): string {
  const direct = pickString(row, 'name', 'fullName', 'dispatcherName', 'riderName');
  if (direct) return direct;
  const parts = [pickString(row, 'firstName'), pickString(row, 'lastName')].filter(Boolean);
  return parts.length ? parts.join(' ') : dispatcherIdOf(row) || '—';
}

export function nestedName(row: JsonRecord, key: string, ...fields: string[]): string | undefined {
  const nested = row[key];
  if (nested && typeof nested === 'object') return pickString(nested as JsonRecord, ...fields);
  return undefined;
}

export const batchCount = (row: JsonRecord) =>
  num(row.count ?? row.orderCount ?? row.quantity ?? row.totalOrders);
export const batchAmountPerOrderMinor = (row: JsonRecord) =>
  num(row.amountPerOrderMinor ?? row.amountMinor);
export const batchTotalMinor = (row: JsonRecord) =>
  num(row.totalMinor ?? row.totalAmountMinor) || batchCount(row) * batchAmountPerOrderMinor(row);
export const batchSettledCount = (row: JsonRecord) =>
  num(row.settledCount ?? row.settledOrders ?? row.settledQuantity);
/** Orders claimed by a PENDING/FAILED settlement: not settled, not available. */
export const batchClaimedUnsettledCount = (row: JsonRecord) =>
  row.claimedUnsettledCount !== undefined
    ? num(row.claimedUnsettledCount)
    : row.claimedCount !== undefined
      ? Math.max(0, num(row.claimedCount) - batchSettledCount(row))
      : 0;
/** Orders not yet claimed by any settlement — the only settleable bucket. */
export const batchAvailableCount = (row: JsonRecord) =>
  row.availableCount !== undefined
    ? num(row.availableCount)
    : Math.max(0, batchCount(row) - batchSettledCount(row) - batchClaimedUnsettledCount(row));

/** Human settled state for a generation batch, from status and/or counts. */
export function batchSettledLabel(row: JsonRecord): string {
  const status = String(row.status ?? '').toUpperCase();
  const count = batchCount(row);
  const settled = batchSettledCount(row);
  const claimed = batchClaimedUnsettledCount(row);
  const claimedSuffix = claimed
    ? ` · ${claimed} claimed pending/failed · ${batchAvailableCount(row)} available`
    : '';
  if (status === 'VOID' || status === 'VOIDED') return 'Void';
  if (status === 'SETTLED' || (count > 0 && settled >= count))
    return count ? `Settled (${settled || count}/${count})` : 'Settled';
  if (status === 'PARTIALLY_SETTLED' || settled > 0)
    return count ? `Partially settled (${settled}/${count})${claimedSuffix}` : 'Partially settled';
  return count ? `Unsettled (0/${count})${claimedSuffix}` : 'Unsettled';
}

export interface UnsettledBatchGroup {
  batchId: string;
  vendorId: string;
  vendorName?: string;
  partnerId: string;
  partnerName?: string;
  /** Available (unclaimed) orders — the only ones a new settlement can take. */
  count: number;
  amountPerOrderMinor: number;
  /** Available total. */
  totalMinor: number;
  /** Claimed by a PENDING settlement (outcome unknown / in flight). */
  claimedPendingCount: number;
  claimedPendingTotalMinor: number;
  /** Claimed by a FAILED settlement — retry that settlement, don't re-claim. */
  claimedFailedCount: number;
  claimedFailedTotalMinor: number;
  occurredAt?: string;
}

/**
 * Group not-yet-settled external orders by generation batch, keeping
 * available orders distinct from claimed pending/failed ones. Claimed
 * orders must never inflate the settleable count or preview total.
 */
export function groupUnsettledOrders(orders: JsonRecord[]): UnsettledBatchGroup[] {
  const groups = new Map<string, UnsettledBatchGroup>();
  for (const order of orders) {
    if (order.settled === true || order.settlementStatus === 'SETTLED') continue;
    const batchId = batchIdOf(order);
    const amount = num(order.amountMinor ?? order.amountPerOrderMinor);
    let group = groups.get(batchId);
    if (!group) {
      group = {
        batchId,
        vendorId: vendorIdOf(order),
        vendorName:
          pickString(order, 'vendorName') ?? nestedName(order, 'vendor', 'businessName', 'name'),
        partnerId: partnerIdOf(order),
        partnerName: pickString(order, 'partnerName') ?? nestedName(order, 'partner', 'name'),
        count: 0,
        amountPerOrderMinor: amount,
        totalMinor: 0,
        claimedPendingCount: 0,
        claimedPendingTotalMinor: 0,
        claimedFailedCount: 0,
        claimedFailedTotalMinor: 0,
        occurredAt: pickString(order, 'occurredAt', 'batchOccurredAt', 'createdAt'),
      };
      groups.set(batchId, group);
    }
    const claim = String(order.settlementClaimStatus ?? '').toUpperCase();
    if (claim === 'FAILED') {
      group.claimedFailedCount += 1;
      group.claimedFailedTotalMinor += amount;
    } else if (claim === 'PENDING' || order.settlementStatus === 'PENDING_SETTLEMENT') {
      group.claimedPendingCount += 1;
      group.claimedPendingTotalMinor += amount;
    } else {
      group.count += 1;
      group.totalMinor += amount;
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.totalMinor +
      b.claimedPendingTotalMinor +
      b.claimedFailedTotalMinor -
      (a.totalMinor + a.claimedPendingTotalMinor + a.claimedFailedTotalMinor),
  );
}

function usePartners() {
  return useAsync(() => api.operation<unknown>(ORDER_PLATFORM, 'partners-list'), []);
}
function useVendors() {
  return useAsync(() => api.operation<unknown>(VENDOR_PLATFORM, 'vendors-list'), []);
}

const vendorLabel = (row: JsonRecord) => pickString(row, 'businessName', 'name') ?? vendorIdOf(row);
const partnerLabel = (row: JsonRecord) => pickString(row, 'name') ?? partnerIdOf(row);

export function ExternalOrdersPage() {
  const auth = useAuth();
  const canCreate = auth.can('vendor.external-orders.manage');
  const partners = usePartners();
  const vendors = useVendors();
  const [partnerId, setPartnerId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const batchesParams = useMemo(() => {
    const params = new URLSearchParams();
    if (vendorId) params.set('vendorId', vendorId);
    if (partnerId) params.set('partnerId', partnerId);
    return params;
  }, [vendorId, partnerId]);
  const batches = useAsync(
    () => fetchOperationAllPages('external-batches-list', batchesParams),
    [batchesParams],
  );
  const [dispatcherId, setDispatcherId] = useState('');
  const [count, setCount] = useState('100');
  const [amount, setAmount] = useState('');
  const [referencePrefix, setReferencePrefix] = useState('');
  const [note, setNote] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [occurredAtLocal, setOccurredAtLocal] = useState(() => toLagosDateTimeLocal(new Date()));
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const dispatchers = useAsync(
    () =>
      vendorId
        ? api.operation<unknown>(
            VENDOR_PLATFORM,
            'vendor-dispatchers-list',
            `?${new URLSearchParams({ vendorId })}`,
          )
        : Promise.resolve(undefined),
    [vendorId],
  );

  const eligiblePartners = asRecords(partners.data).filter(isExternalPartnerEligible);
  const vendorRows = asRecords(vendors.data);
  const dispatcherRows = asRecords(dispatchers.data);
  const selectedPartner = eligiblePartners.find((row) => partnerIdOf(row) === partnerId);
  const parsedCount = Number(count);
  const amountMinor = parseNairaToMinor(amount);
  const totalMinor =
    amountMinor && Number.isInteger(parsedCount) && parsedCount > 0 ? amountMinor * parsedCount : 0;
  const occurredAtIso = lagosDateTimeLocalToIso(occurredAtLocal);
  const occurredAtFuture =
    occurredAtIso !== null && Date.parse(occurredAtIso) > Date.now() + 5 * 60_000;
  const distanceMetresPerOrder = parseDistanceKmToMetres(distanceKm);
  const formValid =
    distanceMetresPerOrder !== null &&
    Boolean(partnerId && vendorId && dispatcherId && note.trim()) &&
    occurredAtIso !== null &&
    !occurredAtFuture &&
    Number.isInteger(parsedCount) &&
    parsedCount >= 1 &&
    parsedCount <= 10_000 &&
    amountMinor !== null;

  const batchRows = asRecords(batches.data).filter(
    (row) =>
      (!vendorId || vendorIdOf(row) === vendorId) && (!partnerId || partnerIdOf(row) === partnerId),
  );

  return (
    <Page
      eyebrow="Vendor"
      title="External partner orders"
      description="Generate record-only orders for an active, external-orders-enabled partner, assigned to a vendor dispatcher. Generated orders are never dispatchable."
    >
      {message ? <p className="banner success">{message}</p> : null}
      {error && !confirming ? <p className="banner danger">{error}</p> : null}

      <SectionCard
        title="Generate orders"
        description="Partner default rate prefills the amount per order; the server validates partner, vendor and dispatcher and caps count and total."
      >
        {!canCreate ? (
          <p className="muted">
            You can view external order batches. Generating orders requires the
            vendor.external-orders.manage permission.
          </p>
        ) : partners.loading || vendors.loading ? (
          <LoadingState />
        ) : partners.error ? (
          <ErrorState error={partners.error} retry={partners.reload} />
        ) : vendors.error ? (
          <ErrorState error={vendors.error} retry={vendors.reload} />
        ) : (
          <>
            <div className="filter-bar">
              <label>
                Partner (active + enabled)
                <select
                  aria-label="Partner"
                  value={partnerId}
                  onChange={(event) => {
                    const next = event.target.value;
                    setPartnerId(next);
                    const partner = eligiblePartners.find((row) => partnerIdOf(row) === next);
                    const prefill = minorToNairaInput(partner?.defaultRateMinor);
                    if (prefill) setAmount(prefill);
                  }}
                >
                  <option value="">Select partner</option>
                  {eligiblePartners.map((row) => (
                    <option key={partnerIdOf(row)} value={partnerIdOf(row)}>
                      {partnerLabel(row)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Vendor
                <select
                  aria-label="Vendor"
                  value={vendorId}
                  onChange={(event) => {
                    setVendorId(event.target.value);
                    setDispatcherId('');
                  }}
                >
                  <option value="">Select vendor</option>
                  {vendorRows.map((row) => (
                    <option key={vendorIdOf(row)} value={vendorIdOf(row)}>
                      {vendorLabel(row)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Dispatcher / rider
                <select
                  aria-label="Dispatcher"
                  value={dispatcherId}
                  disabled={!vendorId || dispatchers.loading}
                  onChange={(event) => setDispatcherId(event.target.value)}
                >
                  <option value="">
                    {!vendorId
                      ? 'Select a vendor first'
                      : dispatchers.loading
                        ? 'Loading dispatchers…'
                        : 'Select dispatcher'}
                  </option>
                  {dispatcherRows.map((row) => (
                    <option key={dispatcherIdOf(row)} value={dispatcherIdOf(row)}>
                      {personName(row)}
                      {pickString(row, 'phone') ? ` · ${pickString(row, 'phone')}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Order count
                <input
                  aria-label="Order count"
                  inputMode="numeric"
                  value={count}
                  onChange={(event) => setCount(event.target.value)}
                />
              </label>
              <label>
                Amount per order (₦)
                <input
                  aria-label="Amount per order"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder={
                    selectedPartner?.defaultRateMinor
                      ? minorToNairaInput(selectedPartner.defaultRateMinor)
                      : '100'
                  }
                />
              </label>
              <label>
                Distance per order (km, optional)
                <input
                  aria-label="Distance per order (km)"
                  inputMode="decimal"
                  value={distanceKm}
                  onChange={(event) => setDistanceKm(event.target.value)}
                  placeholder="e.g. 12.5"
                />
              </label>
              <label>
                External reference prefix (optional)
                <input
                  aria-label="External reference prefix"
                  value={referencePrefix}
                  onChange={(event) => setReferencePrefix(event.target.value)}
                  placeholder="GIG-"
                />
              </label>
              <label>
                Note
                <input
                  aria-label="Note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="e.g. June waybills handed to vendor"
                />
              </label>
              <label>
                Order date &amp; time (Africa/Lagos)
                <input
                  aria-label="Order date and time"
                  type="datetime-local"
                  value={occurredAtLocal}
                  max={toLagosDateTimeLocal(new Date())}
                  onChange={(event) => setOccurredAtLocal(event.target.value)}
                />
              </label>
            </div>
            {distanceMetresPerOrder === null ? (
              <p className="form-error">Distance per order must be between 0 and 2,000 km.</p>
            ) : null}
            {occurredAtFuture ? (
              <p className="form-error">
                Order date &amp; time cannot be in the future — use today or a previous date/time.
              </p>
            ) : null}
            {dispatchers.error ? (
              <ErrorState error={dispatchers.error} retry={dispatchers.reload} />
            ) : null}
            {vendorId && !dispatchers.loading && !dispatcherRows.length ? (
              <p className="muted">This vendor has no dispatchers to assign.</p>
            ) : null}
            {!eligiblePartners.length ? (
              <p className="muted">
                No active partner has external orders enabled. Enable it on the partner page under
                Orders &amp; fleet → Partners.
              </p>
            ) : null}
            <div className="metric-grid">
              <Metric
                label="Live total"
                value={totalMinor ? moneyMinor(totalMinor) : '—'}
                note={
                  Number.isInteger(parsedCount) && parsedCount > 0 && amountMinor
                    ? `${parsedCount.toLocaleString()} × ${moneyMinor(amountMinor)}`
                    : 'Enter count and amount'
                }
              />
            </div>
            <div className="inline-actions">
              <button
                className="button primary"
                type="button"
                disabled={!formValid}
                onClick={() => {
                  setError('');
                  setConfirming(true);
                }}
              >
                Generate orders
              </button>
            </div>
          </>
        )}
      </SectionCard>

      <h2 className="section-title">Generation batches</h2>
      {batches.loading ? (
        <LoadingState />
      ) : batches.error ? (
        <ErrorState error={batches.error} retry={batches.reload} />
      ) : !batchRows.length ? (
        <EmptyState
          title="No external order batches"
          description="Generated batches for the selected partner/vendor will appear here."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="External order batches">
            <thead>
              <tr>
                <th>Batch</th>
                <th>Partner</th>
                <th>Vendor</th>
                <th>Dispatcher</th>
                <th>Orders</th>
                <th>Available</th>
                <th>Claimed pending/failed</th>
                <th>Amount / order</th>
                <th>Distance / order</th>
                <th>Total</th>
                <th>Settled state</th>
                <th>Status</th>
                <th>Order date</th>
                <th>Generated</th>
              </tr>
            </thead>
            <tbody>
              {batchRows.map((row) => (
                <tr key={batchIdOf(row)}>
                  <td>
                    <code>{batchIdOf(row).slice(0, 8)}</code>
                  </td>
                  <td>
                    {scalar(row.partnerName ?? nestedName(row, 'partner', 'name') ?? row.partnerId)}
                  </td>
                  <td>
                    {scalar(
                      row.vendorName ??
                        nestedName(row, 'vendor', 'businessName', 'name') ??
                        row.vendorId,
                    )}
                  </td>
                  <td>
                    {scalar(
                      row.dispatcherName ??
                        row.riderName ??
                        nestedName(row, 'dispatcher', 'name', 'fullName') ??
                        row.dispatcherId,
                    )}
                  </td>
                  <td>{batchCount(row).toLocaleString()}</td>
                  <td>{batchAvailableCount(row).toLocaleString()}</td>
                  <td>{batchClaimedUnsettledCount(row).toLocaleString()}</td>
                  <td>{moneyMinor(batchAmountPerOrderMinor(row))}</td>
                  <td>{formatDistanceMetres(row.distanceMetresPerOrder)}</td>
                  <td>{moneyMinor(batchTotalMinor(row))}</td>
                  <td>{batchSettledLabel(row)}</td>
                  <td>
                    <StatusBadge value={String(row.status ?? 'GENERATED')} />
                  </td>
                  <td>{formatLagosDateTime(row.occurredAt ?? row.createdAt)}</td>
                  <td>{formatMaybeDate(row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {confirming ? (
        <ReasonModal
          title="Generate external partner orders"
          description={`Create ${parsedCount.toLocaleString()} record-only orders totalling ${moneyMinor(totalMinor)} for the selected partner, vendor and dispatcher, dated ${formatLagosDateTime(occurredAtIso)}. This cannot be dispatched or edited afterwards.`}
          confirmLabel="Generate orders"
          error={error}
          onClose={() => setConfirming(false)}
          onSubmit={async (reason) => {
            try {
              await api.mutate(VENDOR_PLATFORM, 'external-orders-generate', reason, {
                vendorId,
                partnerId,
                dispatcherId,
                count: parsedCount,
                amountPerOrderMinor: amountMinor,
                ...(distanceMetresPerOrder !== undefined && distanceMetresPerOrder !== null
                  ? { distanceMetresPerOrder }
                  : {}),
                ...(referencePrefix.trim()
                  ? { externalReferencePrefix: referencePrefix.trim() }
                  : {}),
                note: note.trim(),
                occurredAt: occurredAtIso,
                reason,
              });
              setConfirming(false);
              setMessage(
                `Generated ${parsedCount.toLocaleString()} external orders totalling ${moneyMinor(totalMinor)}.`,
              );
              await batches.reload({ soft: true });
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Generation failed');
            }
          }}
        />
      ) : null}
    </Page>
  );
}

export function ExternalSettlementsPage() {
  const auth = useAuth();
  const isSuperAdmin = Boolean(auth.session?.permissions.includes('admin.super'));
  const canCreate = auth.can('vendor.external-orders.manage');
  const partners = usePartners();
  const vendors = useVendors();
  const [vendorId, setVendorId] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [fundingReference, setFundingReference] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [retryId, setRetryId] = useState('');
  const [retryStatus, setRetryStatus] = useState('');
  const [stepUp, setStepUp] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // settlementState=unsettled = available + claimed pending/failed, fetched
  // across ALL pages (server caps pageSize at 100) so grouping and the
  // preview total cover every order, not just the first hundred.
  const unsettledParams = useMemo(() => {
    const params = new URLSearchParams({ settlementState: 'unsettled' });
    if (vendorId) params.set('vendorId', vendorId);
    if (partnerId) params.set('partnerId', partnerId);
    return params;
  }, [vendorId, partnerId]);
  const unsettled = useAsync(
    () => fetchOperationAllPages('external-orders-list', unsettledParams),
    [unsettledParams],
  );
  const settlementsParams = useMemo(() => {
    const params = new URLSearchParams();
    if (vendorId) params.set('vendorId', vendorId);
    if (partnerId) params.set('partnerId', partnerId);
    return params;
  }, [vendorId, partnerId]);
  const settlements = useAsync(
    () => fetchOperationAllPages('external-settlement-list', settlementsParams),
    [settlementsParams],
  );

  const groups = groupUnsettledOrders(asRecords(unsettled.data));
  const availableCount = groups.reduce((sum, group) => sum + group.count, 0);
  const availableTotalMinor = groups.reduce((sum, group) => sum + group.totalMinor, 0);
  const claimedPendingCount = groups.reduce((sum, group) => sum + group.claimedPendingCount, 0);
  const claimedPendingTotalMinor = groups.reduce(
    (sum, group) => sum + group.claimedPendingTotalMinor,
    0,
  );
  const claimedFailedCount = groups.reduce((sum, group) => sum + group.claimedFailedCount, 0);
  const claimedFailedTotalMinor = groups.reduce(
    (sum, group) => sum + group.claimedFailedTotalMinor,
    0,
  );
  const groupedTotalMinor =
    availableTotalMinor + claimedPendingTotalMinor + claimedFailedTotalMinor;
  const serverUnsettledTotalMinor = unsettled.data?.totalAmountMinor;
  const totalsMismatch =
    serverUnsettledTotalMinor !== undefined && serverUnsettledTotalMinor !== groupedTotalMinor;
  const selected = groups.find((group) => group.batchId === selectedBatchId);
  const parsedQuantity = quantity.trim() ? Number(quantity) : selected?.count;
  const quantityValid =
    selected !== undefined &&
    parsedQuantity !== undefined &&
    Number.isInteger(parsedQuantity) &&
    parsedQuantity >= 1 &&
    parsedQuantity <= selected.count;
  const previewTotalMinor =
    selected && quantityValid ? selected.amountPerOrderMinor * (parsedQuantity ?? 0) : 0;
  const formValid = quantityValid && fundingReference.trim().length > 0;

  const settlementRows = asRecords(settlements.data).filter(
    (row) =>
      (!vendorId || vendorIdOf(row) === vendorId) && (!partnerId || partnerIdOf(row) === partnerId),
  );

  const reloadAll = async () => {
    await Promise.all([unsettled.reload({ soft: true }), settlements.reload({ soft: true })]);
  };

  return (
    <Page
      eyebrow="Vendor"
      title="External partner settlements"
      description={
        isSuperAdmin
          ? 'Settle generated external orders into the vendor settlement wallet. As super admin you can execute directly after MFA verification; the total is computed server-side from the claimed orders.'
          : 'Settle generated external orders into the vendor settlement wallet. Settlement creation is critical: it needs a funding reference, recent MFA and two independent approvals, and the total is computed server-side from the claimed orders.'
      }
      action={
        canCreate ? (
          <button className="button secondary" type="button" onClick={() => setStepUp(true)}>
            Verify MFA
          </button>
        ) : undefined
      }
    >
      {message ? <p className="banner success">{message}</p> : null}
      {error && !confirming && !retryId ? <p className="banner danger">{error}</p> : null}
      {stepUp ? <StepUpDialog close={() => setStepUp(false)} /> : null}

      <div className="filter-bar">
        <label>
          Vendor
          <select
            aria-label="Vendor filter"
            value={vendorId}
            onChange={(event) => {
              setVendorId(event.target.value);
              setSelectedBatchId('');
            }}
          >
            <option value="">All vendors</option>
            {asRecords(vendors.data).map((row) => (
              <option key={vendorIdOf(row)} value={vendorIdOf(row)}>
                {vendorLabel(row)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Partner
          <select
            aria-label="Partner filter"
            value={partnerId}
            onChange={(event) => {
              setPartnerId(event.target.value);
              setSelectedBatchId('');
            }}
          >
            <option value="">All partners</option>
            {asRecords(partners.data).map((row) => (
              <option key={partnerIdOf(row)} value={partnerIdOf(row)}>
                {partnerLabel(row)}
                {row.externalOrdersEnabled ? '' : ' (external orders off)'}
              </option>
            ))}
          </select>
        </label>
      </div>

      <h2 className="section-title">Orders not yet settled, by batch</h2>
      {unsettled.loading ? (
        <LoadingState />
      ) : unsettled.error ? (
        <ErrorState error={unsettled.error} retry={unsettled.reload} />
      ) : !groups.length ? (
        <EmptyState
          title="Nothing awaiting settlement"
          description="No available or claimed external orders match the selected vendor and partner."
        />
      ) : (
        <>
          <p className="muted">
            Available to settle: {availableCount.toLocaleString()} orders ·{' '}
            {moneyMinor(availableTotalMinor)}. Claimed by a pending settlement:{' '}
            {claimedPendingCount.toLocaleString()} · {moneyMinor(claimedPendingTotalMinor)}. Claimed
            by a failed settlement (retry it in the history below):{' '}
            {claimedFailedCount.toLocaleString()} · {moneyMinor(claimedFailedTotalMinor)}.
          </p>
          {totalsMismatch ? (
            <p className="banner danger">
              Grouped total {moneyMinor(groupedTotalMinor)} does not match the server unsettled
              total {moneyMinor(serverUnsettledTotalMinor ?? 0)} — reload before settling.
            </p>
          ) : null}
          <div className="table-panel">
            <table aria-label="External order batches not yet settled">
              <thead>
                <tr>
                  <th />
                  <th>Batch</th>
                  <th>Partner</th>
                  <th>Vendor</th>
                  <th>Order date</th>
                  <th>Available orders</th>
                  <th>Amount / order</th>
                  <th>Available total</th>
                  <th>Claimed pending</th>
                  <th>Claimed failed</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group.batchId}>
                    <td>
                      <input
                        type="radio"
                        name="settlement-batch"
                        aria-label={`Select batch ${group.batchId.slice(0, 8)}`}
                        disabled={group.count === 0}
                        checked={selectedBatchId === group.batchId}
                        onChange={() => {
                          setSelectedBatchId(group.batchId);
                          setQuantity(String(group.count));
                        }}
                      />
                    </td>
                    <td>
                      <code>{group.batchId.slice(0, 8)}</code>
                    </td>
                    <td>{group.partnerName ?? group.partnerId}</td>
                    <td>{group.vendorName ?? group.vendorId}</td>
                    <td>{formatLagosDateTime(group.occurredAt)}</td>
                    <td>{group.count.toLocaleString()}</td>
                    <td>{moneyMinor(group.amountPerOrderMinor)}</td>
                    <td>{moneyMinor(group.totalMinor)}</td>
                    <td>
                      {group.claimedPendingCount
                        ? `${group.claimedPendingCount.toLocaleString()} · ${moneyMinor(group.claimedPendingTotalMinor)}`
                        : '—'}
                    </td>
                    <td>
                      {group.claimedFailedCount
                        ? `${group.claimedFailedCount.toLocaleString()} · ${moneyMinor(group.claimedFailedTotalMinor)}`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <SectionCard
        title="Create settlement"
        description="Select a batch above, choose how many of its available (unclaimed) orders to settle, and record where the funding came from."
      >
        {!canCreate ? (
          <p className="muted">
            You can view settlements. Creating one requires the vendor.external-orders.manage
            permission.
          </p>
        ) : (
          <>
            <div className="filter-bar">
              <label>
                Quantity to settle
                <input
                  aria-label="Quantity to settle"
                  inputMode="numeric"
                  value={quantity}
                  disabled={!selected}
                  onChange={(event) => setQuantity(event.target.value)}
                  placeholder={selected ? String(selected.count) : 'Select a batch'}
                />
              </label>
              <label>
                Funding reference (required)
                <input
                  aria-label="Funding reference"
                  value={fundingReference}
                  onChange={(event) => setFundingReference(event.target.value)}
                  placeholder="e.g. partner bank transfer reference"
                />
              </label>
            </div>
            {selected && !quantityValid ? (
              <p className="form-error">
                Quantity must be between 1 and {selected.count.toLocaleString()} available orders in
                this batch (claimed pending/failed orders are settled by retrying their settlement,
                not by a new one).
              </p>
            ) : null}
            <div className="metric-grid">
              <Metric
                label="Preview total (server confirms)"
                value={previewTotalMinor ? moneyMinor(previewTotalMinor) : '—'}
                note={
                  selected && quantityValid
                    ? `${(parsedQuantity ?? 0).toLocaleString()} × ${moneyMinor(selected.amountPerOrderMinor)} into the vendor settlement wallet`
                    : 'Select a batch and quantity'
                }
              />
            </div>
            <div className="inline-actions">
              <button
                className="button primary"
                type="button"
                disabled={!formValid}
                onClick={() => {
                  setError('');
                  setConfirming(true);
                }}
              >
                {isSuperAdmin ? 'Create settlement' : 'Create settlement (dual control)'}
              </button>
            </div>
          </>
        )}
      </SectionCard>

      <h2 className="section-title">Settlement history</h2>
      {settlements.loading ? (
        <LoadingState />
      ) : settlements.error ? (
        <ErrorState error={settlements.error} retry={settlements.reload} />
      ) : !settlementRows.length ? (
        <EmptyState
          title="No settlements yet"
          description="External partner settlements for the selected vendor and partner will appear here."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="External settlements">
            <thead>
              <tr>
                <th>Settlement</th>
                <th>Partner</th>
                <th>Vendor</th>
                <th>Batch</th>
                <th>Orders</th>
                <th>Total</th>
                <th>Funding reference</th>
                <th>Status</th>
                <th>Order date</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {settlementRows.map((row) => {
                const status = String(row.status ?? '').toUpperCase();
                return (
                  <tr key={settlementIdOf(row)}>
                    <td>
                      <code>{settlementIdOf(row).slice(0, 8)}</code>
                    </td>
                    <td>
                      {scalar(
                        row.partnerName ?? nestedName(row, 'partner', 'name') ?? row.partnerId,
                      )}
                    </td>
                    <td>
                      {scalar(
                        row.vendorName ??
                          nestedName(row, 'vendor', 'businessName', 'name') ??
                          row.vendorId,
                      )}
                    </td>
                    <td>
                      <code>{batchIdOf(row).slice(0, 8)}</code>
                    </td>
                    <td>{num(row.quantity ?? row.count ?? row.orderCount).toLocaleString()}</td>
                    <td>
                      {moneyMinor(num(row.totalMinor ?? row.totalAmountMinor ?? row.amountMinor))}
                    </td>
                    <td>{scalar(row.fundingReference)}</td>
                    <td>
                      <StatusBadge value={status || '—'} />
                    </td>
                    <td>{formatLagosDateTime(row.batchOccurredAt ?? row.occurredAt)}</td>
                    <td>{formatMaybeDate(row.createdAt)}</td>
                    <td>
                      {canCreate && canRetrySettlement(status) ? (
                        <button
                          className="text-link"
                          type="button"
                          onClick={() => {
                            setError('');
                            setRetryId(settlementIdOf(row));
                            setRetryStatus(status);
                          }}
                        >
                          Retry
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

      {confirming && selected ? (
        <ReasonModal
          title={
            isSuperAdmin
              ? 'Create external settlement'
              : 'Create external settlement — dual control'
          }
          description={`Settle ${(parsedQuantity ?? 0).toLocaleString()} orders (${moneyMinor(previewTotalMinor)} preview; server computes the final total) from batch ${selected.batchId.slice(0, 8)} into the vendor settlement wallet, funded by ${fundingReference.trim()}.${isSuperAdmin ? ' As super admin this executes directly after MFA verification.' : ' This is a critical operation: after you submit, two independent approvals are required, then submit again with the identical payload — including the exact same business reason text below — to execute.'}`}
          confirmLabel={isSuperAdmin ? 'Execute settlement' : 'Submit for dual approval / execute'}
          error={error}
          onClose={() => setConfirming(false)}
          onSubmit={async (reason) => {
            try {
              const outcome = await executeCriticalOperation({
                platformKey: VENDOR_PLATFORM,
                operation: 'external-settlement-create',
                reason,
                payload: {
                  vendorId: selected.vendorId,
                  partnerId: selected.partnerId,
                  batchId: selected.batchId,
                  quantity: parsedQuantity,
                  fundingReference: fundingReference.trim(),
                  reason,
                },
                requesterId: auth.session?.user.id,
                superAdminBypass: isSuperAdmin,
              });
              setConfirming(false);
              setMessage(
                outcome.status === 'requested'
                  ? criticalRequestMessage('external-settlement-create')
                  : 'External settlement executed. Check history for its final status.',
              );
              if (outcome.status === 'executed') {
                setSelectedBatchId('');
                setQuantity('');
                setFundingReference('');
              }
              await reloadAll();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Settlement failed');
            }
          }}
        />
      ) : null}

      {retryId ? (
        <ReasonModal
          title={`Retry ${retryStatus === 'FAILED' ? 'failed' : 'pending'} settlement${isSuperAdmin ? '' : ' — dual control'}`}
          description={`Re-attempt settlement ${retryId.slice(0, 8)} with its original idempotency key. ${
            retryStatus === 'FAILED'
              ? 'The credit was definitively rejected; its orders stay claimed by this settlement until a retry completes it — they cannot be settled by a new settlement.'
              : 'A pending settlement means the credit outcome was unknown — retry reconciles it, it never creates a second credit.'
          }${isSuperAdmin ? ' As super admin this executes directly after MFA verification.' : ' Retry is a critical operation: two independent approvals are required, then submit again with the identical payload — including the exact same business reason text — to execute.'}`}
          confirmLabel={isSuperAdmin ? 'Execute retry' : 'Submit for dual approval / execute'}
          error={error}
          onClose={() => setRetryId('')}
          onSubmit={async (reason) => {
            try {
              const outcome = await executeCriticalOperation({
                platformKey: VENDOR_PLATFORM,
                operation: 'external-settlement-retry',
                reason,
                payload: { settlementId: retryId, reason },
                requesterId: auth.session?.user.id,
                superAdminBypass: isSuperAdmin,
              });
              setRetryId('');
              setMessage(
                outcome.status === 'requested'
                  ? criticalRequestMessage('external-settlement-retry')
                  : 'Settlement retry executed. Check history for its final status.',
              );
              await reloadAll();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Retry failed');
            }
          }}
        />
      ) : null}
    </Page>
  );
}
