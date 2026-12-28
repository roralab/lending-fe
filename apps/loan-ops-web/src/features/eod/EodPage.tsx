import { Alert, Card, EmptyState, PageHeader, Spinner, Timeline, formatDate } from '@lendflow/ui';
import { useEodRuns, useHealth } from '../../api/endpoints';
import { RefusalAlert, dateTime } from '../../shared/views';

/**
 * End of day is the system's own job, not a button on this desk: it runs once for every business
 * date, just after midnight in Vietnam. This screen is where operations sees what it did.
 */
export function EodPage() {
  const runs = useEodRuns();
  const health = useHealth();
  const rows = runs.data ?? [];

  return (
    <div className="lf-stack">
      <PageHeader
        title="End of day"
        subtitle="Late interest, days past due, debt groups, reminders and expiring contracts — once per business date."
      />

      <Alert tone="info" title="Who starts it">
        End of day runs by itself every night, when the business date moves to the next day. The business date
        today is <strong>{health.data ? formatDate(health.data.businessDate) : '—'}</strong>.
      </Alert>

      <Card title="What each run does">
        <ul className="lf-stack-sm" style={{ margin: 0, paddingLeft: 20 }}>
          <li>Charges late interest at 150% of the loan rate on the overdue principal, for each day it stays unpaid.</li>
          <li>Recounts the days past due from the oldest unpaid instalment and moves the debt group with them.</li>
          <li>Expires a contract nobody signed within seven days.</li>
          <li>Sends a reminder three days before an instalment falls due.</li>
        </ul>
      </Card>

      {runs.isError && <RefusalAlert error={runs.error} testId="eod-error" />}

      <Card title="Runs" flush>
        {runs.isLoading ? (
          <div style={{ padding: 24 }}><Spinner /></div>
        ) : rows.length === 0 ? (
          <div style={{ padding: '0 24px 20px' }} data-testid="eod-empty">
            <EmptyState title="Nothing has run yet">The first run appears here after midnight.</EmptyState>
          </div>
        ) : (
          <div className="lf-table-wrap">
            <table className="lf-table" data-testid="eod-table">
              <thead>
                <tr>
                  <th>Business date</th><th>Status</th><th className="num">Contracts</th>
                  <th className="num">Status changes</th><th>Started</th><th>Finished</th><th>Note</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.businessDate}-${r.startedAt}`} data-testid={`eod-${r.businessDate}`}>
                    <td>{formatDate(r.businessDate)}</td>
                    <td>{r.status}</td>
                    <td className="num">{r.contractsProcessed}</td>
                    <td className="num">{r.statusChanges}</td>
                    <td>{dateTime(r.startedAt)}</td>
                    <td>{dateTime(r.finishedAt)}</td>
                    <td className="lf-small lf-muted">{r.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {rows.length > 0 && (
        <Card title="Most recent runs">
          <Timeline
            items={rows.slice(0, 6).map((r) => ({
              title: `${formatDate(r.businessDate)} — ${r.contractsProcessed} contracts, ${r.statusChanges} status changes`,
              meta: dateTime(r.finishedAt ?? r.startedAt),
              tone: r.status === 'COMPLETED' ? 'success' : r.status === 'FAILED' ? 'danger' : 'info',
              body: r.note ?? undefined,
            }))}
          />
        </Card>
      )}
    </div>
  );
}

export default EodPage;
