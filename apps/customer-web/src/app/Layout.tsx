import { Suspense, lazy } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { formatDate } from '@lendflow/ui';
import { useAuth } from '../auth/AuthProvider';
import { useMe } from '../api/endpoints';
import { t } from '../shared/text';

const DevPanel = lazy(() => import('../dev/DevPanel'));
const MOCK_API = import.meta.env.VITE_API_MOCK !== 'off';

/**
 * The mock plays apps B and C, so its panel keeps the bank-staff actions. Against the real
 * services those actions belong to the banker workbench, so there is no panel.
 */
function TestPanel() {
  if (!MOCK_API) return null;
  return (
    <Suspense fallback={null}>
      <DevPanel />
    </Suspense>
  );
}

function Logo() {
  return (
    <Link to="/"className="brand">
      <span className="brand-mark" aria-hidden="true">L</span>
      <span className="brand-name">{t('BRAND')}</span><span className="lf-sr-only">{t('BRAND_HOME')}</span>
    </Link>
  );
}

function SkipLink() {
  return <a className="skip-link" href="#main">{t('SKIP_TO_CONTENT')}</a>;
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container lf-row-between">
        <span>{t('FOOTER_RIGHTS')}</span>
        <span className="lf-row">
          <a href="#terms">{t('FOOTER_TERMS')}</a>
          <a href="#privacy">{t('FOOTER_PRIVACY')}</a>
          <a href="#help">{t('FOOTER_HELP')}</a>
        </span>
      </div>
    </footer>
  );
}

export function PublicShell() {
  const { status } = useAuth();
  return (
    <div className="shell">
      <SkipLink />
      <header className="site-header">
        <div className="container header-row">
          <Logo />
          <nav aria-label={t('NAV_ACCOUNT')} className="lf-row">
            {status === 'signedIn' ? (
              <Link className="lf-btn lf-btn-primary" to="/app">{t('NAV_MY_ACCOUNT')}</Link>
            ) : (
              <>
                <Link className="lf-btn lf-btn-ghost" to="/sign-in" data-testid="nav-sign-in">{t('NAV_SIGN_IN')}</Link>
                <Link className="lf-btn lf-btn-primary" to="/register" data-testid="nav-register">{t('NAV_REGISTER')}</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="site-main">
        <Outlet />
      </main>
      <Footer />
      <TestPanel />
    </div>
  );
}

export function AppShell() {
  const { signOut } = useAuth();
  const nav = useNavigate();
  const me = useMe();
  const unread = me.data?.unreadNotifications ?? 0;
  return (
    <div className="shell">
      <SkipLink />
      <header className="site-header">
        <div className="container header-row">
          <Logo />
          <nav aria-label={t('NAV_MAIN')} className="main-nav">
            <NavLink to="/app/requests" data-testid="nav-requests">{t('NAV_REQUESTS')}</NavLink>
            <NavLink to="/app" end>{t('NAV_OVERVIEW')}</NavLink>
            <NavLink to="/app/loans">{t('NAV_LOANS')}</NavLink>
            <NavLink to="/app/notifications" data-testid="nav-notifications">
              {t('NAV_NOTIFICATIONS')}
              {unread > 0 && (
                <span className="count" aria-label={t('UNREAD_LABEL', { count: unread })}>{unread}</span>
              )}
            </NavLink>
            <NavLink to="/app/profile">{t('NAV_PROFILE')}</NavLink>
          </nav>
          <div className="lf-row">
            {me.data && (
              <span className="user-chip" data-testid="user-chip" title={me.data.phone}>
                {me.data.fullName ?? me.data.phone}
              </span>
            )}
            <button type="button" className="lf-btn lf-btn-ghost lf-btn-sm" data-testid="sign-out" onClick={async () => { await signOut(); nav('/sign-in'); }}>
              {t('SIGN_OUT')}
            </button>
          </div>
        </div>
        {me.data && (
          <div className="env-bar" role="note">
            <div className="container">
              {t('ENV_BAR')} <strong data-testid="business-date">{formatDate(me.data.businessDate)}</strong>
            </div>
          </div>
        )}
      </header>
      <main id="main" tabIndex={-1} className="site-main">
        <div className="container">
          <Outlet />
        </div>
      </main>
      <Footer />
      <TestPanel />
    </div>
  );
}
