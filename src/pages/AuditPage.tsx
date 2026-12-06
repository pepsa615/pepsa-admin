import { Page } from '../components/Page.js';
import { ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { EmptyTable, TableToolbar } from '../components/ui.js';
import { api } from '../core/api.js';
import { formatDate, titleCase } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';
import { useState, type FormEvent } from 'react';

export function AuditPage() {
  const [filters, setFilters] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('pepsa-admin-audit-filter') ?? '{}') as Record<
        string,
        string
      >;
    } catch {
      return {};
    }
  });
  const audit = useAsync(() => api.audit(filters), [JSON.stringify(filters)]);
  const [integrity, setIntegrity] = useState('');
  const [verifying, setVerifying] = useState(false);
  const filterCount = Object.keys(filters).length;

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(event.currentTarget)].filter(([, value]) => String(value)),
    );
    const next = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, String(value)]),
    );
    localStorage.setItem('pepsa-admin-audit-filter', JSON.stringify(next));
    setFilters(next);
  };

  const clearFilters = () => {
    localStorage.removeItem('pepsa-admin-audit-filter');
    setFilters({});
  };

  const exportCsv = async () => {
    const result = await api.exportAudit(filters);
    const url = URL.createObjectURL(new Blob([result.content], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = result.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const verifyChain = async () => {
    setVerifying(true);
    try {
      const result = await api.verifyAudit();
      setIntegrity(
        result.valid
          ? `Chain verified · ${result.events ?? 0} events checked`
          : `Integrity failure at event ${result.failedAt}`,
      );
    } finally {
      setVerifying(false);
    }
  };

  const rows = audit.data ?? [];

  return (
    <Page
      eyebrow="Security · Evidence"
      title="Audit log"
      description="Append-only, hash-chained records of sign-ins, access changes, and operator actions. Filters are saved in this browser for repeat investigations."
      action={
        <div className="inline-actions">
          <button
            className="button secondary"
            type="button"
            disabled={verifying}
            onClick={() => void verifyChain()}
          >
            {verifying ? 'Verifying…' : 'Verify chain'}
          </button>
          <button className="button primary" type="button" onClick={() => void exportCsv()}>
            Export CSV
          </button>
        </div>
      }
    >
      {integrity ? (
        <p className={`banner ${integrity.startsWith('Chain verified') ? 'success' : 'danger'}`} role="status">
          {integrity}
        </p>
      ) : null}

      <div className="table-panel">
        <TableToolbar
          summary={
            audit.loading
              ? 'Loading…'
              : rows.length
                ? `${rows.length} event${rows.length === 1 ? '' : 's'}`
                : filterCount
                  ? 'No events match filters'
                  : 'No events yet'
          }
          actions={
            filterCount ? (
              <button className="text-link" type="button" onClick={clearFilters}>
                Clear filters
              </button>
            ) : null
          }
        >
          <form className="filter-bar" onSubmit={applyFilters}>
            <label>
              Action
              <input
                name="action"
                placeholder="Contains text…"
                defaultValue={filters.action}
              />
            </label>
            <label>
              Outcome
              <select name="outcome" defaultValue={filters.outcome ?? ''}>
                <option value="">Any outcome</option>
                <option>SUCCESS</option>
                <option>FAILURE</option>
                <option>DENIED</option>
              </select>
            </label>
            <label>
              From
              <input name="from" type="datetime-local" defaultValue={filters.from} />
            </label>
            <label>
              To
              <input name="to" type="datetime-local" defaultValue={filters.to} />
            </label>
            <button className="button secondary" type="submit">
              Apply filters
            </button>
          </form>
        </TableToolbar>

        {audit.loading ? (
          <LoadingState label="Loading audit events" />
        ) : audit.error ? (
          <ErrorState error={audit.error} retry={audit.reload} />
        ) : (
          <table aria-label="Audit events">
            <thead>
              <tr>
                <th>Action</th>
                <th>Actor</th>
                <th>Platform</th>
                <th>Outcome</th>
                <th>When</th>
                <th>Request</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((event) => (
                  <tr key={event.id}>
                    <td>
                      <strong>{titleCase(event.action)}</strong>
                      {event.reason ? <small>{event.reason}</small> : null}
                    </td>
                    <td>
                      {event.actor?.name ?? 'System'}
                      {event.actor?.email ? <small>{event.actor.email}</small> : null}
                    </td>
                    <td>{event.platform?.name ?? 'Control plane'}</td>
                    <td>
                      <StatusBadge value={event.outcome} />
                    </td>
                    <td>{formatDate(event.createdAt)}</td>
                    <td>
                      <code title={event.requestId}>{event.requestId.slice(0, 12)}…</code>
                    </td>
                  </tr>
                ))
              ) : (
                <EmptyTable
                  colSpan={6}
                  title={filterCount ? 'No events match these filters' : 'No audit events yet'}
                  description={
                    filterCount
                      ? 'Broaden the date range or clear filters. Exported CSV uses the same filter set.'
                      : 'Activity will appear here after sign-ins, access changes, and operator actions.'
                  }
                />
              )}
            </tbody>
          </table>
        )}
      </div>
    </Page>
  );
}