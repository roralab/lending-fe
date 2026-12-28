import { useState } from 'react';
import { Link } from 'react-router';
import {
  Alert, Button, Card, EmptyState, Field, Modal, PageHeader, Spinner, TextInput, Textarea,
  formatDate, formatVND,
} from '@lendflow/ui';
import { Api, useAction, useContracts, useHealth, usePledges } from '../../api/endpoints';
import { useAuth } from '../../auth/AuthProvider';
import type { CollateralView } from '../../api/types';
import { TEXT } from '../../shared/labels';
import { CollateralStatusBadge, RefusalAlert } from '../../shared/views';

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/**
 * Security over collateral, which is also maker-checker: one person records the registration, a
 * different one confirms it, and only then can a secured loan be paid out. The release at the end
 * is the other half of the same job.
 */
export function PledgesPage() {
  const { user, has } = useAuth();
  const isMaker = has('ops_maker', 'admin');
  const isChecker = has('ops_checker', 'admin');
  const pledges = usePledges();
  const health = useHealth();
  const settled = useContracts('SETTLED');
  const closed = useContracts('CLOSED');

  const [registering, setRegistering] = useState<CollateralView | null>(null);
  const [confirming, setConfirming] = useState<CollateralView | null>(null);
  const [releasing, setReleasing] = useState<{ contractNo: string } | null>(null);
  const [registrationNo, setRegistrationNo] = useState('');
  const [registeredOn, setRegisteredOn] = useState('');
  const [note, setNote] = useState('');
  const [key, setKey] = useState(newKey);

  const close = () => {
    setRegistering(null); setConfirming(null); setReleasing(null);
    setRegistrationNo(''); setNote(''); setKey(newKey());
    register.reset(); confirm.reset(); release.reset();
  };

  const register = useAction(
    (body: { contractNo: string; registrationNo: string; registeredOn: string; note: string }, idempotencyKey) =>
      Api.registerPledge(body.contractNo, { registrationNo: body.registrationNo, registeredOn: body.registeredOn, note: body.note || null }, idempotencyKey),
    close,
  );
  const confirm = useAction(
    (body: { collateralId: string }, idempotencyKey) => Api.confirmPledge(body.collateralId, idempotencyKey),
    close,
  );
  const release = useAction(
    (body: { contractNo: string }, idempotencyKey) => Api.releaseCollateral(body.contractNo, idempotencyKey),
    close,
  );

  const today = health.data?.businessDate ?? '';
  const rows = pledges.data ?? [];
  // A finished secured loan still holding its security. One already released is shown as done.
  const finishedSecured = [...(settled.data ?? []), ...(closed.data ?? [])].filter((k) => k.product === 'SL');
  const stillHeld = finishedSecured.filter((k) => k.collateralStatus !== 'RELEASED').length;
  const error = register.error ?? confirm.error ?? release.error ?? pledges.error;

  return (
    <div className="lf-stack">
      <PageHeader
        title="Collateral"
        subtitle="Register the security, have somebody else confirm it, and release it once the loan is over."
      />

      {error && <RefusalAlert error={error} testId="collateral-error" />}

      <Card title="Waiting for registration or confirmation" flush>
        {pledges.isLoading ? (
          <div style={{ padding: 24 }}><Spinner /></div>
        ) : rows.length === 0 ? (
          <div style={{ padding: '0 24px 20px' }} data-testid="pledges-empty">
            <EmptyState title={TEXT.queueClear}>No secured loan is waiting for its security.</EmptyState>
          </div>
        ) : (
          <div className="lf-table-wrap">
            <table className="lf-table" data-testid="pledges-table">
              <thead>
                <tr>
                  <th>Collateral</th><th>Type</th><th className="num">Appraised</th><th className="num">Allows</th>
                  <th>Valid until</th><th>Registration</th><th>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const mine = !!user && c.maker === user.username;
                  return (
                    <tr key={c.collateralId} data-testid={`pledge-${c.collateralId}`}>
                      <td className="lf-mono">
                        {c.collateralId}
                        {c.contractNo && (
                          <div className="lf-small">
                            <Link to={`/contracts/${c.contractNo}`}>{c.contractNo}</Link>
                          </div>
                        )}
                      </td>
                      <td>{c.type}</td>
                      <td className="num">{formatVND(c.value)}</td>
                      <td className="num">{formatVND(c.maxAmount)}</td>
                      <td>{c.validUntil ? formatDate(c.validUntil) : '—'}</td>
                      <td>
                        {c.registrationNo ?? <span className="lf-muted">Not recorded</span>}
                        {c.maker && <div className="lf-small lf-muted">by {c.maker}</div>}
                        {c.note && <div className="lf-small lf-muted">“{c.note}”</div>}
                      </td>
                      <td><CollateralStatusBadge status={c.status} /></td>
                      <td>
                        {c.status === 'APPRAISED' && (
                          isMaker ? (
                            <Button
                              size="sm"
                              data-testid={`register-${c.collateralId}`}
                              onClick={() => { setRegistering(c); setRegisteredOn(today); setKey(newKey()); }}
                            >
                              Record the registration
                            </Button>
                          ) : <span className="lf-small lf-muted">Maker only</span>
                        )}
                        {c.status === 'PENDING_PLEDGE' && (
                          isChecker ? (
                            <Button
                              size="sm"
                              disabled={mine}
                              title={mine ? 'The person who recorded it cannot confirm it' : undefined}
                              data-testid={`confirm-${c.collateralId}`}
                              onClick={() => { setConfirming(c); setKey(newKey()); }}
                            >
                              Confirm it
                            </Button>
                          ) : <span className="lf-small lf-muted">Checker only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Loans that are over"
        subtitle={stillHeld > 0
          ? `${stillHeld} still holding security — it is released within five working days of the loan ending.`
          : 'Every finished loan has had its security released.'}
        flush
      >
        {finishedSecured.length === 0 ? (
          <p className="lf-muted" style={{ padding: '0 24px 20px' }}>No secured loan has finished yet.</p>
        ) : (
          <div className="lf-table-wrap">
            <table className="lf-table" data-testid="release-table">
              <thead><tr><th>Contract</th><th>Borrower</th><th className="num">Principal</th><th>Status</th><th /></tr></thead>
              <tbody>
                {finishedSecured.map((k) => (
                  <tr key={k.contractNo}>
                    <td><Link to={`/contracts/${k.contractNo}`}>{k.contractNo}</Link></td>
                    <td>{k.borrowerName ?? k.customerId}</td>
                    <td className="num">{formatVND(k.principal)}</td>
                    <td>{k.status === 'SETTLED' ? 'Settled early' : 'Paid off'}</td>
                    <td>
                      {k.collateralStatus === 'RELEASED' ? (
                        <CollateralStatusBadge status="RELEASED" />
                      ) : isMaker ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          data-testid={`release-${k.contractNo}`}
                          onClick={() => { setReleasing({ contractNo: k.contractNo }); setKey(newKey()); }}
                        >
                          Release the security
                        </Button>
                      ) : <span className="lf-small lf-muted">Maker only</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={!!registering}
        title="Record the registration"
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close} data-testid="register-cancel">Back</Button>
            <Button
              loading={register.isPending}
              disabled={registrationNo.trim().length < 3 || !registeredOn}
              data-testid="register-confirm"
              onClick={() => {
                if (registering) {
                  register.mutate({
                    body: {
                      contractNo: registering.contractNo ?? '',
                      registrationNo: registrationNo.trim(),
                      registeredOn,
                      note: note.trim(),
                    },
                    idempotencyKey: key,
                  });
                }
              }}
            >
              Record it
            </Button>
          </>
        }
      >
        {registering && (
          <div className="lf-stack-sm">
            <Alert tone="info" title="A second person confirms it">
              Recording it puts the collateral in <strong>PENDING_PLEDGE</strong>. Until somebody else confirms, the
              loan cannot be paid out.
            </Alert>
            <Field label="Registration number" hint="As it appears on the registry's receipt." required>
              <TextInput data-testid="registration-no" value={registrationNo} onChange={(e) => setRegistrationNo(e.target.value)} />
            </Field>
            <Field label="Registered on" required>
              <TextInput data-testid="registered-on" type="date" value={registeredOn} onChange={(e) => setRegisteredOn(e.target.value)} />
            </Field>
            <Field label="Note" hint="Optional.">
              <Textarea data-testid="register-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        )}
      </Modal>

      <Modal
        open={!!confirming}
        title="Confirm the registration"
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close} data-testid="confirm-cancel">Back</Button>
            <Button
              loading={confirm.isPending}
              data-testid="confirm-pledge"
              onClick={() => { if (confirming) confirm.mutate({ body: { collateralId: confirming.collateralId }, idempotencyKey: key }); }}
            >
              Confirm it
            </Button>
          </>
        }
      >
        {confirming && (
          <p>
            Confirming <strong>{confirming.registrationNo}</strong> on{' '}
            <strong>{confirming.collateralId}</strong>, recorded by <strong>{confirming.maker}</strong>. The loan can
            be paid out once this is done.
          </p>
        )}
      </Modal>

      <Modal
        open={!!releasing}
        title="Release the security"
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close} data-testid="release-cancel">Back</Button>
            <Button
              loading={release.isPending}
              data-testid="release-confirm"
              onClick={() => { if (releasing) release.mutate({ body: { contractNo: releasing.contractNo }, idempotencyKey: key }); }}
            >
              Release it
            </Button>
          </>
        }
      >
        {releasing && (
          <p>
            Releasing the security over <strong>{releasing.contractNo}</strong>. The bank gives up its claim and the
            customer is told. A loan still running cannot be released.
          </p>
        )}
      </Modal>
    </div>
  );
}

export default PledgesPage;
