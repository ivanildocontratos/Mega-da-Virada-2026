import {
  Check,
  Copy,
  FileCheck,
  FileCheck2,
  LayoutDashboard,
  Minus,
  Plus,
  Search,
  Ticket as TicketIcon,
  Upload,
  Wallet,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import type { AppView, ParticipantTab, Participation, Pool, Ticket } from '../types/bolao';
import {
  calculatePoolMetrics,
  calculateQuotaTotals,
  checkTicketMatches,
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  formatDezena,
  generatePixPayload,
  isPendingPaymentStatus,
  type ReservationInput,
  validateReservationInput,
} from '../utils/bolaoLogic';
import { validateProofFile, type VerifiedProofMetadata } from '../utils/fileSecurity';
import { AssistantDrawer } from './AssistantDrawer';
import { PaymentStatusLabel, PoolStatusLabel } from './StatusLabel';
import { type NavItem, WorkspaceShell } from './WorkspaceShell';

interface ParticipantViewProps {
  pools: Pool[];
  participations: Participation[];
  tickets: Ticket[];
  initialTab: ParticipantTab;
  initialPoolId?: string;
  userName?: string | null;
  userEmail?: string | null;
  onSwitchRole: (view: AppView) => void;
  onLogout: () => void;
  onOpenLegal: (tab: 'terms' | 'privacy') => void;
  onSubmitReservation: (
    input: ReservationInput,
    proof?: VerifiedProofMetadata | null,
  ) => Promise<{ ok: true; participation: Participation } | { ok: false; error: string }>;
  onInspectReceipt: (participation: Participation) => void;
  onNotify: (message: string) => void;
}

export function ParticipantView({
  pools,
  participations,
  tickets,
  initialTab,
  initialPoolId,
  userName,
  userEmail,
  onSwitchRole,
  onLogout,
  onOpenLegal,
  onSubmitReservation,
  onInspectReceipt,
  onNotify,
}: ParticipantViewProps) {
  const [activeTab, setActiveTab] = useState<ParticipantTab>(initialTab);
  const openPools = useMemo(() => pools.filter((p) => p.status === 'Aberto'), [pools]);

  const [selectedPoolId, setSelectedPoolId] = useState<string>(
    initialPoolId ?? openPools[0]?.id ?? pools[0]?.id ?? '',
  );
  const [quotas, setQuotas] = useState(2);
  const [participantName, setParticipantName] = useState(userName ?? '');
  const [participantEmail, setParticipantEmail] = useState(userEmail ?? '');
  const [participantPhone, setParticipantPhone] = useState('');
  const [pixReference, setPixReference] = useState('');
  const [proofMetadata, setProofMetadata] = useState<VerifiedProofMetadata | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [copiedPix, setCopiedPix] = useState(false);

  const [receiptSearch, setReceiptSearch] = useState('');
  const [receiptStatusFilter, setReceiptStatusFilter] = useState<'Todos' | Participation['status']>('Todos');

  const [gamesPoolId, setGamesPoolId] = useState<string>(initialPoolId ?? pools[0]?.id ?? '');
  const [drawnInput, setDrawnInput] = useState('');

  const selectedPool = useMemo(
    () => pools.find((p) => p.id === selectedPoolId) ?? pools[0],
    [pools, selectedPoolId],
  );
  const selectedPoolMetrics = useMemo(
    () => (selectedPool ? calculatePoolMetrics(selectedPool, participations, tickets) : null),
    [selectedPool, participations, tickets],
  );
  const hasPriorFeeInPool = useMemo(() => {
    if (!selectedPool) return false;
    return participations.some(
      (p) =>
        p.poolId === selectedPool.id &&
        p.status !== 'Rejeitado' &&
        p.status !== 'Estornado' &&
        (p.organizationFee ?? 0) > 0,
    );
  }, [participations, selectedPool]);

  const reservationTotals = useMemo(
    () =>
      selectedPool
        ? calculateQuotaTotals(selectedPool, quotas, { chargeOrganizationFee: !hasPriorFeeInPool })
        : { quotasAmount: 0, organizationFee: 0, totalAmount: 0, sharePercent: 0, estimatedPrizeShare: 0 },
    [selectedPool, quotas, hasPriorFeeInPool],
  );

  const pixPayload = useMemo(() => {
    if (!selectedPool) return '';
    return generatePixPayload(
      selectedPool.pixKey,
      reservationTotals.totalAmount,
      `RSV${quotas}${selectedPool.contestNumber}`,
      selectedPool.pixHolder,
    );
  }, [selectedPool, reservationTotals.totalAmount, quotas]);

  const kpis = useMemo(() => {
    const confirmed = participations.filter((p) => p.status === 'Confirmado');
    const validating = participations.filter((p) => isPendingPaymentStatus(p.status));
    return {
      confirmedQuotas: confirmed.reduce((sum, p) => sum + p.quotas, 0),
      confirmedAmount: confirmed.reduce((sum, p) => sum + p.totalAmount, 0),
      validatingCount: validating.length,
      totalReceipts: participations.length,
    };
  }, [participations]);

  const filteredReceipts = useMemo(() => {
    const q = receiptSearch.trim().toLowerCase();
    return participations.filter((p) => {
      if (receiptStatusFilter !== 'Todos' && p.status !== receiptStatusFilter) return false;
      if (!q) return true;
      const poolName = pools.find((pl) => pl.id === p.poolId)?.name.toLowerCase() ?? '';
      return (
        p.receiptCode.toLowerCase().includes(q) ||
        p.participantName.toLowerCase().includes(q) ||
        p.participantEmail.toLowerCase().includes(q) ||
        poolName.includes(q)
      );
    });
  }, [participations, pools, receiptSearch, receiptStatusFilter]);

  const activeGamesPool = useMemo(() => pools.find((p) => p.id === gamesPoolId) ?? pools[0], [pools, gamesPoolId]);
  const poolTickets = useMemo(
    () => tickets.filter((t) => t.poolId === activeGamesPool?.id),
    [tickets, activeGamesPool],
  );
  const parsedDrawnNumbers = useMemo(() => {
    return Array.from(
      new Set(
        drawnInput
          .split(/[\s,;.-]+/)
          .map((token) => Number(token))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= (activeGamesPool?.maxNumber ?? 60)),
      ),
    ).sort((a, b) => a - b);
  }, [drawnInput, activeGamesPool]);

  const handleCopyPix = async () => {
    try {
      await navigator.clipboard.writeText(pixPayload);
      setCopiedPix(true);
      onNotify('Código PIX copia e cola copiado.');
      setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      onNotify('Não foi possível copiar automaticamente.');
    }
  };

  const handleProofFileChange = async (file: File | undefined) => {
    setProofError(null);
    if (!file) {
      setProofMetadata(null);
      return;
    }
    const result = await validateProofFile(file);
    if (!result.ok) {
      setProofMetadata(null);
      setProofError(result.error);
      return;
    }
    setProofMetadata(result.metadata);
  };

  const handleReservationSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPool || !selectedPoolMetrics || submitting) return;
    const validation = validateReservationInput(
      {
        poolId: selectedPool.id,
        participantName,
        participantEmail,
        participantPhone,
        quotas,
        pixReference,
        acceptedTerms,
      },
      selectedPoolMetrics.availableQuotas,
    );
    if (!validation.success) {
      setFormErrors(validation.errors);
      return;
    }
    setFormErrors({});
    setSubmitting(true);
    try {
      const result = await onSubmitReservation(validation.data, proofMetadata);
      if (result.ok) {
        onNotify(`Reserva ${result.participation.receiptCode} enviada para validação.`);
        setParticipantPhone('');
        setPixReference('');
        setProofMetadata(null);
        setProofError(null);
        setAcceptedTerms(false);
        setQuotas(1);
        setActiveTab('receipts');
        onInspectReceipt(result.participation);
      } else {
        setFormErrors({ form: result.error });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Visão geral', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'reserve', label: 'Reservar cotas', icon: <Wallet className="w-4 h-4" /> },
    {
      id: 'receipts',
      label: 'Recibos e cotas',
      icon: <FileCheck2 className="w-4 h-4" />,
      badge: kpis.validatingCount > 0 ? kpis.validatingCount : undefined,
    },
    { id: 'games', label: 'Jogos registrados', icon: <TicketIcon className="w-4 h-4" /> },
  ];

  const breadcrumbs: Record<ParticipantTab, string> = {
    overview: 'Visão geral',
    reserve: 'Reservar cotas',
    receipts: 'Recibos e cotas',
    games: 'Jogos registrados',
  };

  return (
    <WorkspaceShell
      role="participant"
      navItems={navItems}
      activeTab={activeTab}
      breadcrumb={breadcrumbs[activeTab]}
      userName={userName}
      userEmail={userEmail}
      onSelectTab={(id) => setActiveTab(id as ParticipantTab)}
      onSwitchRole={onSwitchRole}
      onLogout={onLogout}
      primaryAction={
        activeTab !== 'reserve' ? (
          <button
            type="button"
            onClick={() => setActiveTab('reserve')}
            className="focus-ring px-4 py-2 text-xs font-medium text-white bg-[#063B2D] rounded-lg hover:bg-[#08523F] transition-colors whitespace-nowrap"
          >
            Nova reserva
          </button>
        ) : undefined
      }
    >
      {activeTab === 'overview' && (
        <div className="space-y-8">
          <div className="bg-white border border-[#DFE5E1] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#DFE5E1]">
            <div className="p-5">
              <p className="text-xs text-[#667871]">Cotas confirmadas no grupo</p>
              <p className="font-mono text-2xl font-semibold text-[#063B2D] tabular-nums mt-1.5">
                {kpis.confirmedQuotas}
              </p>
            </div>
            <div className="p-5 border-l border-[#DFE5E1] lg:border-l-0">
              <p className="text-xs text-[#667871]">Volume confirmado</p>
              <p className="font-mono text-2xl font-semibold text-[#063B2D] tabular-nums mt-1.5">
                {formatCurrency(kpis.confirmedAmount)}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#667871]">Em validação PIX</p>
              <p className="font-mono text-2xl font-semibold text-[#9A6700] tabular-nums mt-1.5">
                {kpis.validatingCount}
              </p>
            </div>
            <div className="p-5 border-l border-[#DFE5E1] lg:border-l-0">
              <p className="text-xs text-[#667871]">Recibos emitidos</p>
              <p className="font-mono text-2xl font-semibold text-[#10201B] tabular-nums mt-1.5">
                {kpis.totalReceipts}
              </p>
            </div>
          </div>

          <section>
            <div className="flex items-baseline justify-between gap-4 mb-4">
              <h2 className="font-display text-2xl font-semibold text-[#063B2D]">Bolões disponíveis</h2>
              <button
                type="button"
                onClick={() => setActiveTab('games')}
                className="text-xs font-medium text-[#0A7A58] hover:underline whitespace-nowrap"
              >
                Conferir jogos registrados
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {pools.map((pool) => {
                const m = calculatePoolMetrics(pool, participations, tickets);
                const canReserve = pool.status === 'Aberto' && m.availableQuotas > 0;
                return (
                  <div
                    key={pool.id}
                    className="bg-white border border-[#DFE5E1] rounded-xl p-5 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#667871]">
                        <span>{pool.modality}</span>
                        <PoolStatusLabel status={pool.status} />
                      </div>
                      <h3 className="text-base font-semibold text-[#10201B] mt-2">{pool.name}</h3>
                      <p className="text-xs text-[#667871] mt-1 tabular-nums">
                        Sorteio {formatDate(pool.drawDate)} · Prêmio {formatCompactCurrency(pool.estimatedPrize)}
                      </p>
                      <div className="mt-4">
                        <div className="flex justify-between text-xs text-[#4A5D56] mb-1.5 tabular-nums">
                          <span>{m.confirmedQuotas}/{pool.totalQuotas} cotas</span>
                          <span className="font-mono font-medium">{m.progressPercent}%</span>
                        </div>
                        <div className="h-1.5 bg-[#ECF0ED] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0A7A58] rounded-full origin-left"
                            style={{ transform: `scaleX(${Math.max(0.01, m.progressPercent / 100)})` }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="mt-5 pt-4 border-t border-[#EDF1EE] flex items-center justify-between gap-3">
                      <span className="font-mono text-sm font-semibold text-[#063B2D] tabular-nums">
                        {formatCurrency(pool.quotaPrice)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (canReserve) {
                            setSelectedPoolId(pool.id);
                            setActiveTab('reserve');
                          } else {
                            setGamesPoolId(pool.id);
                            setActiveTab('games');
                          }
                        }}
                        className="focus-ring px-3.5 py-2 text-xs font-medium text-[#063B2D] bg-[#F0F3F1] hover:bg-[#E1EAE5] rounded-lg transition-colors whitespace-nowrap"
                      >
                        {canReserve ? 'Reservar cota' : 'Ver volantes'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white border border-[#DFE5E1] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DFE5E1] flex items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-[#10201B]">Últimos recibos registrados</h2>
              <button
                type="button"
                onClick={() => setActiveTab('receipts')}
                className="text-xs font-medium text-[#0A7A58] hover:underline whitespace-nowrap"
              >
                Ver todos
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#DFE5E1] text-left text-xs font-medium text-[#667871] bg-[#FAFBFB]">
                    <th className="py-3 px-6">Recibo</th>
                    <th className="py-3 px-4">Participante</th>
                    <th className="py-3 px-4">Bolão</th>
                    <th className="py-3 px-4 text-right">Cotas</th>
                    <th className="py-3 px-4 text-right">Valor</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-6 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {participations.slice(0, 5).map((item) => {
                    const poolName = pools.find((p) => p.id === item.poolId)?.name ?? '—';
                    return (
                      <tr key={item.id} className="hover:bg-[#F9FBFA] transition-colors">
                        <td className="py-3 px-6 font-mono text-xs text-[#063B2D] whitespace-nowrap">{item.receiptCode}</td>
                        <td className="py-3 px-4 font-medium text-[#10201B] whitespace-nowrap">{item.participantName}</td>
                        <td className="py-3 px-4 text-[#4A5D56] whitespace-nowrap">{poolName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{item.quotas}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(item.totalAmount)}
                        </td>
                        <td className="py-3 px-4">
                          <PaymentStatusLabel status={item.status} />
                        </td>
                        <td className="py-3 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => onInspectReceipt(item)}
                            className="focus-ring text-xs font-medium text-[#063B2D] hover:underline whitespace-nowrap"
                          >
                            Ver recibo
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'reserve' && selectedPool && selectedPoolMetrics && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleReservationSubmit}
            noValidate
            className="lg:col-span-7 bg-white border border-[#DFE5E1] rounded-xl p-6 space-y-6"
          >
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#063B2D]">Reservar cotas</h2>
              <p className="text-sm text-[#4A5D56] mt-1">
                Preencha seus dados e informe o identificador do pagamento PIX para encaminhar à validação.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="reserve-pool" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                  Bolão selecionado
                </label>
                <select
                  id="reserve-pool"
                  value={selectedPool.id}
                  onChange={(e) => {
                    setSelectedPoolId(e.target.value);
                    setFormErrors((prev) => ({ ...prev, quotas: '' }));
                  }}
                  className="focus-ring w-full pl-3.5 pr-9 py-2.5 text-sm bg-white border border-[#C9D3CE] rounded-lg"
                >
                  {pools.map((p) => {
                    const m = calculatePoolMetrics(p, participations, tickets);
                    return (
                      <option key={p.id} value={p.id} disabled={p.status !== 'Aberto' || m.availableQuotas === 0}>
                        {p.name} — {formatCurrency(p.quotaPrice)}/cota ({m.availableQuotas} disponíveis)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label htmlFor="reserve-quotas" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                  Quantidade de cotas ({selectedPoolMetrics.availableQuotas} disponíveis)
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="Diminuir cotas"
                    onClick={() => setQuotas((q) => Math.max(1, q - 1))}
                    className="focus-ring w-10 h-10 inline-flex items-center justify-center border border-[#C9D3CE] rounded-lg hover:bg-[#F0F3F1] text-[#063B2D]"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    id="reserve-quotas"
                    type="number"
                    min={1}
                    max={Math.max(1, selectedPoolMetrics.availableQuotas)}
                    value={quotas}
                    onChange={(e) => setQuotas(Math.max(1, Number(e.target.value) || 1))}
                    className="focus-ring w-24 text-center py-2 font-mono text-base font-semibold bg-white border border-[#C9D3CE] rounded-lg tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Aumentar cotas"
                    onClick={() => setQuotas((q) => Math.min(Math.max(1, selectedPoolMetrics.availableQuotas), q + 1))}
                    className="focus-ring w-10 h-10 inline-flex items-center justify-center border border-[#C9D3CE] rounded-lg hover:bg-[#F0F3F1] text-[#063B2D]"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <span className="text-xs text-[#667871] ml-1 tabular-nums">
                    Fração: {reservationTotals.sharePercent.toFixed(2).replace('.', ',')}% do prêmio
                  </span>
                </div>
                {formErrors.quotas && <p className="text-xs text-[#B42318] mt-1.5">{formErrors.quotas}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#EDF1EE]">
                <div className="sm:col-span-2">
                  <label htmlFor="reserve-name" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                    Nome completo
                  </label>
                  <input
                    id="reserve-name"
                    type="text"
                    value={participantName}
                    onChange={(e) => setParticipantName(e.target.value)}
                    placeholder="Ex.: Rafael Nogueira"
                    className="focus-ring w-full px-3.5 py-2.5 text-sm bg-white border border-[#C9D3CE] rounded-lg"
                  />
                  {formErrors.participantName && (
                    <p className="text-xs text-[#B42318] mt-1">{formErrors.participantName}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="reserve-email" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                    E-mail
                  </label>
                  <input
                    id="reserve-email"
                    type="email"
                    value={participantEmail}
                    onChange={(e) => setParticipantEmail(e.target.value)}
                    placeholder="voce@exemplo.com.br"
                    className="focus-ring w-full px-3.5 py-2.5 text-sm bg-white border border-[#C9D3CE] rounded-lg"
                  />
                  {formErrors.participantEmail && (
                    <p className="text-xs text-[#B42318] mt-1">{formErrors.participantEmail}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="reserve-phone" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                    Telefone / WhatsApp
                  </label>
                  <input
                    id="reserve-phone"
                    type="tel"
                    value={participantPhone}
                    onChange={(e) => setParticipantPhone(e.target.value)}
                    placeholder="(11) 99999-0000"
                    className="focus-ring w-full px-3.5 py-2.5 text-sm bg-white border border-[#C9D3CE] rounded-lg"
                  />
                  {formErrors.participantPhone && (
                    <p className="text-xs text-[#B42318] mt-1">{formErrors.participantPhone}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="reserve-pix" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                    Código ou ID do comprovante PIX
                  </label>
                  <input
                    id="reserve-pix"
                    type="text"
                    value={pixReference}
                    onChange={(e) => setPixReference(e.target.value)}
                    placeholder="Ex.: E18236120202612301500"
                    className="focus-ring w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#C9D3CE] rounded-lg"
                  />
                  {formErrors.pixReference && (
                    <p className="text-xs text-[#B42318] mt-1">{formErrors.pixReference}</p>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="reserve-proof-file" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                    Anexar comprovante PIX (opcional · PDF, PNG ou JPEG até 2 MB)
                  </label>
                  <label
                    htmlFor="reserve-proof-file"
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 border border-dashed border-[#C9D3CE] rounded-lg bg-[#FAFBFB] hover:bg-[#F0F5F2] cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2 text-xs text-[#4A5D56] min-w-0">
                      {proofMetadata ? (
                        <FileCheck className="w-4 h-4 text-[#0A7A58] shrink-0" aria-hidden="true" />
                      ) : (
                        <Upload className="w-4 h-4 text-[#667871] shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {proofMetadata
                          ? `${proofMetadata.fileName} (SHA-256 verificado)`
                          : 'Selecionar arquivo para verificação de integridade'}
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-[#063B2D] whitespace-nowrap shrink-0">
                      {proofMetadata ? 'Trocar' : 'Procurar'}
                    </span>
                  </label>
                  <input
                    id="reserve-proof-file"
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    className="sr-only"
                    onChange={(e) => void handleProofFileChange(e.target.files?.[0])}
                  />
                  {proofError && <p className="text-xs text-[#B42318] mt-1">{proofError}</p>}
                  {proofMetadata && (
                    <p className="font-mono text-[11px] text-[#0A6A4C] mt-1 break-all">
                      Assinatura: {proofMetadata.sha256.slice(0, 24)}… ({Math.ceil(proofMetadata.sizeBytes / 1024)} KB)
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#EDF1EE]">
              <label className="flex items-start gap-2.5 text-xs text-[#4A5D56] cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => {
                    setAcceptedTerms(e.target.checked);
                    if (e.target.checked) setFormErrors((prev) => ({ ...prev, acceptedTerms: '' }));
                  }}
                  className="mt-0.5 rounded border-[#C9D3CE] text-[#063B2D] focus:ring-[#0A7A58]"
                />
                <span>
                  Declaro ser maior de 18 anos e concordo com os{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLegal('terms')}
                    className="font-semibold text-[#063B2D] underline underline-offset-2"
                  >
                    Termos de Uso
                  </button>{' '}
                  e a{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLegal('privacy')}
                    className="font-semibold text-[#063B2D] underline underline-offset-2"
                  >
                    Política de Privacidade (LGPD)
                  </button>
                  .
                </span>
              </label>
              {formErrors.acceptedTerms && (
                <p className="text-xs text-[#B42318] mt-1.5">{formErrors.acceptedTerms}</p>
              )}
            </div>

            {formErrors.form && (
              <p role="alert" className="p-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
                {formErrors.form}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="focus-ring w-full py-3 text-sm font-medium text-white bg-[#063B2D] rounded-lg hover:bg-[#08523F] transition-colors disabled:opacity-60"
            >
              {submitting ? 'Registrando reserva...' : 'Confirmar envio da reserva'}
            </button>
          </form>

          <aside className="lg:col-span-5 bg-white border border-[#DFE5E1] rounded-xl p-6 space-y-5 lg:sticky lg:top-[92px]">
            <div className="pb-4 border-b border-[#DFE5E1]">
              <p className="text-xs text-[#667871]">Resumo financeiro</p>
              <h3 className="font-display text-xl font-semibold text-[#063B2D] mt-1">{selectedPool.name}</h3>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-[#667871]">Valor unitário da cota</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(selectedPool.quotaPrice)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667871]">Quantidade</dt>
                <dd className="font-mono tabular-nums">
                  {quotas} {quotas === 1 ? 'cota' : 'cotas'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667871]">Subtotal das cotas (apostas)</dt>
                <dd className="font-mono font-medium text-[#10201B] tabular-nums">
                  {formatCurrency(reservationTotals.quotasAmount)}
                </dd>
              </div>
              {(selectedPool.organizationFee ?? 0) > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667871]">
                    Taxa de organização{' '}
                    <span className="text-[11px]">(única por bolão)</span>
                  </dt>
                  <dd className="font-mono font-medium text-[#10201B] tabular-nums">
                    {hasPriorFeeInPool
                      ? 'Isenta (já cobrada)'
                      : formatCurrency(reservationTotals.organizationFee)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-[#667871]">Participação proporcional</dt>
                <dd className="font-mono tabular-nums">{reservationTotals.sharePercent.toFixed(4).replace('.', ',')}%</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667871]">Prêmio estimado da fração</dt>
                <dd className="font-mono font-medium text-[#96702E] tabular-nums">
                  {formatCurrency(reservationTotals.estimatedPrizeShare)}
                </dd>
              </div>
              <div className="pt-3 border-t border-[#DFE5E1] flex items-baseline justify-between gap-2">
                <dt className="font-medium text-[#10201B]">Total a pagar via PIX</dt>
                <dd className="font-mono text-2xl font-semibold text-[#063B2D] tabular-nums">
                  {formatCurrency(reservationTotals.totalAmount)}
                </dd>
              </div>
              {(selectedPool.organizationFee ?? 0) > 0 && (
                <p className="text-[11px] text-[#556B62] leading-relaxed bg-[#F6F8F6] border border-[#E4EBE6] rounded-lg p-2.5">
                  A taxa de organização ({formatCurrency(selectedPool.organizationFee ?? 0)}) nunca é cobrada por cota e fica separada do valor destinado às apostas oficiais.
                </p>
              )}
            </dl>

            <div className="pt-4 border-t border-[#EDF1EE] space-y-2.5">
              <p className="text-xs font-medium text-[#4A5D56]">Instruções de pagamento PIX</p>
              <p className="text-xs text-[#667871]">
                Chave: <span className="font-mono text-[#10201B]">{selectedPool.pixKey}</span>
              </p>
              <p className="text-xs text-[#667871]">Favorecido: {selectedPool.pixHolder}</p>
              <div className="p-3 bg-[#F6F7F6] border border-[#DFE5E1] rounded-lg">
                <p className="font-mono text-[11px] text-[#4A5D56] break-all line-clamp-2">{pixPayload}</p>
              </div>
              <button
                type="button"
                onClick={handleCopyPix}
                className="focus-ring w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-medium text-[#063B2D] border border-[#C9D3CE] rounded-lg hover:bg-[#ECF6F2] transition-colors"
              >
                {copiedPix ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedPix ? 'Código copiado' : 'Copiar código PIX'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {activeTab === 'receipts' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#667871] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={receiptSearch}
                onChange={(e) => setReceiptSearch(e.target.value)}
                placeholder="Buscar por recibo, nome ou bolão..."
                className="focus-ring w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#C9D3CE] rounded-lg"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#EBF0EC] rounded-lg overflow-x-auto">
              {(['Todos', 'Confirmado', 'Em validação', 'Comprovante enviado', 'Rejeitado', 'Estornado'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setReceiptStatusFilter(status)}
                  className={`focus-ring px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    receiptStatusFilter === status
                      ? 'bg-white text-[#063B2D] shadow-sm'
                      : 'text-[#4A5D56] hover:text-[#10201B]'
                  }`}
                >
                  {status === 'Rejeitado' ? 'Recusado' : status}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#DFE5E1] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#DFE5E1] text-left text-xs font-medium text-[#667871] bg-[#FAFBFB]">
                    <th className="py-3 px-5">Recibo</th>
                    <th className="py-3 px-4">Participante</th>
                    <th className="py-3 px-4">Bolão</th>
                    <th className="py-3 px-4 text-right">Cotas</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4">Ref. PIX</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {filteredReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm text-[#667871]">
                        Nenhum recibo encontrado com os filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    filteredReceipts.map((item) => {
                      const poolName = pools.find((p) => p.id === item.poolId)?.name ?? '—';
                      return (
                        <tr key={item.id} className="hover:bg-[#F9FBFA] transition-colors">
                          <td className="py-3 px-5 font-mono text-xs font-medium text-[#063B2D] whitespace-nowrap">
                            {item.receiptCode}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-[#10201B] whitespace-nowrap">{item.participantName}</p>
                            <p className="text-xs text-[#667871]">{item.participantEmail}</p>
                          </td>
                          <td className="py-3 px-4 text-[#4A5D56] whitespace-nowrap">{poolName}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{item.quotas}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatCurrency(item.totalAmount)}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-[#667871] whitespace-nowrap">
                            {item.pixReference}
                          </td>
                          <td className="py-3 px-4">
                            <PaymentStatusLabel status={item.status} />
                          </td>
                          <td className="py-3 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => onInspectReceipt(item)}
                              className="focus-ring text-xs font-medium text-[#063B2D] hover:underline whitespace-nowrap"
                            >
                              Abrir recibo
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'games' && activeGamesPool && (
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 bg-white border border-[#DFE5E1] rounded-xl p-5">
            <div className="flex-1 max-w-sm">
              <label htmlFor="games-pool-select" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                Bolão para consulta
              </label>
              <select
                id="games-pool-select"
                value={activeGamesPool.id}
                onChange={(e) => setGamesPoolId(e.target.value)}
                className="focus-ring w-full px-3.5 py-2 text-sm bg-white border border-[#C9D3CE] rounded-lg"
              >
                {pools.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Conc. {p.contestNumber})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 max-w-md">
              <label htmlFor="drawn-numbers-input" className="block text-xs font-medium text-[#4A5D56] mb-1.5">
                Conferir dezenas sorteadas (separadas por espaço ou vírgula)
              </label>
              <input
                id="drawn-numbers-input"
                type="text"
                value={drawnInput}
                onChange={(e) => setDrawnInput(e.target.value)}
                placeholder="Ex.: 04 11 18 27 34 42"
                className="focus-ring w-full px-3.5 py-2 text-sm font-mono bg-white border border-[#C9D3CE] rounded-lg"
              />
            </div>
          </div>

          {activeGamesPool.drawnNumbers && activeGamesPool.drawnNumbers.length > 0 && (
            <div className="bg-[#063B2D] text-white rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[#F4C948]/30">
              <div>
                <p className="text-xs font-semibold text-[#F4C948]">Resultado oficial publicado</p>
                <div className="flex flex-wrap gap-2 mt-2">
                  {activeGamesPool.drawnNumbers.map((n) => (
                    <span
                      key={n}
                      className="w-9 h-9 rounded-full bg-[#F4C948] text-[#062418] font-mono text-xs font-bold inline-flex items-center justify-center tabular-nums"
                    >
                      {formatDezena(n)}
                    </span>
                  ))}
                </div>
              </div>
              {typeof activeGamesPool.netPrizeAmount === 'number' && activeGamesPool.netPrizeAmount > 0 && (
                <div className="sm:text-right">
                  <p className="text-xs text-white/75">Prêmio líquido por cota</p>
                  <p className="font-mono text-xl font-semibold text-[#F4C948] tabular-nums mt-0.5">
                    {formatCurrency(activeGamesPool.netPrizeAmount / Math.max(1, activeGamesPool.totalQuotas))}
                  </p>
                </div>
              )}
            </div>
          )}

          {parsedDrawnNumbers.length > 0 && (
            <p className="text-xs text-[#0A6A4C]">
              Conferindo {parsedDrawnNumbers.length} dezenas:{' '}
              <span className="font-mono font-semibold">{parsedDrawnNumbers.map(formatDezena).join(' · ')}</span>
            </p>
          )}

          {poolTickets.length === 0 ? (
            <div className="bg-white border border-[#DFE5E1] rounded-xl p-10 text-center">
              <p className="text-sm text-[#4A5D56]">Nenhum volante protocolado neste bolão ainda.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#DFE5E1] bg-white border border-[#DFE5E1] rounded-xl">
              {poolTickets.map((ticket) => {
                const matches = parsedDrawnNumbers.length > 0 ? checkTicketMatches(ticket.numbers, parsedDrawnNumbers) : [];
                const matchSet = new Set(matches);
                return (
                  <div
                    key={ticket.id}
                    className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#10201B]">{ticket.label}</p>
                      <p className="text-xs text-[#667871] mt-1 font-mono tabular-nums">
                        Protocolo {ticket.lotericaCode} · Custo {formatCurrency(ticket.cost)}
                        {parsedDrawnNumbers.length > 0 ? ` · ${matches.length} acerto(s)` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {ticket.numbers.map((num) => {
                        const hit = matchSet.has(num);
                        return (
                          <span
                            key={num}
                            className={`w-9 h-9 rounded-full font-mono text-xs font-semibold inline-flex items-center justify-center tabular-nums transition-colors ${
                              hit
                                ? 'bg-[#063B2D] text-[#C9A96E] ring-2 ring-[#C9A96E]/60'
                                : 'bg-[#F0F3F1] text-[#063B2D]'
                            }`}
                          >
                            {formatDezena(num)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <AssistantDrawer
        role="participant"
        pools={pools}
        participations={participations}
        tickets={tickets}
      />
    </WorkspaceShell>
  );
}
