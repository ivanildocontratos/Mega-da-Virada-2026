import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FolderKanban,
  Info,
  LayoutDashboard,
  Plus,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Shuffle,
  Ticket as TicketIcon,
  Trash2,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DEFAULT_PIX_HOLDER, DEFAULT_PIX_KEY } from '../data/seedData';
import type {
  AdminTab,
  AppView,
  AuditLog,
  CoordinatorAdmin,
  LotteryModality,
  Participation,
  Pool,
  PoolStatus,
  Ticket,
} from '../types/bolao';
import {
  buildCsvExport,
  calculatePoolMetrics,
  calculatePrizeDistribution,
  checkTicketMatches,
  computeAdminAlerts,
  computeFinancialBreakdown,
  type CreatePoolInput,
  createPoolSchema,
  DEFAULT_ORGANIZATION_FEE,
  estimateTicketCost,
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDezena,
  generateSurpresinha,
  isPendingPaymentStatus,
  validateTicketNumbers,
} from '../utils/bolaoLogic';
import { AssistantDrawer } from './AssistantDrawer';
import { PaymentStatusLabel, PoolStatusLabel } from './StatusLabel';
import { type NavItem, WorkspaceShell } from './WorkspaceShell';

interface AdminViewProps {
  pools: Pool[];
  participations: Participation[];
  tickets: Ticket[];
  auditLogs: AuditLog[];
  coordinators: CoordinatorAdmin[];
  catalogEmptyInDb?: boolean;
  isPrimaryAdmin?: boolean;
  userUid?: string;
  userName?: string | null;
  userEmail?: string | null;
  onSeedCatalog: () => Promise<{ ok: boolean; message: string }>;
  onSwitchRole: (view: AppView) => void;
  onLogout: () => void;
  onApprove: (id: string) => Promise<boolean>;
  onReject: (id: string, reason: string) => Promise<boolean>;
  onRefund: (id: string, reason: string) => Promise<boolean>;
  onCreatePool: (input: CreatePoolInput) => Promise<Pool | null>;
  onUpdatePoolStatus: (poolId: string, status: PoolStatus) => Promise<boolean>;
  onUpdateAllPoolsPix: (pixKey: string, pixHolder: string) => Promise<boolean>;
  onSaveDrawResult: (poolId: string, drawnNumbers: number[], netPrizeAmount: number) => Promise<boolean>;
  onRegisterTicket: (poolId: string, label: string, numbers: number[], lotericaCode: string) => Promise<boolean>;
  onAddCoordinator: (uid: string, label: string, email: string) => Promise<{ ok: boolean; message: string }>;
  onRemoveCoordinator: (uid: string) => Promise<boolean>;
  onInspectReceipt: (participation: Participation) => void;
  onSharePool: (pool: Pool) => void;
  onNotify: (message: string) => void;
}

