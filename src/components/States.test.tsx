import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary, StatusBadge } from './States.js';

function Boom(): never {
  throw new Error('Cannot read properties of undefined');
}

describe('ErrorBoundary', () => {
  afterEach(() => cleanup());

  it('contains a render error instead of blanking the app, and recovers on navigation', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary resetKey="/p/customer/customers/1">
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be displayed/);
    // Navigating back to the directory (resetKey change) clears the error.
    rerender(
      <ErrorBoundary resetKey="/p/customer/customers">
        <p>Customer directory</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('Customer directory')).toBeInTheDocument();
  });

  it('StatusBadge tolerates null/undefined values', () => {
    render(
      <>
        <StatusBadge value={null} />
        <StatusBadge value={undefined} />
        <StatusBadge value="PENDING" />
      </>,
    );
    expect(screen.getAllByText('unknown')).toHaveLength(2);
    expect(screen.getByText('PENDING')).toBeInTheDocument();
  });
});
