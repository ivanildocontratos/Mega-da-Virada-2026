import { CheckCircle2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminView } from './components/AdminView';
import { AuthGateCard } from './components/AuthGateCard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalModal, type LegalTab } from './components/LegalModal';
import { ParticipantView } from './components/ParticipantView';
import { PoolShareModal } from './components/PoolShareModal';
import { PublicLanding } from './components/PublicLanding';
import { PublicReceiptModal } from './components/PublicReceiptModal';
import { ReceiptModal } from './components/ReceiptModal';
import { useAuth } from './hooks/useAuth';
import { useBolaoStore } from './hooks/useBolaoStore';
import type { AppView, ParticipantTab, Participation, Pool, ReceiptVerification } from './types/bolao';

function getInitialView(): AppView {
  if (typeof window === 'undefined') return 'landing';
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'admin') return 'admin';
  if (params.get('autostart') === '1' || params.get('view') === 'participant') return 'participant';
  return 'landing';
}

export default function App() {
  const authState = useAuth();
  const store = useBolaoStore({
    user: authState.user,
    authReady: authState.authReady,
    isAdmin: authState.isAdmin,
    isPrimaryAdmin: authState.isPrimaryAdmin,
  });

  const [view, setView] = useState<AppView>(getInitialView);
  const [participantInitialTab, setParticipantInitialTab] = useState<ParticipantTab>('overview');
  const [preselectedPoolId, setPreselectedPoolId] = useState<string | undefined>(undefined);
  const [inspectedReceipt, setInspectedReceipt] = useState<Participation | null>(null);
  const [inspectedPoolModal, setInspectedPoolModal] = useState<Pool | null>(null);
  const [publicVerification, setPublicVerification] = useState<ReceiptVerification | null>(null);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (store.dbError) {
      setToast(store.dbError);
    }
  }, [store.dbError]);

  const handledBolaoParamRef = useRef(false);

  useEffect(() => {
    if (handledBolaoParamRef.current || typeof window === 'undefined' || store.pools.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const bolaoKey = params.get('bolao')?.trim();
    if (!bolaoKey) return;
    const matched = store.pools.find((p) => p.slug === bolaoKey || p.id === bolaoKey);
    if (!matched) return;

    handledBolaoParamRef.current = true;
    const wantsDirectReserve = params.get('acao') === 'reservar';
    if (wantsDirectReserve && matched.status === 'Aberto') {
      setPreselectedPoolId(matched.id);
      setParticipantInitialTab('reserve');
      setView('participant');
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      setInspectedPoolModal(matched);
    }
  }, [store.pools]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('validar') ?? params.get('recibo'))?.trim();
    if (!code) return;
    let active = true;
    void store.verifyReceiptPublic(code).then((result) => {
      if (!active) return;
      if (result) {
        setPublicVerification(result);
      } else {
        notify(`Recibo ${code} não localizado na consulta pública.`);
      }
    });
    return () => {
      active = false;
    };
  }, [store.verifyReceiptPublic, notify]);

  const handleEnterParticipant = useCallback((poolId?: string, openReserve = false) => {
    setPreselectedPoolId(poolId);
    setParticipantInitialTab(openReserve ? 'reserve' : 'overview');
    setView('participant');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleEnterAdmin = useCallback(() => {
    setView('admin');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleSwitchRole = useCallback((nextView: AppView) => {
    setView(nextView);
    if (nextView === 'participant') {
      setParticipantInitialTab('overview');
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleLogout = useCallback(async () => {
    await authState.logout();
    setInspectedReceipt(null);
    setView('landing');
    notify('Sessão encerrada com segurança.');
  }, [authState, notify]);

  const handleVerifyReceiptCode = useCallback(
    async (code: string): Promise<boolean> => {
      const result = await store.verifyReceiptPublic(code);
      if (!result) return false;
      setPublicVerification(result);
      return true;
    },
    [store],
  );

  const inspectedPool = inspectedReceipt
    ? store.pools.find((p) => p.id === inspectedReceipt.poolId)
    : undefined;

  const renderContent = () => {
    if (view === 'landing') {
      return (
        <PublicLanding
          pools={store.pools}
          participations={store.participations}
          tickets={store.tickets}
          userEmail={authState.user?.email}
          onEnterParticipant={handleEnterParticipant}
          onEnterAdmin={handleEnterAdmin}
          onInspectPool={setInspectedPoolModal}
          onVerifyReceiptCode={handleVerifyReceiptCode}
          onOpenLegal={setLegalTab}
        />
      );
    }

    if (!authState.authReady) {
      return (
        <div className="min-h-screen bg-[#071A12] flex items-center justify-center p-6 text-white/80 text-sm">
          Verificando sessão...
        </div>
      );
    }

    if (view === 'participant') {
      if (!authState.user) {
        return (
          <AuthGateCard
            mode="login"
            targetArea="participant"
            googleEnabled={authState.googleEnabled}
            signingIn={authState.signingIn}
            error={authState.authError}
            notice={authState.authNotice}
            onSignIn={() => void authState.signInWithGoogle()}
            onSignInWithEmail={(email, password) => void authState.signInWithEmail(email, password)}
            onSignUpWithEmail={(email, password, fullName) =>
              void authState.signUpWithEmail(email, password, fullName)
            }
            onResetPassword={(email) => void authState.sendPasswordReset(email)}
            onBackHome={() => handleSwitchRole('landing')}
          />
        );
      }
      if (!authState.user.emailVerified) {
        return (
          <AuthGateCard
            mode="verify-email"
            targetArea="participant"
            userEmail={authState.user.email}
            googleEnabled={authState.googleEnabled}
            signingIn={authState.signingIn}
            error={authState.authError}
            notice={authState.authNotice}
            onSignIn={() => void authState.signInWithGoogle()}
            onResendVerification={() => void authState.resendVerificationEmail()}
            onRefreshVerification={() => void authState.refreshVerification()}
            onBackHome={() => handleSwitchRole('landing')}
            onLogout={() => void handleLogout()}
          />
        );
      }
      return (
        <ParticipantView
          key={`${participantInitialTab}-${preselectedPoolId ?? 'default'}-${authState.user.uid}`}
          pools={store.pools}
          participations={store.participations}
          tickets={store.tickets}
          initialTab={participantInitialTab}
          initialPoolId={preselectedPoolId}
          userName={authState.user.displayName}
          userEmail={authState.user.email}
          onSwitchRole={handleSwitchRole}
          onLogout={() => void handleLogout()}
          onOpenLegal={setLegalTab}
          onSubmitReservation={store.submitReservation}
          onInspectReceipt={setInspectedReceipt}
          onNotify={notify}
        />
      );
    }

    if (!authState.user) {
      return (
        <AuthGateCard
          mode="login"
          targetArea="admin"
          googleEnabled={authState.googleEnabled}
          signingIn={authState.signingIn}
          error={authState.authError}
          notice={authState.authNotice}
          onSignIn={() => void authState.signInWithGoogle()}
          onSignInWithEmail={(email, password) => void authState.signInWithEmail(email, password)}
          onSignUpWithEmail={(email, password, fullName) =>
            void authState.signUpWithEmail(email, password, fullName)
          }
          onResetPassword={(email) => void authState.sendPasswordReset(email)}
          onBackHome={() => handleSwitchRole('landing')}
        />
      );
    }

    if (!authState.user.emailVerified) {
      return (
        <AuthGateCard
          mode="verify-email"
          targetArea="admin"
          userEmail={authState.user.email}
          googleEnabled={authState.googleEnabled}
          signingIn={authState.signingIn}
          error={authState.authError}
          notice={authState.authNotice}
          onSignIn={() => void authState.signInWithGoogle()}
          onResendVerification={() => void authState.resendVerificationEmail()}
          onRefreshVerification={() => void authState.refreshVerification()}
          onBackHome={() => handleSwitchRole('landing')}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (!authState.isAdmin) {
      return (
        <AuthGateCard
          mode="forbidden"
          targetArea="admin"
          userEmail={authState.user.email}
          googleEnabled={authState.googleEnabled}
          signingIn={authState.signingIn}
          error={authState.authError}
          notice={authState.authNotice}
          onSignIn={() => void authState.signInWithGoogle()}
          onBackHome={() => handleSwitchRole('landing')}
          onSwitchToParticipant={() => handleSwitchRole('participant')}
          onLogout={() => void handleLogout()}
        />
      );
    }

    return (
      <AdminView
        pools={store.pools}
        participations={store.participations}
        tickets={store.tickets}
        auditLogs={store.auditLogs}
        coordinators={store.coordinators}
        catalogEmptyInDb={store.catalogEmptyInDb}
        isPrimaryAdmin={authState.isPrimaryAdmin}
        userUid={authState.user.uid}
        userName={authState.user.displayName}
        userEmail={authState.user.email}
        onSeedCatalog={store.seedInitialCatalog}
        onSwitchRole={handleSwitchRole}
        onLogout={() => void handleLogout()}
        onApprove={store.approveParticipation}
        onReject={store.rejectParticipation}
        onRefund={store.refundParticipation}
        onCreatePool={store.createPool}
        onUpdatePoolStatus={store.updatePoolStatus}
        onUpdateAllPoolsPix={store.updateAllPoolsPix}
        onSaveDrawResult={store.savePoolDrawResult}
        onRegisterTicket={store.registerTicket}
        onAddCoordinator={store.addCoordinator}
        onRemoveCoordinator={store.removeCoordinator}
        onInspectReceipt={setInspectedReceipt}
        onSharePool={setInspectedPoolModal}
        onNotify={notify}
      />
    );
  };

  return (
    <ErrorBoundary>
      {renderContent()}

      <ReceiptModal
        participation={inspectedReceipt}
        pool={inspectedPool}
        tickets={store.tickets}
        onClose={() => setInspectedReceipt(null)}
      />

      <PublicReceiptModal
        verification={publicVerification}
        onClose={() => setPublicVerification(null)}
      />

      <PoolShareModal
        pool={inspectedPoolModal}
        participations={store.participations}
        tickets={store.tickets}
        onClose={() => setInspectedPoolModal(null)}
        onReserve={(poolId) => handleEnterParticipant(poolId, true)}
      />

      <LegalModal
        openTab={legalTab}
        onChangeTab={setLegalTab}
        onClose={() => setLegalTab(null)}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 bg-[#063B2D] text-white px-4 py-3 rounded-lg shadow-lg flex items-center gap-2.5 text-sm border border-white/10"
        >
          <CheckCircle2 className="w-4 h-4 text-[#F4C948] shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </ErrorBoundary>
  );
}