export function AdminView({
  pools,
  participations,
  tickets,
  auditLogs,
  coordinators,
  catalogEmptyInDb,
  isPrimaryAdmin,
  userUid,
  userName,
  userEmail,
  onSeedCatalog,
  onSwitchRole,
  onLogout,
  onApprove,
  onReject,
  onRefund,
  onCreatePool,
  onUpdatePoolStatus,
  onUpdateAllPoolsPix,
  onSaveDrawResult,
  onRegisterTicket,
  onAddCoordinator,
  onRemoveCoordinator,
  onInspectReceipt,
  onSharePool,
  onNotify,
}: AdminViewProps) {
  const [seeding, setSeeding] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [drawInput, setDrawInput] = useState('');
  const [netPrizeInput, setNetPrizeInput] = useState('');
  const [savingResult, setSavingResult] = useState(false);
  const [newCoordUid, setNewCoordUid] = useState('');
  const [newCoordLabel, setNewCoordLabel] = useState('');
  const [newCoordEmail, setNewCoordEmail] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);

  // Participants table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Todos' | Participation['status']>('Todos');

  // Create pool state
  const [showCreatePool, setShowCreatePool] = useState(false);
  const [bulkPixKey, setBulkPixKey] = useState(DEFAULT_PIX_KEY);
  const [bulkPixHolder, setBulkPixHolder] = useState(DEFAULT_PIX_HOLDER);
  const [savingPix, setSavingPix] = useState(false);
  const [poolForm, setPoolForm] = useState<{
    name: string;
    modality: LotteryModality;
    contestNumber: string;
    drawDate: string;
    estimatedPrize: string;
    quotaPrice: string;
    organizationFee: string;
    totalQuotas: string;
    pixKey: string;
    pixHolder: string;
    description: string;
  }>({
    name: '',
    modality: 'Mega da Virada',
    contestNumber: '2951',
    drawDate: '2026-12-31',
    estimatedPrize: '120000000',
    quotaPrice: '50',
    organizationFee: String(DEFAULT_ORGANIZATION_FEE),
    totalQuotas: '50',
    pixKey: DEFAULT_PIX_KEY,
    pixHolder: DEFAULT_PIX_HOLDER,
    description: '',
  });
  const [poolErrors, setPoolErrors] = useState<Record<string, string>>({});

  // Ticket registration state
  const [ticketPoolId, setTicketPoolId] = useState<string>(pools[0]?.id ?? '');
  const [ticketLabel, setTicketLabel] = useState('');
  const [ticketCode, setTicketCode] = useState('');
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [ticketError, setTicketError] = useState<string | null>(null);

  const pendingValidations = useMemo(
    () => participations.filter((p) => isPendingPaymentStatus(p.status)),
    [participations],
  );

  const financial = useMemo(() => computeFinancialBreakdown(participations), [participations]);

  const adminAlerts = useMemo(
    () => computeAdminAlerts(pools, participations, tickets),
    [pools, participations, tickets],
  );

  const summary = useMemo(() => {
    let confirmedAmount = 0;
    let confirmedQuotas = 0;
    let targetAmount = 0;
    for (const pool of pools) {
      const m = calculatePoolMetrics(pool, participations, tickets);
      confirmedAmount += m.confirmedAmount;
      confirmedQuotas += m.confirmedQuotas;
      targetAmount += m.targetAmount;
    }
    return { confirmedAmount, confirmedQuotas, targetAmount, ticketsCount: tickets.length };
  }, [pools, participations, tickets]);

  const chartData = useMemo(() => {
    return pools.map((pool) => {
      const m = calculatePoolMetrics(pool, participations, tickets);
      const shortLabel = pool.name
        .replace('Mega da Virada Principal', 'Mega Principal')
        .replace('Grupo Corporativo Executivo', 'Executivo')
        .replace('Quina Especial de Fim de Ano', 'Quina Especial');
      return {
        name: shortLabel.length > 18 ? `${shortLabel.slice(0, 17).trim()}…` : shortLabel,
        Confirmado: m.confirmedAmount,
        Meta: m.targetAmount,
      };
    });
  }, [pools, participations, tickets]);

  const financialChartData = useMemo(
    () => [
      { label: 'Apostas', Valor: financial.confirmedQuotasAmount },
      { label: 'Taxas', Valor: financial.confirmedFeesAmount },
      { label: 'Pendente', Valor: financial.pendingAmount },
      { label: 'Recusado', Valor: financial.rejectedAmount },
      { label: 'Estornado', Valor: financial.refundedAmount },
    ],
    [financial],
  );

  const filteredParticipants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return participations.filter((p) => {
      if (statusFilter !== 'Todos' && p.status !== statusFilter) return false;
      if (!q) return true;
      const poolName = pools.find((pl) => pl.id === p.poolId)?.name.toLowerCase() ?? '';
      return (
        p.receiptCode.toLowerCase().includes(q) ||
        p.participantName.toLowerCase().includes(q) ||
        p.participantEmail.toLowerCase().includes(q) ||
        p.pixReference.toLowerCase().includes(q) ||
        poolName.includes(q)
      );
    });
  }, [participations, pools, searchQuery, statusFilter]);

  const ticketPool = useMemo(() => pools.find((p) => p.id === ticketPoolId) ?? pools[0], [pools, ticketPoolId]);

  const handleExportCsv = () => {
    const csv = buildCsvExport(filteredParticipants, pools);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'participantes-bolao-inteligente.csv';
    link.click();
    URL.revokeObjectURL(url);
    onNotify('Relatório CSV exportado com sucesso.');
  };

  const handleCreatePoolSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = createPoolSchema.safeParse({
      name: poolForm.name,
      modality: poolForm.modality,
      contestNumber: poolForm.contestNumber,
      drawDate: poolForm.drawDate,
      estimatedPrize: Number(poolForm.estimatedPrize),
      quotaPrice: Number(poolForm.quotaPrice),
      organizationFee: Number(poolForm.organizationFee),
      totalQuotas: Number(poolForm.totalQuotas),
      pixKey: poolForm.pixKey,
      pixHolder: poolForm.pixHolder,
      description: poolForm.description,
    });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setPoolErrors(nextErrors);
      return;
    }
    setPoolErrors({});
    const created = await onCreatePool(parsed.data);
    if (!created) {
      onNotify('Não foi possível salvar o bolão agora. Tente novamente.');
      return;
    }
    setShowCreatePool(false);
    setPoolForm({
      name: '',
      modality: 'Mega da Virada',
      contestNumber: '2951',
      drawDate: '2026-12-31',
      estimatedPrize: '120000000',
      quotaPrice: '50',
      organizationFee: String(DEFAULT_ORGANIZATION_FEE),
      totalQuotas: '50',
      pixKey: DEFAULT_PIX_KEY,
      pixHolder: DEFAULT_PIX_HOLDER,
      description: '',
    });
    onNotify(`Bolão "${created.name}" criado.`);
  };

  const toggleNumber = (num: number) => {
    if (!ticketPool) return;
    setTicketError(null);
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) return prev.filter((n) => n !== num);
      if (prev.length >= ticketPool.maxDezenas) {
        setTicketError(`Limite máximo de ${ticketPool.maxDezenas} dezenas atingido.`);
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleRegisterTicket = async (event: FormEvent) => {
    event.preventDefault();
    if (!ticketPool) return;
    const result = validateTicketNumbers(
      selectedNumbers,
      ticketPool.minDezenas,
      ticketPool.maxDezenas,
      ticketPool.maxNumber,
    );
    if (!result.valid) {
      setTicketError(result.error ?? 'Verifique as dezenas selecionadas.');
      return;
    }
    setTicketError(null);
    const saved = await onRegisterTicket(ticketPool.id, ticketLabel, result.sorted, ticketCode);
    if (!saved) {
      onNotify('Não foi possível protocolar o volante agora.');
      return;
    }
    setTicketLabel('');
    setTicketCode('');
    setSelectedNumbers([]);
    onNotify(`Volante protocolado em "${ticketPool.name}".`);
  };

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Visão geral', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      id: 'validations',
      label: 'Validação PIX',
      icon: <CheckCircle2 className="w-4 h-4" />,
      badge: pendingValidations.length > 0 ? pendingValidations.length : undefined,
    },
    { id: 'pools', label: 'Gestão de bolões', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'participants', label: 'Participantes', icon: <Users className="w-4 h-4" /> },
    { id: 'games', label: 'Jogos e rateio', icon: <TicketIcon className="w-4 h-4" /> },
    { id: 'team', label: 'Equipe', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'audit', label: 'Auditoria', icon: <ClipboardList className="w-4 h-4" /> },
  ];

  const breadcrumbs: Record<AdminTab, string> = {
    overview: 'Visão geral executiva',
    validations: 'Validação PIX',
    pools: 'Gestão de bolões',
    participants: 'Participantes e cotas',
    games: 'Jogos, apuração e rateio',
    team: 'Equipe e permissões',
    audit: 'Histórico de auditoria',
  };

  const activeDrawNumbers = useMemo(() => {
    const parsed = Array.from(
      new Set(
        drawInput
          .split(/[\s,;.-]+/)
          .map((token) => Number(token))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= (ticketPool?.maxNumber ?? 60)),
      ),
    ).sort((a, b) => a - b);
    if (parsed.length > 0) return parsed;
    return ticketPool?.drawnNumbers ?? [];
  }, [drawInput, ticketPool]);

  const effectiveNetPrize = useMemo(() => {
    const parsed = Number(netPrizeInput.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    return ticketPool?.netPrizeAmount ?? 0;
  }, [netPrizeInput, ticketPool]);

  const prizeSplit = useMemo(() => {
    if (!ticketPool) return null;
    const poolConfirmed = participations.filter((p) => p.poolId === ticketPool.id && p.status === 'Confirmado');
    return calculatePrizeDistribution(ticketPool.totalQuotas, poolConfirmed, effectiveNetPrize);
  }, [ticketPool, participations, effectiveNetPrize]);

  const handleSaveResult = async (event: FormEvent) => {
    event.preventDefault();
    if (!ticketPool) return;
    if (activeDrawNumbers.length < ticketPool.minDezenas || activeDrawNumbers.length > 10) {
      onNotify(`Informe entre ${ticketPool.minDezenas} e 10 dezenas sorteadas válidas.`);
      return;
    }
    setSavingResult(true);
    try {
      const ok = await onSaveDrawResult(ticketPool.id, activeDrawNumbers, effectiveNetPrize);
      onNotify(ok ? `Resultado e rateio publicados em "${ticketPool.name}".` : 'Não foi possível salvar o resultado.');
    } finally {
      setSavingResult(false);
    }
  };

  const handleAddCoordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const res = await onAddCoordinator(newCoordUid, newCoordLabel, newCoordEmail);
    onNotify(res.message);
    if (res.ok) {
      setNewCoordUid('');
      setNewCoordLabel('');
      setNewCoordEmail('');
    }
  };

  return (
    <WorkspaceShell
      role="admin"
      navItems={navItems}
      activeTab={activeTab}
      breadcrumb={breadcrumbs[activeTab]}
      userName={userName}
      userEmail={userEmail}
      onSelectTab={(id) => setActiveTab(id as AdminTab)}
      onSwitchRole={onSwitchRole}
      onLogout={onLogout}
      primaryAction={
        <button
          type="button"
          onClick={handleExportCsv}
          className="focus-ring inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#063B2D] bg-white border border-[#C9D3CE] rounded-lg hover:bg-[#F0F3F1] transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Exportar CSV
        </button>
      }
    >
      {catalogEmptyInDb && (
        <div className="mb-6 p-4 bg-[#FDF8EC] border border-[#E8D5A8] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[#69490B]">Catálogo inicial pronto para ativação</p>
            <p className="text-xs text-[#69490B]/85 mt-0.5">
              O banco de dados ainda não possui bolões salvos. Publique os 3 grupos e 6 volantes iniciais para habilitar reservas reais.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={async () => {
              setSeeding(true);
              const res = await onSeedCatalog();
              setSeeding(false);
              onNotify(res.message);
            }}
            className="focus-ring px-4 py-2 text-xs font-semibold text-white bg-[#063B2D] hover:bg-[#0A5A43] rounded-lg whitespace-nowrap disabled:opacity-60"
          >
            {seeding ? 'Publicando...' : 'Ativar catálogo inicial'}
          </button>
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="space-y-8">
          <div className="bg-white border border-[#DFE5E1] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#DFE5E1]">
            <div className="p-5">
              <p className="text-xs text-[#667871]">Cotas (destinadas às apostas)</p>
              <p className="font-mono text-2xl font-semibold text-[#063B2D] tabular-nums mt-1.5">
                {formatCurrency(financial.confirmedQuotasAmount)}
              </p>
              <p className="text-[11px] text-[#667871] mt-1 tabular-nums">{summary.confirmedQuotas} cotas confirmadas</p>
            </div>
            <div className="p-5 border-l border-[#DFE5E1] lg:border-l-0">
              <p className="text-xs text-[#667871]">Taxas de organização</p>
              <p className="font-mono text-2xl font-semibold text-[#96702E] tabular-nums mt-1.5">
                {formatCurrency(financial.confirmedFeesAmount)}
              </p>
              <p className="text-[11px] text-[#667871] mt-1">Separadas das apostas</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#667871]">Pendentes de validação</p>
              <p className="font-mono text-2xl font-semibold text-[#9A6700] tabular-nums mt-1.5">
                {pendingValidations.length}
              </p>
              <p className="text-[11px] text-[#667871] mt-1 tabular-nums">{formatCurrency(financial.pendingAmount)}</p>
            </div>
            <div className="p-5 border-l border-[#DFE5E1] lg:border-l-0">
              <p className="text-xs text-[#667871]">Participantes ativos / total</p>
              <p className="font-mono text-2xl font-semibold text-[#10201B] tabular-nums mt-1.5">
                {financial.activeParticipants} / {financial.totalParticipants}
              </p>
              <p className="text-[11px] text-[#667871] mt-1 tabular-nums">{summary.ticketsCount} volantes documentados</p>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-white border border-[#DFE5E1] rounded-xl px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-[#667871]">Total confirmado</span>
              <span className="font-mono font-semibold text-[#063B2D] tabular-nums">{formatCurrency(financial.confirmedTotalAmount)}</span>
            </div>
            <div className="bg-white border border-[#DFE5E1] rounded-xl px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-[#667871]">Em aberto</span>
              <span className="font-mono font-semibold text-[#9A6700] tabular-nums">{formatCurrency(financial.pendingAmount)}</span>
            </div>
            <div className="bg-white border border-[#DFE5E1] rounded-xl px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-[#667871]">Recusados ({financial.rejectedCount})</span>
              <span className="font-mono font-semibold text-[#B42318] tabular-nums">{formatCurrency(financial.rejectedAmount)}</span>
            </div>
            <div className="bg-white border border-[#DFE5E1] rounded-xl px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-[#667871]">Estornados ({financial.refundedCount})</span>
              <span className="font-mono font-semibold text-[#4A5D56] tabular-nums">{formatCurrency(financial.refundedAmount)}</span>
            </div>
          </div>

          {adminAlerts.length > 0 && (
            <section className="bg-white border border-[#DFE5E1] rounded-xl p-5 space-y-3" aria-label="Central de alertas administrativos">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#10201B]">Central de alertas administrativos</h2>
                <span className="text-xs font-mono text-[#667871]">{adminAlerts.length} aviso(s)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {adminAlerts.map((alert) => {
                  const tone =
                    alert.severity === 'high'
                      ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#912018]'
                      : alert.severity === 'medium'
                        ? 'bg-[#FDF8EC] border-[#E8D5A8] text-[#69490B]'
                        : 'bg-[#ECF6F2] border-[#CBE4D8] text-[#063B2D]';
                  return (
                    <button
                      key={alert.id}
                      type="button"
                      onClick={() => setActiveTab(alert.targetTab)}
                      className={`focus-ring text-left p-3.5 border rounded-xl flex items-start gap-2.5 transition-opacity hover:opacity-90 ${tone}`}
                    >
                      {alert.severity === 'info' ? (
                        <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">{alert.title}</p>
                        <p className="text-[11px] opacity-90 mt-0.5">{alert.detail}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white border border-[#DFE5E1] rounded-xl p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-3 mb-5">
                <div>
                  <h2 className="text-sm font-semibold text-[#10201B]">Arrecadação por bolão</h2>
                  <p className="text-xs text-[#667871] mt-0.5">Comparativo entre valor confirmado e meta total de cotas</p>
                </div>
                <div className="flex items-center gap-4 text-xs text-[#4A5D56]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[#DCE5DF]" aria-hidden="true" />
                    Meta
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[#063B2D]" aria-hidden="true" />
                    Confirmado
                  </span>
                </div>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }} barGap={6}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EDF1EE" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#4A5D56' }} axisLine={{ stroke: '#DFE5E1' }} tickLine={false} />
                    <YAxis
                      tickFormatter={(v) => `R$${Number(v) >= 1000 ? `${(Number(v) / 1000).toFixed(0)}k` : v}`}
                      tick={{ fontSize: 11, fill: '#667871' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      cursor={{ fill: '#F6F7F6' }}
                      formatter={(value) => formatCurrency(Number(value))}
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #DFE5E1',
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                    <Bar dataKey="Meta" fill="#DCE5DF" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    <Bar dataKey="Confirmado" fill="#063B2D" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="lg:col-span-5 bg-white border border-[#DFE5E1] rounded-xl p-6 flex flex-col">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-[#10201B]">Composição financeira</h2>
                <p className="text-xs text-[#667871] mt-0.5">Separação entre apostas, taxas e status</p>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={financialChartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EDF1EE" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#4A5D56' }} axisLine={{ stroke: '#DFE5E1' }} tickLine={false} />
                    <YAxis
                      tickFormatter={(v) => `R$${Number(v) >= 1000 ? `${(Number(v) / 1000).toFixed(0)}k` : v}`}
                      tick={{ fontSize: 11, fill: '#667871' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      cursor={{ fill: '#F6F7F6' }}
                      formatter={(value) => formatCurrency(Number(value))}
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #DFE5E1',
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                    <Bar dataKey="Valor" fill="#0A7A58" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <section className="bg-white border border-[#DFE5E1] rounded-xl flex flex-col">
            <div className="px-5 py-4 border-b border-[#DFE5E1] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#10201B]">Fila de conferência PIX</h2>
              <button
                type="button"
                onClick={() => setActiveTab('validations')}
                className="text-xs font-medium text-[#0A7A58] hover:underline"
              >
                Abrir fila
              </button>
            </div>
            <div className="divide-y divide-[#EDF1EE] flex-1">
              {pendingValidations.length === 0 ? (
                <p className="p-6 text-sm text-[#667871] text-center">Todos os pagamentos foram conferidos.</p>
              ) : (
                pendingValidations.slice(0, 4).map((item) => (
                  <div key={item.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#10201B] truncate">{item.participantName}</p>
                      <p className="text-xs text-[#667871] font-mono tabular-nums mt-0.5">
                        {item.receiptCode} · {item.quotas} cotas · {formatCurrency(item.totalAmount)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Aprovar ${item.receiptCode} de ${item.participantName}`}
                      onClick={async () => {
                        const ok = await onApprove(item.id);
                        onNotify(ok ? `Pagamento ${item.receiptCode} aprovado.` : 'Falha ao aprovar pagamento.');
                      }}
                      className="focus-ring px-3 py-1.5 text-xs font-medium text-white bg-[#0A7A58] hover:bg-[#086347] rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      Aprovar
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-white border border-[#DFE5E1] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DFE5E1] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#10201B]">Resumo operacional das carteiras</h2>
                <p className="text-xs text-[#667871] mt-0.5">Meta total consolidada: {formatCurrency(summary.targetAmount)}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('pools')}
                className="text-xs font-medium text-[#0A7A58] hover:underline whitespace-nowrap"
              >
                Gerenciar bolões
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#DFE5E1] text-left text-xs font-medium text-[#667871] bg-[#FAFBFB]">
                    <th className="py-3 px-6">Bolão</th>
                    <th className="py-3 px-4">Sorteio</th>
                    <th className="py-3 px-4 text-right">Cotas</th>
                    <th className="py-3 px-4 text-right">Volantes</th>
                    <th className="py-3 px-4 text-right">Confirmado</th>
                    <th className="py-3 px-6">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {pools.map((pool) => {
                    const m = calculatePoolMetrics(pool, participations, tickets);
                    return (
                      <tr key={pool.id} className="hover:bg-[#F9FBFA] transition-colors">
                        <td className="py-3 px-6 font-medium text-[#10201B] whitespace-nowrap">
                          {pool.name}
                          <span className="text-xs font-normal text-[#667871] ml-2">Conc. {pool.contestNumber}</span>
                        </td>
                        <td className="py-3 px-4 text-[#4A5D56] tabular-nums whitespace-nowrap">{formatDate(pool.drawDate)}</td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {m.confirmedQuotas}/{pool.totalQuotas} ({m.progressPercent}%)
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{m.ticketsCount}</td>
                        <td className="py-3 px-4 text-right font-mono font-medium text-[#063B2D] tabular-nums whitespace-nowrap">
                          {formatCurrency(m.confirmedAmount)}
                        </td>
                        <td className="py-3 px-6">
                          <PoolStatusLabel status={pool.status} />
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

      {activeTab === 'validations' && (
        <div className="space-y-5">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#063B2D]">Validação de comprovantes PIX</h2>
            <p className="text-sm text-[#4A5D56] mt-1">
              Confira cada identificador no extrato antes de liberar as cotas. A aprovação atualiza os totais e o recibo imediatamente.
            </p>
          </div>

          {pendingValidations.length === 0 ? (
            <div className="bg-white border border-[#DFE5E1] rounded-xl p-12 text-center">
              <CheckCircle2 className="w-8 h-8 text-[#0A7A58] mx-auto mb-3" />
              <p className="text-base font-medium text-[#10201B]">Nenhuma pendência na fila</p>
              <p className="text-sm text-[#667871] mt-1">Todas as reservas enviadas já foram analisadas.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {pendingValidations.map((item) => {
                const pool = pools.find((p) => p.id === item.poolId);
                const isRejecting = rejectingId === item.id;
                return (
                  <div key={item.id} className="bg-white border border-[#DFE5E1] rounded-xl p-5">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="font-mono text-xs font-semibold text-[#063B2D]">{item.receiptCode}</span>
                          <span className="text-xs text-[#667871]">{formatDateTime(item.createdAt)}</span>
                          <PaymentStatusLabel status={item.status} />
                        </div>
                        <p className="text-base font-semibold text-[#10201B]">{item.participantName}</p>
                        <p className="text-xs text-[#4A5D56]">
                          {item.participantEmail} · {item.participantPhone} · {pool?.name}
                        </p>
                        <p className="text-xs text-[#667871] font-mono">
                          Ref. PIX: <span className="text-[#10201B] font-medium">{item.pixReference}</span>
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-4 shrink-0">
                        <div className="text-left sm:text-right">
                          <p className="text-xs text-[#667871] tabular-nums">{item.quotas} {item.quotas === 1 ? 'cota' : 'cotas'}</p>
                          <p className="font-mono text-xl font-semibold text-[#063B2D] tabular-nums">
                            {formatCurrency(item.totalAmount)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Aprovar pagamento ${item.receiptCode}`}
                            onClick={async () => {
                              const ok = await onApprove(item.id);
                              onNotify(ok ? `Recibo ${item.receiptCode} confirmado com sucesso.` : 'Não foi possível confirmar o pagamento.');
                            }}
                            className="focus-ring inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#063B2D] hover:bg-[#08523F] rounded-lg transition-colors whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Aprovar pagamento
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingId(isRejecting ? null : item.id);
                              setRejectReason('');
                            }}
                            className="focus-ring inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#B42318] border border-[#FECDCA] hover:bg-[#FEF3F2] rounded-lg transition-colors whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Recusar
                          </button>
                        </div>
                      </div>
                    </div>

                    {isRejecting && (
                      <div className="mt-4 pt-4 border-t border-[#EDF1EE] flex flex-col sm:flex-row gap-3">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Informe o motivo da recusa (ex.: valor divergente ou comprovante não localizado)"
                          className="focus-ring flex-1 px-3.5 py-2 text-sm bg-white border border-[#C9D3CE] rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await onReject(item.id, rejectReason);
                            if (ok) {
                              setRejectingId(null);
                              setRejectReason('');
                              onNotify(`Recibo ${item.receiptCode} recusado.`);
                            } else {
                              onNotify('Não foi possível recusar o recibo agora.');
                            }
                          }}
                          className="focus-ring px-4 py-2 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] rounded-lg whitespace-nowrap"
                        >
                          Confirmar recusa
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'pools' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#063B2D]">Carteiras e bolões</h2>
              <p className="text-sm text-[#4A5D56] mt-1">Cadastre novos grupos ou altere o status de captação.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreatePool((prev) => !prev)}
              className="focus-ring inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#063B2D] rounded-lg hover:bg-[#08523F] transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {showCreatePool ? 'Cancelar cadastro' : 'Novo bolão'}
            </button>
          </div>

          {showCreatePool && (
            <form onSubmit={handleCreatePoolSubmit} noValidate className="bg-white border border-[#DFE5E1] rounded-xl p-6 space-y-4">
              <h3 className="text-sm font-semibold text-[#10201B]">Cadastrar novo bolão</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="pool-name" className="block text-xs font-medium text-[#4A5D56] mb-1">Nome do bolão</label>
                  <input
                    id="pool-name"
                    type="text"
                    value={poolForm.name}
                    onChange={(e) => setPoolForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Ex.: Mega-Sena Acumulada Fevereiro"
                    className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.name && <p className="text-xs text-[#B42318] mt-1">{poolErrors.name}</p>}
                </div>
                <div>
                  <label htmlFor="pool-modality" className="block text-xs font-medium text-[#4A5D56] mb-1">Modalidade</label>
                  <select
                    id="pool-modality"
                    value={poolForm.modality}
                    onChange={(e) => setPoolForm((f) => ({ ...f, modality: e.target.value as LotteryModality }))}
                    className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg bg-white"
                  >
                    <option value="Mega da Virada">Mega da Virada</option>
                    <option value="Mega-Sena">Mega-Sena</option>
                    <option value="Quina">Quina</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pool-contest" className="block text-xs font-medium text-[#4A5D56] mb-1">Concurso</label>
                  <input
                    id="pool-contest"
                    type="text"
                    value={poolForm.contestNumber}
                    onChange={(e) => setPoolForm((f) => ({ ...f, contestNumber: e.target.value }))}
                    className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.contestNumber && <p className="text-xs text-[#B42318] mt-1">{poolErrors.contestNumber}</p>}
                </div>
                <div>
                  <label htmlFor="pool-date" className="block text-xs font-medium text-[#4A5D56] mb-1">Data do sorteio</label>
                  <input
                    id="pool-date"
                    type="date"
                    value={poolForm.drawDate}
                    onChange={(e) => setPoolForm((f) => ({ ...f, drawDate: e.target.value }))}
                    className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="pool-prize" className="block text-xs font-medium text-[#4A5D56] mb-1">Prêmio estimado (R$)</label>
                  <input
                    id="pool-prize"
                    type="number"
                    value={poolForm.estimatedPrize}
                    onChange={(e) => setPoolForm((f) => ({ ...f, estimatedPrize: e.target.value }))}
                    className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.estimatedPrize && <p className="text-xs text-[#B42318] mt-1">{poolErrors.estimatedPrize}</p>}
                </div>
                <div>
                  <label htmlFor="pool-quota-price" className="block text-xs font-medium text-[#4A5D56] mb-1">Valor da cota (R$)</label>
                  <input
                    id="pool-quota-price"
                    type="number"
                    value={poolForm.quotaPrice}
                    onChange={(e) => setPoolForm((f) => ({ ...f, quotaPrice: e.target.value }))}
                    className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.quotaPrice && <p className="text-xs text-[#B42318] mt-1">{poolErrors.quotaPrice}</p>}
                </div>
                <div>
                  <label htmlFor="pool-org-fee" className="block text-xs font-medium text-[#4A5D56] mb-1">Taxa única por bolão (R$)</label>
                  <input
                    id="pool-org-fee"
                    type="number"
                    min={0}
                    step="0.01"
                    value={poolForm.organizationFee}
                    onChange={(e) => setPoolForm((f) => ({ ...f, organizationFee: e.target.value }))}
                    className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.organizationFee && <p className="text-xs text-[#B42318] mt-1">{poolErrors.organizationFee}</p>}
                </div>
                <div>
                  <label htmlFor="pool-total-quotas" className="block text-xs font-medium text-[#4A5D56] mb-1">Total de cotas</label>
                  <input
                    id="pool-total-quotas"
                    type="number"
                    value={poolForm.totalQuotas}
                    onChange={(e) => setPoolForm((f) => ({ ...f, totalQuotas: e.target.value }))}
                    className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.totalQuotas && <p className="text-xs text-[#B42318] mt-1">{poolErrors.totalQuotas}</p>}
                </div>
                <div>
                  <label htmlFor="pool-pix" className="block text-xs font-medium text-[#4A5D56] mb-1">Chave PIX</label>
                  <input
                    id="pool-pix"
                    type="text"
                    value={poolForm.pixKey}
                    onChange={(e) => setPoolForm((f) => ({ ...f, pixKey: e.target.value }))}
                    placeholder="+5561984492849"
                    className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                  <p className="text-[11px] text-[#667871] mt-1">Para celular, use o formato +55DDDNÚMERO.</p>
                  {poolErrors.pixKey && <p className="text-xs text-[#B42318] mt-1">{poolErrors.pixKey}</p>}
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="pool-pix-holder" className="block text-xs font-medium text-[#4A5D56] mb-1">Favorecido PIX</label>
                  <input
                    id="pool-pix-holder"
                    type="text"
                    value={poolForm.pixHolder}
                    onChange={(e) => setPoolForm((f) => ({ ...f, pixHolder: e.target.value }))}
                    className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.pixHolder && <p className="text-xs text-[#B42318] mt-1">{poolErrors.pixHolder}</p>}
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label htmlFor="pool-description" className="block text-xs font-medium text-[#4A5D56] mb-1">Descrição</label>
                  <textarea
                    id="pool-description"
                    rows={2}
                    value={poolForm.description}
                    onChange={(e) => setPoolForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="Explique a estratégia de fechamento e quantidade de dezenas pretendida."
                    className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                  />
                  {poolErrors.description && <p className="text-xs text-[#B42318] mt-1">{poolErrors.description}</p>}
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="focus-ring px-5 py-2.5 text-sm font-medium text-white bg-[#063B2D] rounded-lg hover:bg-[#08523F]"
                >
                  Salvar bolão
                </button>
              </div>
            </form>
          )}

          {pools.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingPix(true);
                const ok = await onUpdateAllPoolsPix(bulkPixKey, bulkPixHolder);
                setSavingPix(false);
                onNotify(
                  ok
                    ? 'Chave PIX e favorecido aplicados a todos os bolões.'
                    : 'Não foi possível atualizar a chave PIX. Verifique os dados informados.',
                );
              }}
              className="bg-white border border-[#DFE5E1] rounded-xl p-5 space-y-3"
            >
              <div>
                <h3 className="text-sm font-semibold text-[#10201B]">Chave PIX de recebimento</h3>
                <p className="text-xs text-[#667871] mt-0.5">
                  Aplique a mesma chave celular (+55DDDNÚMERO) e o nome do favorecido em todos os bolões ativos.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label htmlFor="bulk-pix-key" className="block text-xs font-medium text-[#4A5D56] mb-1">Chave PIX</label>
                  <input
                    id="bulk-pix-key"
                    type="text"
                    required
                    value={bulkPixKey}
                    onChange={(e) => setBulkPixKey(e.target.value)}
                    className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="bulk-pix-holder" className="block text-xs font-medium text-[#4A5D56] mb-1">Favorecido</label>
                  <input
                    id="bulk-pix-holder"
                    type="text"
                    required
                    value={bulkPixHolder}
                    onChange={(e) => setBulkPixHolder(e.target.value)}
                    className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPix}
                  className="focus-ring px-4 py-2 text-xs font-medium text-white bg-[#063B2D] rounded-lg hover:bg-[#08523F] disabled:opacity-60 whitespace-nowrap"
                >
                  {savingPix ? 'Atualizando...' : 'Aplicar em todos os bolões'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#DFE5E1] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#DFE5E1] text-left text-xs font-medium text-[#667871] bg-[#FAFBFB]">
                    <th className="py-3 px-5">Bolão</th>
                    <th className="py-3 px-4">Sorteio</th>
                    <th className="py-3 px-4 text-right">Cota</th>
                    <th className="py-3 px-4 text-right">Progresso</th>
                    <th className="py-3 px-4 text-right">Arrecadado</th>
                    <th className="py-3 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {pools.map((pool) => {
                    const m = calculatePoolMetrics(pool, participations, tickets);
                    return (
                      <tr key={pool.id} className="hover:bg-[#F9FBFA]">
                        <td className="py-3 px-5">
                          <p className="font-medium text-[#10201B]">{pool.name}</p>
                          <p className="text-xs text-[#667871]">
                            {pool.modality} · Conc. {pool.contestNumber} · Prêmio {formatCompactCurrency(pool.estimatedPrize)}
                          </p>
                          <p className="text-[11px] font-mono text-[#4A5D56] mt-0.5">
                            PIX: {pool.pixKey} · {pool.pixHolder}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-[#4A5D56] tabular-nums whitespace-nowrap">{formatDate(pool.drawDate)}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <p>{formatCurrency(pool.quotaPrice)}</p>
                          {(pool.organizationFee ?? 0) > 0 && (
                            <p className="text-[11px] text-[#667871]">+{formatCurrency(pool.organizationFee ?? 0)} taxa</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {m.confirmedQuotas}/{pool.totalQuotas} ({m.progressPercent}%)
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-medium text-[#063B2D] tabular-nums whitespace-nowrap">
                          {formatCurrency(m.confirmedAmount)}
                        </td>
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-2">
                            <PoolStatusLabel status={pool.status} />
                            <select
                              aria-label={`Alterar status de ${pool.name}`}
                              value={pool.status}
                              onChange={async (e) => {
                                const ok = await onUpdatePoolStatus(pool.id, e.target.value as PoolStatus);
                                onNotify(ok ? `Status de "${pool.name}" atualizado.` : 'Não foi possível atualizar o status.');
                              }}
                              className="focus-ring text-xs border border-[#DFE5E1] rounded-md px-2 py-1 bg-white text-[#4A5D56]"
                            >
                              <option value="Rascunho">Rascunho</option>
                              <option value="Aberto">Aberto</option>
                              <option value="Encerrado">Encerrado</option>
                              <option value="Em andamento">Em andamento</option>
                              <option value="Finalizado">Finalizado</option>
                              <option value="Cancelado">Cancelado</option>
                              <option value="Sorteado">Sorteado</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => onSharePool(pool)}
                              aria-label={`Compartilhar link de ${pool.name}`}
                              title="Link compartilhável e QR Code"
                              className="focus-ring p-1.5 text-[#063B2D] border border-[#DFE5E1] rounded-md hover:bg-[#ECF6F2]"
                            >
                              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'participants' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#667871] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar participante, recibo ou ref. PIX..."
                className="focus-ring w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#C9D3CE] rounded-lg"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#EBF0EC] rounded-lg overflow-x-auto">
              {(['Todos', 'Confirmado', 'Em validação', 'Comprovante enviado', 'Em análise', 'Rejeitado', 'Estornado'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`focus-ring px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === status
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
                    <th className="py-3 px-4 text-right">Valor</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {filteredParticipants.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-[#667871]">
                        Nenhum registro encontrado.
                      </td>
                    </tr>
                  ) : (
                    filteredParticipants.map((item) => {
                      const poolName = pools.find((p) => p.id === item.poolId)?.name ?? '—';
                      const isRefunding = refundingId === item.id;
                      const fee = item.organizationFee ?? 0;
                      const quotasVal = item.quotasAmount ?? Math.max(0, item.totalAmount - fee);
                      return (
                        <tr key={item.id} className="hover:bg-[#F9FBFA]">
                          <td className="py-2.5 px-5 font-mono text-xs text-[#063B2D] whitespace-nowrap">
                            {item.receiptCode}
                          </td>
                          <td className="py-2.5 px-4">
                            <p className="font-medium text-[#10201B] whitespace-nowrap">{item.participantName}</p>
                            <p className="text-xs text-[#667871]">{item.participantEmail}</p>
                          </td>
                          <td className="py-2.5 px-4 text-[#4A5D56] whitespace-nowrap">{poolName}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{item.quotas}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            <p>{formatCurrency(item.totalAmount)}</p>
                            {fee > 0 && (
                              <p className="text-[10px] text-[#667871]">
                                {formatCurrency(quotasVal)} + {formatCurrency(fee)}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <PaymentStatusLabel status={item.status} />
                          </td>
                          <td className="py-2.5 px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => onInspectReceipt(item)}
                                className="focus-ring text-xs font-medium text-[#063B2D] hover:underline"
                              >
                                Recibo
                              </button>
                              {item.status === 'Confirmado' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRefundingId(isRefunding ? null : item.id);
                                    setRefundReason('');
                                  }}
                                  className="focus-ring inline-flex items-center gap-1 text-xs font-medium text-[#B42318] hover:underline"
                                >
                                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                  Estornar
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {refundingId && (
            <div className="bg-[#FEF3F2] border border-[#FECDCA] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <input
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Informe o motivo do estorno (registrado na trilha de auditoria)"
                aria-label="Motivo do estorno"
                className="focus-ring flex-1 px-3.5 py-2 text-sm bg-white border border-[#FECDCA] rounded-lg"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setRefundingId(null);
                    setRefundReason('');
                  }}
                  className="focus-ring px-3 py-2 text-xs font-medium text-[#4A5D56] hover:text-[#10201B]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const target = participations.find((p) => p.id === refundingId);
                    const ok = await onRefund(refundingId, refundReason);
                    if (ok) {
                      onNotify(`Recibo ${target?.receiptCode ?? ''} estornado e registrado em auditoria.`);
                      setRefundingId(null);
                      setRefundReason('');
                    } else {
                      onNotify('Não foi possível registrar o estorno.');
                    }
                  }}
                  className="focus-ring px-4 py-2 text-xs font-semibold text-white bg-[#B42318] hover:bg-[#912018] rounded-lg"
                >
                  Confirmar estorno
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'games' && ticketPool && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-12 bg-[#FDF8EC] border border-[#E8D5A8] rounded-xl px-4 py-3 text-xs text-[#69490B] flex items-start gap-2.5">
            <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              <strong>Separação obrigatória:</strong> a Surpresinha funciona apenas como gerador auxiliar — não promete aumento de probabilidade nem previsão de resultados. Um jogo só é considerado aposta oficial após registro com código de protocolo da lotérica abaixo.
            </p>
          </div>
          <form onSubmit={handleRegisterTicket} className="lg:col-span-7 bg-white border border-[#DFE5E1] rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#063B2D]">Protocolar volante</h2>
                <p className="text-xs text-[#667871] mt-1">
                  Selecione entre {ticketPool.minDezenas} e {ticketPool.maxDezenas} dezenas (01 a {formatDezena(ticketPool.maxNumber)}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTicketError(null);
                  setSelectedNumbers(generateSurpresinha(ticketPool.minDezenas, ticketPool.maxNumber));
                }}
                className="focus-ring inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#063B2D] bg-[#F0F3F1] hover:bg-[#E1EAE5] rounded-lg whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                Surpresinha
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="ticket-pool" className="block text-xs font-medium text-[#4A5D56] mb-1">Bolão</label>
                <select
                  id="ticket-pool"
                  value={ticketPool.id}
                  onChange={(e) => {
                    setTicketPoolId(e.target.value);
                    setSelectedNumbers([]);
                    setTicketError(null);
                  }}
                  className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg bg-white"
                >
                  {pools.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.modality})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ticket-code" className="block text-xs font-medium text-[#4A5D56] mb-1">Código lotérica</label>
                <input
                  id="ticket-code"
                  type="text"
                  value={ticketCode}
                  onChange={(e) => setTicketCode(e.target.value)}
                  placeholder="CX-0491-2950F"
                  className="focus-ring w-full px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="ticket-label" className="block text-xs font-medium text-[#4A5D56] mb-1">Identificação do volante</label>
                <input
                  id="ticket-label"
                  type="text"
                  value={ticketLabel}
                  onChange={(e) => setTicketLabel(e.target.value)}
                  placeholder="Ex.: Volante 05 · Combinado"
                  className="focus-ring w-full px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[#4A5D56] mb-2">
                <span className="tabular-nums">{selectedNumbers.length} dezenas selecionadas</span>
                <span className="font-mono font-medium text-[#063B2D] tabular-nums">
                  {selectedNumbers.length >= ticketPool.minDezenas
                    ? `Custo oficial: ${formatCurrency(estimateTicketCost(ticketPool.modality, selectedNumbers.length))}`
                    : `Mínimo ${ticketPool.minDezenas} dezenas`}
                </span>
              </div>
              <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                {Array.from({ length: ticketPool.maxNumber }, (_, idx) => idx + 1).map((num) => {
                  const selected = selectedNumbers.includes(num);
                  return (
                    <button
                      key={num}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleNumber(num)}
                      className={`focus-ring h-9 rounded-md font-mono text-xs font-semibold tabular-nums transition-colors ${
                        selected
                          ? 'bg-[#063B2D] text-[#C9A96E]'
                          : 'bg-[#F6F7F6] text-[#10201B] hover:bg-[#E4ECE7]'
                      }`}
                    >
                      {formatDezena(num)}
                    </button>
                  );
                })}
              </div>
              {ticketError && <p className="text-xs text-[#B42318] mt-2">{ticketError}</p>}
            </div>

            <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#EDF1EE]">
              <button
                type="button"
                onClick={() => {
                  setSelectedNumbers([]);
                  setTicketError(null);
                }}
                className="text-xs font-medium text-[#667871] hover:text-[#10201B]"
              >
                Limpar volante
              </button>
              <button
                type="submit"
                className="focus-ring px-5 py-2.5 text-sm font-medium text-white bg-[#063B2D] rounded-lg hover:bg-[#08523F]"
              >
                Registrar volante
              </button>
            </div>
          </form>

          <aside className="lg:col-span-5 bg-white border border-[#DFE5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DFE5E1]">
              <h3 className="text-sm font-semibold text-[#10201B]">
                Volantes registrados ({tickets.filter((t) => t.poolId === ticketPool.id).length})
              </h3>
            </div>
            <div className="divide-y divide-[#EDF1EE] max-h-[540px] overflow-y-auto">
              {tickets
                .filter((t) => t.poolId === ticketPool.id)
                .map((ticket) => {
                  const matches = activeDrawNumbers.length > 0 ? checkTicketMatches(ticket.numbers, activeDrawNumbers) : [];
                  const matchSet = new Set(matches);
                  return (
                    <div key={ticket.id} className="p-4 space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-xs font-semibold text-[#10201B]">{ticket.label}</p>
                        <span className="font-mono text-xs text-[#063B2D] tabular-nums">
                          {activeDrawNumbers.length > 0 ? `${matches.length} acerto(s)` : formatCurrency(ticket.cost)}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-[#667871]">{ticket.lotericaCode}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {ticket.numbers.map((n) => (
                          <span
                            key={n}
                            className={`w-7 h-7 rounded-full font-mono text-[11px] font-semibold inline-flex items-center justify-center tabular-nums ${
                              matchSet.has(n)
                                ? 'bg-[#063B2D] text-[#F4C948] ring-2 ring-[#F4C948]/60'
                                : 'bg-[#F0F3F1] text-[#063B2D]'
                            }`}
                          >
                            {formatDezena(n)}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </div>
          </aside>

          {/* Apuração oficial e rateio proporcional */}
          <section className="lg:col-span-12 bg-white border border-[#DFE5E1] rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-lg bg-[#FDF8EC] text-[#9A6700] inline-flex items-center justify-center">
                <Trophy className="w-5 h-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-xl font-semibold text-[#063B2D]">Apuração oficial e rateio por cota</h3>
                <p className="text-xs text-[#667871]">
                  Informe as dezenas sorteadas e o prêmio líquido recebido para calcular a parte de cada participante confirmado.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveResult} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-6">
                <label htmlFor="draw-numbers-admin" className="block text-xs font-medium text-[#4A5D56] mb-1">
                  Dezenas sorteadas ({ticketPool.minDezenas} a 10 números)
                </label>
                <input
                  id="draw-numbers-admin"
                  type="text"
                  value={drawInput}
                  onChange={(e) => setDrawInput(e.target.value)}
                  placeholder={ticketPool.drawnNumbers?.map(formatDezena).join(' ') || 'Ex.: 04 11 18 27 34 42'}
                  className="focus-ring w-full px-3.5 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="net-prize-admin" className="block text-xs font-medium text-[#4A5D56] mb-1">
                  Prêmio líquido total (R$)
                </label>
                <input
                  id="net-prize-admin"
                  type="number"
                  min={0}
                  step="0.01"
                  value={netPrizeInput}
                  onChange={(e) => setNetPrizeInput(e.target.value)}
                  placeholder={ticketPool.netPrizeAmount ? String(ticketPool.netPrizeAmount) : '0.00'}
                  className="focus-ring w-full px-3.5 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={savingResult}
                  className="focus-ring w-full py-2.5 px-4 text-xs font-semibold text-[#062418] bg-[#F4C948] hover:bg-[#F7D56C] rounded-lg transition-colors disabled:opacity-60"
                >
                  {savingResult ? 'Publicando...' : 'Publicar resultado'}
                </button>
              </div>
            </form>

            {prizeSplit && effectiveNetPrize > 0 && (
              <div className="space-y-4 pt-4 border-t border-[#EDF1EE]">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl bg-[#F6F8F6] border border-[#DFE5E1]">
                    <p className="text-xs text-[#667871]">Valor líquido por cota</p>
                    <p className="font-mono text-xl font-semibold text-[#063B2D] tabular-nums mt-1">
                      {formatCurrency(prizeSplit.prizePerQuota)}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#F6F8F6] border border-[#DFE5E1]">
                    <p className="text-xs text-[#667871]">Cotas confirmadas no rateio</p>
                    <p className="font-mono text-xl font-semibold text-[#063B2D] tabular-nums mt-1">
                      {prizeSplit.confirmedQuotas} / {ticketPool.totalQuotas}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#F6F8F6] border border-[#DFE5E1]">
                    <p className="text-xs text-[#667871]">Total a distribuir</p>
                    <p className="font-mono text-xl font-semibold text-[#0A7A58] tabular-nums mt-1">
                      {formatCurrency(prizeSplit.distributedTotal)}
                    </p>
                  </div>
                </div>

                {prizeSplit.entries.length > 0 && (
                  <div className="overflow-x-auto border border-[#DFE5E1] rounded-xl">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#DFE5E1] text-left text-xs font-medium text-[#667871] bg-[#FAFBFB]">
                          <th className="py-2.5 px-4">Recibo</th>
                          <th className="py-2.5 px-4">Participante</th>
                          <th className="py-2.5 px-4 text-right">Cotas</th>
                          <th className="py-2.5 px-4 text-right">Fração</th>
                          <th className="py-2.5 px-4 text-right">Prêmio a receber</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF1EE]">
                        {prizeSplit.entries.map((entry) => (
                          <tr key={entry.participationId}>
                            <td className="py-2.5 px-4 font-mono text-xs text-[#063B2D]">{entry.receiptCode}</td>
                            <td className="py-2.5 px-4 font-medium text-[#10201B]">{entry.participantName}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">{entry.quotas}</td>
                            <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                              {entry.sharePercent.toFixed(4).replace('.', ',')}%
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#0A7A58] tabular-nums">
                              {formatCurrency(entry.prizeAmount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'team' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#DFE5E1] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-semibold text-[#063B2D]">Equipe e permissões</h2>
              <p className="text-sm text-[#4A5D56] mt-1">
                Seu identificador (UID) de acesso:{' '}
                <span className="font-mono text-xs text-[#10201B] break-all">{userUid || '—'}</span>
              </p>
            </div>
            {userUid && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(userUid);
                    setCopiedUid(true);
                    setTimeout(() => setCopiedUid(false), 2000);
                  } catch {
                    // ignore
                  }
                }}
                className="focus-ring inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#063B2D] border border-[#C9D3CE] rounded-lg hover:bg-[#F0F3F1] whitespace-nowrap shrink-0"
              >
                {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUid ? 'UID copiado' : 'Copiar meu UID'}
              </button>
            )}
          </div>

          {isPrimaryAdmin ? (
            <>
              <form onSubmit={handleAddCoordSubmit} className="bg-white border border-[#DFE5E1] rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-semibold text-[#10201B]">Autorizar novo coordenador</h3>
                <p className="text-xs text-[#667871]">
                  Peça para a pessoa criar conta uma vez na área do participante e copie o identificador (UUID) dela no painel Authentication do Supabase.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <input
                    type="text"
                    value={newCoordUid}
                    onChange={(e) => setNewCoordUid(e.target.value)}
                    placeholder="UID do usuário"
                    className="focus-ring px-3 py-2 text-sm font-mono border border-[#C9D3CE] rounded-lg"
                  />
                  <input
                    type="text"
                    value={newCoordLabel}
                    onChange={(e) => setNewCoordLabel(e.target.value)}
                    placeholder="Nome / função (ex.: Financeiro)"
                    className="focus-ring px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                  />
                  <input
                    type="email"
                    value={newCoordEmail}
                    onChange={(e) => setNewCoordEmail(e.target.value)}
                    placeholder="E-mail (opcional)"
                    className="focus-ring px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="focus-ring px-4 py-2 text-xs font-semibold text-white bg-[#063B2D] hover:bg-[#0A5A43] rounded-lg"
                >
                  Autorizar coordenador
                </button>
              </form>

              <div className="bg-white border border-[#DFE5E1] rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#DFE5E1]">
                  <h3 className="text-sm font-semibold text-[#10201B]">Coordenadores autorizados ({coordinators.length})</h3>
                </div>
                {coordinators.length === 0 ? (
                  <p className="p-6 text-sm text-[#667871]">Nenhum coordenador adicional cadastrado ainda.</p>
                ) : (
                  <div className="divide-y divide-[#EDF1EE]">
                    {coordinators.map((coord) => (
                      <div key={coord.uid} className="px-6 py-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#10201B]">{coord.label}</p>
                          <p className="font-mono text-xs text-[#667871] truncate">
                            {coord.uid}
                            {coord.email ? ` · ${coord.email}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await onRemoveCoordinator(coord.uid);
                            onNotify(ok ? `Acesso de "${coord.label}" removido.` : 'Falha ao remover coordenador.');
                          }}
                          className="focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B42318] border border-[#FECDCA] rounded-lg hover:bg-[#FEF3F2] whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Revogar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="bg-white border border-[#DFE5E1] rounded-xl p-6 text-sm text-[#4A5D56]">
              Somente o administrador principal pode autorizar ou revogar outros coordenadores.
            </div>
          )}
        </div>
      )}

      {activeTab === 'audit' && (
        <div className="bg-white border border-[#DFE5E1] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#DFE5E1]">
            <h2 className="text-sm font-semibold text-[#10201B]">Registro cronológico de eventos</h2>
            <p className="text-xs text-[#667871] mt-0.5">Ações de validação, criação de bolões e protocolo de volantes.</p>
          </div>
          <div className="divide-y divide-[#EDF1EE]">
            {auditLogs.map((log) => (
              <div key={log.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-[#10201B]">
                    {log.action} <span className="text-xs font-normal text-[#667871]">· {log.actor}</span>
                  </p>
                  <p className="text-xs text-[#4A5D56] mt-0.5">{log.detail}</p>
                </div>
                <span className="font-mono text-xs text-[#667871] tabular-nums whitespace-nowrap shrink-0">
                  {formatDateTime(log.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <AssistantDrawer
        role="admin"
        pools={pools}
        participations={participations}
        tickets={tickets}
        alerts={adminAlerts}
        financial={financial}
      />
    </WorkspaceShell>
  );
}
