import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState } from './States.js';

export type DataTableColumn<T> = {
  header: ReactNode;
  cell: (row: T) => ReactNode;
  key?: string;
};

export function DataTable<T>(props: {
  columns: DataTableColumn<T>[];
  rows: T[];
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  rowKey: (row: T) => string;
  ariaLabel?: string;
}) {
  const pageSize = props.pageSize ?? 15;
  const [page, setPage] = useState(1);
  const rows = props.rows;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));

  useEffect(() => {
    setPage(1);
  }, [rows, pageSize]);

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  if (!rows.length) {
    return (
      <EmptyState
        title={props.emptyTitle ?? 'No records'}
        description={props.emptyDescription ?? 'Nothing to show in this table yet.'}
      />
    );
  }

  const start = (page - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);

  return (
    <>
      <div className="table-panel">
        <table aria-label={props.ariaLabel}>
          <thead>
            <tr>
              {props.columns.map((column, index) => (
                <th key={column.key ?? String(index)}>{column.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr key={props.rowKey(row)}>
                {props.columns.map((column, index) => (
                  <td key={column.key ?? String(index)}>{column.cell(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > pageSize ? (
        <div className="pagination">
          <button
            className="button secondary"
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            Previous
          </button>
          <span>
            Page {page} of {pageCount} · {rows.length} rows
          </span>
          <button
            className="button secondary"
            type="button"
            disabled={page >= pageCount}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </button>
        </div>
      ) : null}
    </>
  );
}