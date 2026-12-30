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
import { formatMoney } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';

const VENDOR_PLATFORM = 'vendor';
const ORDER_PLATFORM = 'pepsa-order';

export const moneyMinor = (minor: number) => formatMoney(minor / 100);

/** Parse a naira amount typed by an admin ("1,250.50") into minor units. */
export function parseNairaToMinor(input: string): number | null {
  const cleaned = input.replace(/[,\s₦]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const minor = Math.round(Number(cleaned) * 100);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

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

/** Human settled state for a generation batch, from status and/or counts. */
export function batchSettledLabel(row: JsonRecord): string {
  const status = String(row.status ?? '').toUpperCase();
  const count = batchCount(row);
  const settled = batchSettledCount(row);
  if (status === 'VOID' || status === 'VOIDED') return 'Void';
  if (status === 'SETTLED' || (count > 0 && settled >= count))
    return count ? `Settled (${settled || count}/${count})` : 'Settled';
  if (status === 'PARTIALLY_SETTLED' || settled > 0)
    return count ? `Partially settled (${settled}/${count})` : 'Partially settled';
  return count ? `Unsettled (0/${count})` : 'Unsettled';
}

export interface UnsettledBatchGroup {
  batchId: string;
  vendorId: string;
  vendorName?: string;
  partnerId: string;
  partnerName?: string;
  count: number;
  amountPerOrderMinor: number;
  totalMinor: number;
  occurredAt?: string;
}

/** Group unsettled external orders by generation batch for settlement selection. */
export function groupUnsettledOrders(orders: JsonRecord[]): UnsettledBatchGroup[] {
  const groups = new Map<string, UnsettledBatchGroup>();
  for (const order of orders) {
    if (order.settled === true || order.settlementStatus === 'SETTLED') continue;
    const batchId = batchIdOf(order);
    const amount = num(order.amountMinor ?? order.amountPerOrderMinor);
    const existing = groups.get(batchId);
    if (existing) {
      existing.count += 1;
      existing.totalMinor += amount;
    } else {
      groups.set(batchId, {
        batchId,
        vendorId: vendorIdOf(order),
        vendorName:
          pickString(order, 'vendorName') ?? nestedName(order, 'vendor', 'businessName', 'name'),
        partnerId: partnerIdOf(order),
        partnerName: pickString(order, 'partnerName') ?? nestedName(order, 'partner', 'name'),
        count: 1,
        amountPerOrderMinor: amount,
        totalMinor: amount,
        occurredAt: pickString(order, 'occurredAt', 'batchOccurredAt', 'createdAt'),
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.totalMinor - a.totalMinor);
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
  const batchesQuery = useMemo(() => {
    const params = new URLSearchParams({ pageSize: '100' });
    if (vendorId) params.set('vendorId', vendorId);
    if (partnerId) params.set('partnerId', partnerId);
    return `?${params}`;
  }, [vendorId, partnerId]);
  const batches = useAsync(
    () => api.operation<unknown>(VENDOR_PLATFORM, 'external-batches-list', batchesQuery),
    [batchesQuery],
  );
  const [dispatcherId, setDispatcherId] = useState('');
  const [count, setCount] = useState('100');
  const [amount, setAmount] = useState('');
  const [referencePrefix, setReferencePrefix] = useState('');
  const [note, setNote] = useState('');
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
  const formValid =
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
                <th>Amount / order</th>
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
                  <td>{moneyMinor(batchAmountPerOrderMinor(row))}</td>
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
  const [stepUp, setStepUp] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const unsettledQuery = useMemo(() => {
    const params = new URLSearchParams({ settled: 'false', pageSize: '100' });
    if (vendorId) params.set('vendorId', vendorId);
    if (partnerId) params.set('partnerId', partnerId);
    return `?${params}`;
  }, [vendorId, partnerId]);
  const unsettled = useAsync(
    () => api.operation<unknown>(VENDOR_PLATFORM, 'external-orders-list', unsettledQuery),
    [unsettledQuery],
  );
  const settlements = useAsync(
    () =>
      api.operation<unknown>(
        VENDOR_PLATFORM,
        'external-settlement-list',
        unsettledQuery.replace('settled=false&', ''),
      ),
    [unsettledQuery],
  );

  const groups = groupUnsettledOrders(asRecords(unsettled.data));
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
      description="Settle generated external orders into the vendor settlement wallet. Settlement creation is critical: it needs a funding reference, recent MFA and two independent approvals, and the total is computed server-side from the claimed orders."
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

      <h2 className="section-title">Unsettled orders by batch</h2>
      {unsettled.loading ? (
        <LoadingState />
      ) : unsettled.error ? (
        <ErrorState error={unsettled.error} retry={unsettled.reload} />
      ) : !groups.length ? (
        <EmptyState
          title="Nothing unsettled"
          description="No unsettled external orders match the selected vendor and partner."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="Unsettled external order batches">
            <thead>
              <tr>
                <th />
                <th>Batch</th>
                <th>Partner</th>
                <th>Vendor</th>
                <th>Order date</th>
                <th>Unsettled orders</th>
                <th>Amount / order</th>
                <th>Unsettled total</th>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SectionCard
        title="Create settlement"
        description="Select a batch above, choose how many of its unsettled orders to settle, and record where the funding came from."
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
                Quantity must be between 1 and {selected.count.toLocaleString()} unsettled orders in
                this batch.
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
                Create settlement (dual control)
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
                      {canCreate && status === 'PENDING' ? (
                        <button
                          className="text-link"
                          type="button"
                          onClick={() => {
                            setError('');
                            setRetryId(settlementIdOf(row));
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
          title="Create external settlement — dual control"
          description={`Settle ${(parsedQuantity ?? 0).toLocaleString()} orders (${moneyMinor(previewTotalMinor)} preview; server computes the final total) from batch ${selected.batchId.slice(0, 8)} into the vendor settlement wallet, funded by ${fundingReference.trim()}. This is a critical operation: after you submit, two independent approvals are required, then submit again with the identical payload — including the exact same business reason text below — to execute.`}
          confirmLabel="Submit for dual approval / execute"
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
          title="Retry pending settlement — dual control"
          description={`Re-attempt settlement ${retryId.slice(0, 8)} with its original idempotency key. A pending settlement means the credit outcome was unknown — retry reconciles it, it never creates a second credit. Retry is a critical operation: two independent approvals are required, then submit again with the identical payload — including the exact same business reason text — to execute.`}
          confirmLabel="Submit for dual approval / execute"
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
