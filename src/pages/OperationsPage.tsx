import { Page } from '../components/Page.js';
import { ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { EmptyTable, TableToolbar } from '../components/ui.js';
import { api } from '../core/api.js';
import { formatDate, titleCase } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';
import { useEffect } from 'react';

interface Operation {
  id: string;
  type: string;
  status: string;
  reason: string;
  requestedAt: string;
  actor: { name: string };
  platform: { name: string };
}
export function OperationsPage() {
  const operations = useAsync(() => api.operations() as Promise<Operation[]>, []);
  useEffect(() => {
    const timer = window.setInterval(() => void operations.reload({ soft: true }), 5_000);
    return () => window.clearInterval(timer);
  }, [operations.reload]);

  const rows = operations.data ?? [];

  return (
    <Page
      eyebrow="Control plane · Activity"
      title="Operations"
      description="Long-running, idempotent mutations executed against connected platforms. This view refreshes every five seconds while open — statuses move from queued to completed or failed."
    >
      <div className="table-panel">
        <TableToolbar
          summary={
            operations.loading
              ? 'Loading…'
              : rows.length
                ? `${rows.length} operation${rows.length === 1 ? '' : 's'} · auto-refresh on`
                : 'No operations yet'
          }
        />
        {operations.loading ? (
          <LoadingState label="Loading operations" />
        ) : operations.error ? (
          <ErrorState error={operations.error} retry={operations.reload} />
        ) : (
          <table aria-label="Platform operations">
            <thead>
              <tr>
                <th>Operation</th>
                <th>Platform</th>
                <th>Requested by</th>
                <th>Status</th>
                <th>Reason</th>
                <th>Requested</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{titleCase(item.type)}</strong>
                      <small>
                        <code title={item.id}>{item.id.slice(0, 10)}…</code>
                      </small>
                    </td>
                    <td>{item.platform.name}</td>
                    <td>{item.actor.name}</td>
                    <td>
                      <StatusBadge value={item.status} />
                    </td>
                    <td>{item.reason}</td>
                    <td>{formatDate(item.requestedAt)}</td>
                  </tr>
                ))
              ) : (
                <EmptyTable
                  colSpan={6}
                  title="No operations yet"
                  description="When you run cross-platform mutations from product views, their lifecycle appears here with the business reason you supplied."
                />
              )}
            </tbody>
          </table>
        )}
      </div>
    </Page>
  );
}