import { useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { asRecords, formatMaybeDate, pickString } from '../components/OpsUi.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { api } from '../core/api.js';
import { criticalRequestMessage, executeCriticalOperation } from '../core/criticalOperation.js';
import { useAsync } from '../core/useAsync.js';
import { Link, useParams } from 'react-router-dom';
import { AnalyticsCard, BarChart, DonutChart } from '../components/Analytics.js';

const PLATFORM = 'rider';

export function RiderOverviewPage() {
  const auth = useAuth();
  const applications = useAsync(
    () => auth.can('rider.applications.read') ? api.operation<unknown>(PLATFORM, 'applications-list') : Promise.resolve([]),
    [auth.session?.user.id],
  );
  const provisioning = useAsync(
    () => auth.can('rider.provisioning.read') ? api.operation<unknown>(PLATFORM, 'wallet-provisioning-list') : Promise.resolve([]),
    [auth.session?.user.id],
  );
  const applicationRows = asRecords(applications.data);
  const provisioningRows = asRecords(provisioning.data);
  const applicationCounts = applicationRows.reduce<Record<string, number>>((counts, row) => {
    const status = pickString(row, 'status') ?? 'UNKNOWN';
    counts[status] = (counts[status] ?? 0) + 1;
    return counts;
  }, {});
  const failedJobs = provisioningRows.filter((row) => String(row.status).toUpperCase().includes('FAIL')).length;
  const pendingJobs = provisioningRows.filter((row) => String(row.status).toUpperCase().includes('PENDING')).length;
  const error = applications.error || provisioning.error;
  return <Page eyebrow="Rider" title="Rider operations overview" description="Application intake and wallet provisioning posture for the dispatch network.">
    {applications.loading || provisioning.loading ? <LoadingState /> : error ? <ErrorState error={error} retry={() => { void applications.reload(); void provisioning.reload(); }} /> : <>
      <div className="metric-grid">
        <article className="metric"><span>Applications</span><strong>{applicationRows.length}</strong><small>Visible intake records</small></article>
        <article className="metric"><span>Provisioning jobs</span><strong>{provisioningRows.length}</strong><small>Wallet workflow records</small></article>
        <article className="metric"><span>Pending jobs</span><strong>{pendingJobs}</strong><small>Awaiting completion</small></article>
        <article className="metric"><span>Failed jobs</span><strong>{failedJobs}</strong><small>Require operator attention</small></article>
      </div>
      <div className="analytics-grid">
        <AnalyticsCard title="Application pipeline" description="Current intake states">
          <DonutChart centerLabel="applications" centerValue={applicationRows.length} data={Object.entries(applicationCounts).map(([label, value]) => ({ label: label.replaceAll('_', ' '), value }))} />
        </AnalyticsCard>
        <AnalyticsCard title="Provisioning workload" description="Wallet job posture">
          <BarChart data={[{ label: 'Total jobs', value: provisioningRows.length }, { label: 'Pending', value: pendingJobs, color: '#d59b31' }, { label: 'Failed', value: failedJobs }]} />
        </AnalyticsCard>
      </div>
    </>}
  </Page>;
}

function Controls({ onStepUp }: { onStepUp: () => void }) {
  return <button className="button secondary" onClick={onStepUp}>Verify MFA</button>;
}

export function RiderWalletProvisioningPage() {
  const auth = useAuth();
  const list = useAsync(() => api.operation<unknown>(PLATFORM, 'wallet-provisioning-list'), []);
  const [stepUp, setStepUp] = useState(false);
  const [message, setMessage] = useState('');
  const rows = asRecords(list.data);
  const reconcile = async (jobId: string, action: 'RETRY' | 'LINK_VERIFIED') => {
    const reason = window.prompt('Operational reason for this reconciliation');
    if (!reason?.trim()) return;
    const outcome = await executeCriticalOperation({ platformKey: PLATFORM, operation: 'wallet-provisioning-reconcile', reason, payload: { jobId, action }, requesterId: auth.session?.user.id });
    setMessage(outcome.status === 'requested' ? criticalRequestMessage('wallet-provisioning-reconcile') : 'Wallet reconciliation completed.');
    if (outcome.status === 'executed') await list.reload();
  };
  return <Page eyebrow="Rider" title="Wallet provisioning" description="Review durable rider wallet jobs and safely reconcile known failures or operator-verified links." action={<Controls onStepUp={() => setStepUp(true)} />}>
    {message ? <p className="banner success">{message}</p> : null}
    {list.loading ? <LoadingState /> : list.error ? <ErrorState error={list.error} retry={list.reload} /> : !rows.length ? <EmptyState title="No provisioning exceptions" description="The rider wallet queue is clear." /> : <div className="table-panel"><table><thead><tr><th>Rider</th><th>Status</th><th>Attempts</th><th>Updated</th><th /></tr></thead><tbody>{rows.map((row) => { const id = pickString(row, 'id') ?? ''; return <tr key={id}><td>{pickString(row, 'riderId', 'rider_id') ?? '—'}</td><td><StatusBadge value={pickString(row, 'status') ?? 'unknown'} /></td><td>{String(row.attempts ?? '—')}</td><td>{formatMaybeDate(row.updatedAt ?? row.updated_at)}</td><td><div className="inline-actions"><button className="text-link" disabled={!auth.can('rider.provisioning.manage')} onClick={() => void reconcile(id, 'RETRY')}>Retry</button></div></td></tr>; })}</tbody></table></div>}
    {stepUp ? <StepUpDialog close={() => setStepUp(false)} /> : null}
  </Page>;
}

export function RiderInsuranceClaimsPage() {
  const auth = useAuth();
  const list = useAsync(() => api.operation<unknown>(PLATFORM, 'insurance-claims-list'), []);
  const [stepUp, setStepUp] = useState(false);
  const [message, setMessage] = useState('');
  const rows = asRecords(list.data);
  const review = async (claimId: string, decision: 'APPROVED' | 'REJECTED') => {
    const reason = window.prompt(`Reason for ${decision.toLowerCase()} decision`);
    if (!reason?.trim()) return;
    const outcome = await executeCriticalOperation({ platformKey: PLATFORM, operation: 'insurance-claim-review', reason, payload: { claimId, decision, reason }, requesterId: auth.session?.user.id });
    setMessage(outcome.status === 'requested' ? criticalRequestMessage('insurance-claim-review') : 'Claim review completed. No payout was initiated.');
    if (outcome.status === 'executed') await list.reload();
  };
  return <Page eyebrow="Rider" title="Insurance claims" description="Govern append-only rider claim requests. Approval records a review decision only and never initiates payout." action={<Controls onStepUp={() => setStepUp(true)} />}>
    {message ? <p className="banner success">{message}</p> : null}
    {list.loading ? <LoadingState /> : list.error ? <ErrorState error={list.error} retry={list.reload} /> : !rows.length ? <EmptyState title="No insurance claims" description="No rider claims await review." /> : <div className="table-panel"><table><thead><tr><th>Rider</th><th>Reason</th><th>Status</th><th>Submitted</th><th /></tr></thead><tbody>{rows.map((row) => { const id = pickString(row, 'id') ?? ''; const rider = row.rider && typeof row.rider === 'object' ? row.rider as Record<string, unknown> : {}; return <tr key={id}><td>{pickString(rider, 'name') ?? pickString(row, 'riderId') ?? '—'}</td><td>{pickString(row, 'reason') ?? '—'}</td><td><StatusBadge value={pickString(row, 'status') ?? 'unknown'} /></td><td>{formatMaybeDate(row.createdAt ?? row.created_at)}</td><td><div className="inline-actions"><button className="text-link" disabled={!auth.can('rider.insurance.manage')} onClick={() => void review(id, 'APPROVED')}>Approve</button><button className="text-link" disabled={!auth.can('rider.insurance.manage')} onClick={() => void review(id, 'REJECTED')}>Reject</button></div></td></tr>; })}</tbody></table></div>}
    {stepUp ? <StepUpDialog close={() => setStepUp(false)} /> : null}
  </Page>;
}

export function RiderApplicationsPage() {
  const [search, setSearch] = useState('');
  const list = useAsync(() => api.operation<unknown>(PLATFORM, 'applications-list', search ? `?search=${encodeURIComponent(search)}` : ''), [search]);
  const rows = asRecords(list.data);
  return <Page eyebrow="Rider intake" title="Rider applications" description="Review public applicants and connect suitable candidates to an available vendor.">
    <div className="filter-bar"><label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, phone, or reference"/></label></div>
    {list.loading ? <LoadingState/> : list.error ? <ErrorState error={list.error} retry={list.reload}/> : !rows.length ? <EmptyState title="No rider applications" description="New public applications will appear here."/> : <div className="table-panel"><table><thead><tr><th>Applicant</th><th>Phone</th><th>Preferred vehicle</th><th>Status</th><th>Submitted</th><th/></tr></thead><tbody>{rows.map((row) => { const id = pickString(row, 'id') ?? ''; return <tr key={id}><td><strong>{pickString(row, 'fullName') ?? 'Unnamed applicant'}</strong><br/><small>{pickString(row, 'reference')}</small></td><td>{pickString(row, 'phone') ?? '—'}</td><td>{pickString(row, 'preferredVehicle')?.replaceAll('_', ' ') ?? 'No preference'}</td><td><StatusBadge value={pickString(row, 'status') ?? 'unknown'}/></td><td>{formatMaybeDate(row.createdAt)}</td><td><Link className="text-link" to={`/p/rider/applications/${id}`}>Review</Link></td></tr>; })}</tbody></table></div>}
  </Page>;
}

export function RiderApplicationDetailPage() {
  const auth = useAuth();
  const { applicationId = '' } = useParams();
  const detail = useAsync(() => api.operation<Record<string, unknown>>(PLATFORM, 'application-get', `?applicationId=${encodeURIComponent(applicationId)}`), [applicationId]);
  const [vendorId, setVendorId] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const vendors = detail.data && Array.isArray(detail.data.vendorSuggestions) ? detail.data.vendorSuggestions as Array<Record<string, unknown>> : [];
  const review = async (decision: 'IN_REVIEW' | 'REJECTED' | 'ASSIGNED') => {
    await api.mutate(PLATFORM, 'application-review', note, { applicationId, decision, note, ...(decision === 'ASSIGNED' ? { vendorId } : {}), actorId: auth.session?.user.id });
    setMessage('Application review saved.');
    await detail.reload();
  };
  return <Page eyebrow="Rider application" title={pickString(detail.data ?? {}, 'fullName') ?? 'Applicant review'} description="Restricted identity summary and vendor placement decision.">
    {message ? <p className="banner success">{message}</p> : null}
    {detail.loading ? <LoadingState/> : detail.error ? <ErrorState error={detail.error} retry={detail.reload}/> : detail.data ? <><div className="detail-grid"><article className="panel"><h2>Applicant</h2><dl><dt>Reference</dt><dd>{pickString(detail.data, 'reference')}</dd><dt>Phone</dt><dd>{pickString(detail.data, 'phone')}</dd><dt>Email</dt><dd>{pickString(detail.data, 'email') ?? 'Not provided'}</dd><dt>Date of birth</dt><dd>{formatMaybeDate(detail.data.dateOfBirth)}</dd><dt>Gender</dt><dd>{pickString(detail.data, 'gender')}</dd><dt>NIN</dt><dd>{pickString(detail.data, 'ninMasked')}</dd><dt>Address</dt><dd>{pickString(detail.data, 'residentialAddress')}</dd><dt>Status</dt><dd><StatusBadge value={pickString(detail.data, 'status') ?? 'unknown'}/></dd></dl></article><article className="panel"><h2>Review decision</h2><label>Vendor<select value={vendorId} onChange={(event) => setVendorId(event.target.value)}><option value="">Select an available vendor</option>{vendors.map((vendor) => <option key={String(vendor.id)} value={String(vendor.id)}>{String(vendor.name)}</option>)}</select></label><label>Review note<textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Explain the decision"/></label><div className="inline-actions"><button className="button secondary" disabled={note.trim().length < 5} onClick={() => void review('IN_REVIEW')}>Mark in review</button><button className="button secondary" disabled={note.trim().length < 5} onClick={() => void review('REJECTED')}>Reject</button><button className="button primary" disabled={!vendorId || note.trim().length < 5} onClick={() => void review('ASSIGNED')}>Assign vendor</button></div></article></div></> : null}
  </Page>;
}
