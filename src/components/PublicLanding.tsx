import {
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  LayoutDashboard,
  Menu,
  Search,
  Share2,
  ShieldCheck,
  Ticket as TicketIcon,
  Wallet,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import type { LotteryModality, Participation, Pool, Ticket } from '../types/bolao';
import {
  calculatePoolMetrics,
  formatCompactCurrency,
  formatContestNumber,
  formatCurrency,
  formatDate,
  formatDezena,
  formatPoolDrawLabel,
} from '../utils/bolaoLogic';
import { BrandMark } from './BrandMark';
import { PoolStatusLabel } from './StatusLabel';

const LEDGER_IMG = '/src/assets/images/transparency_ledger_photo_1798671665407.jpg';

interface PublicLandingProps {
  pools: Pool[];
  participations: Participation[];
  tickets: Ticket[];
  userEmail?: string | null;
  onEnterParticipant: (poolId?: string, openReserve?: boolean) => void;
  onEnterAdmin: () => void;
  onInspectPool?: (pool: Pool) => void;
  onVerifyReceiptCode: (code: string) => Promise<boolean>;
  onOpenLegal: (tab: 'terms' | 'privacy') => void;
}

const FAQ_ITEMS = [
  {
    question: 'Como funciona a divisão de um eventual prêmio?',
    answer:
      'A divisão é estritamente proporcional ao número de cotas confirmadas de cada participante em relação ao total do bolão. A fração percentual exata consta no recibo individual.',
  },
  {
    question: 'Quando minha cota fica oficialmente garantida?',
    answer:
      'A cota é confirmada após a conferência do pagamento PIX pela coordenação. Assim que validada, o status muda para Confirmado e o recibo digital recebe a data de liquidação.',
  },
  {
    question: 'Posso conferir as dezenas jogadas antes do sorteio?',
    answer:
      'Sim. Todos os volantes registrados em lotérica ficam disponíveis no painel do participante e no comprovante do bolão, incluindo o código de protocolo da aposta.',
  },
  {
    question: 'Qual é o limite mínimo e máximo de cotas por pessoa?',
    answer:
      'Cada participante pode adquirir a partir de 1 cota até o limite de cotas ainda disponíveis no grupo escolhido, garantindo previsibilidade no fechamento da arrecadação.',
  },
];

function computeCountdown(targetIso: string): { days: string; hours: string; minutes: string; seconds: string } {
  const target = new Date(targetIso).getTime();
  const diff = Math.max(0, target - Date.now());
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  return {
    days: String(days),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

export function PublicLanding({
  pools,
  participations,
  tickets,
  userEmail,
  onEnterParticipant,
  onEnterAdmin,
  onInspectPool,
  onVerifyReceiptCode,
  onOpenLegal,
}: PublicLandingProps) {
  const [ledgerImgFailed, setLedgerImgFailed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [selectedModality, setSelectedModality] = useState<'Todas' | LotteryModality>('Todas');
  const [receiptQuery, setReceiptQuery] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('recibo') ?? '';
  });
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(() => computeCountdown('2027-01-01T11:00:00-03:00'));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown(computeCountdown('2027-01-01T11:00:00-03:00'));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const codeParam = new URLSearchParams(window.location.search).get('recibo')?.trim().toUpperCase();
    if (!codeParam) return;
    let cancelled = false;
    setLookupLoading(true);
    void onVerifyReceiptCode(codeParam)
      .then((found) => {
        if (!cancelled && !found) {
          setLookupMessage(`Nenhum registro localizado para "${codeParam}". Confira o código informado.`);
          const el = document.getElementById('transparencia');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      })
      .finally(() => {
        if (!cancelled) setLookupLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Only run once on initial mount for scanned QR URL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const summary = useMemo(() => {
    let totalCollected = 0;
    let totalConfirmedQuotas = 0;
    let totalAvailableQuotas = 0;
    for (const pool of pools) {
      const m = calculatePoolMetrics(pool, participations, tickets);
      totalCollected += m.confirmedAmount;
      totalConfirmedQuotas += m.confirmedQuotas;
      if (pool.status === 'Aberto') totalAvailableQuotas += m.availableQuotas;
    }
    const flagship = pools.find((p) => p.modality === 'Mega da Virada' && p.status === 'Aberto') ?? pools[0];
    return {
      totalCollected,
      totalConfirmedQuotas,
      totalAvailableQuotas,
      totalTickets: tickets.length,
      flagship,
      flagshipPrize: flagship ? flagship.estimatedPrize : 0,
    };
  }, [pools, participations, tickets]);

  const modalities = useMemo(() => {
    const set = new Set<LotteryModality>();
    pools.forEach((p) => set.add(p.modality));
    return ['Todas', ...Array.from(set)] as ('Todas' | LotteryModality)[];
  }, [pools]);

  const filteredPools = useMemo(() => {
    if (selectedModality === 'Todas') return pools;
    return pools.filter((p) => p.modality === selectedModality);
  }, [pools, selectedModality]);

  const handleModalitySelect = (mod: 'Todas' | LotteryModality) => {
    setSelectedModality(mod);
    const el = document.getElementById('boloes');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleReceiptLookup = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = receiptQuery.trim().toUpperCase();
    if (!cleaned) {
      setLookupMessage('Digite um número de recibo (ex.: REC-2026-123456) para verificar.');
      return;
    }
    setLookupLoading(true);
    setLookupMessage(null);
    try {
      const found = await onVerifyReceiptCode(cleaned);
      if (!found) {
        setLookupMessage(`Nenhum registro localizado para "${cleaned}". Confira o código informado.`);
      }
    } finally {
      setLookupLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#071A12] text-[#10201B] flex flex-col">
      {/* Dark Forest Top Bar Contract (3 clean zones) */}
      <header className="sticky top-0 z-40 bg-[#05160E]/95 backdrop-blur-md border-b border-white/10">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 h-[68px] flex items-center justify-between gap-8">
          <a href="#inicio" className="focus-ring rounded-md whitespace-nowrap shrink-0">
            <BrandMark inverted />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-white/80" aria-label="Navegação principal">
            <a href="#boloes" className="hover:text-[#F4C948] transition-colors whitespace-nowrap shrink-0">
              Bolões
            </a>
            <a href="#jogos" className="hover:text-[#F4C948] transition-colors whitespace-nowrap shrink-0">
              Volantes
            </a>
            <a href="#transparencia" className="hover:text-[#F4C948] transition-colors whitespace-nowrap shrink-0">
              Transparência
            </a>
            <a href="#duvidas" className="hover:text-[#F4C948] transition-colors whitespace-nowrap shrink-0">
              Dúvidas
            </a>
          </nav>

          <div className="hidden md:flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onEnterParticipant()}
              className="focus-ring px-5 py-2 text-sm font-semibold text-[#062418] bg-[#F4C948] rounded-lg hover:bg-[#F7D56C] transition-colors whitespace-nowrap shrink-0"
            >
              {userEmail ? 'Meu painel' : 'Entrar no painel'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileMenuOpen}
            className="focus-ring md:hidden p-2 text-white rounded-lg hover:bg-white/10"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <nav
            className="md:hidden border-t border-white/10 bg-[#062216] px-6 py-4 space-y-3"
            aria-label="Navegação móvel"
          >
            <a href="#boloes" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium text-white/90">
              Bolões
            </a>
            <a href="#jogos" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium text-white/90">
              Volantes
            </a>
            <a href="#transparencia" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium text-white/90">
              Transparência
            </a>
            <a href="#duvidas" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium text-white/90">
              Dúvidas
            </a>
            <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterParticipant();
                }}
                className="w-full py-2.5 text-sm font-semibold text-[#062418] bg-[#F4C948] rounded-lg"
              >
                Acessar painel
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterAdmin();
                }}
                className="w-full py-2 text-sm font-medium text-white border border-white/20 rounded-lg"
              >
                Área administrativa
              </button>
            </div>
          </nav>
        )}
      </header>

      {/* Modality Selector Strip (inspired by reference template) */}
      <div className="bg-[#EEF3F0] border-b border-[#D6E0DA]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-2.5 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="hidden sm:flex flex-col shrink-0 pr-4 border-r border-[#CFDAD3]">
            <span className="text-xs font-semibold text-[#063B2D] whitespace-nowrap">Modalidades</span>
            <span className="text-[11px] text-[#556B62] whitespace-nowrap">{pools.length} carteiras cadastradas</span>
          </div>
          <div className="flex items-center gap-2 shrink-0" role="tablist" aria-label="Filtrar por modalidade">
            {modalities.map((mod) => {
              const active = selectedModality === mod;
              return (
                <button
                  key={mod}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleModalitySelect(mod)}
                  className={`focus-ring px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#063B2D] text-white border-[#063B2D]'
                      : 'bg-white text-[#10201B] border-[#D6E0DA] hover:border-[#0A7A58] hover:text-[#063B2D]'
                  }`}
                >
                  {mod}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onEnterAdmin}
            className="hidden lg:inline-flex items-center gap-1.5 text-xs font-semibold text-[#063B2D] hover:text-[#0A7A58] whitespace-nowrap shrink-0"
          >
            Administração
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <main id="inicio" className="flex-1">
        {/* Dramatic Rounded Emerald & Gold Hero Banner (reference template centerpiece) */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-8">
          <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-[#06432F] via-[#085E40] to-[#0B7D52] border border-[#F4C948]/25 shadow-2xl px-6 py-10 sm:px-10 sm:py-12 lg:px-12 lg:py-14">
            {/* Subtle architectural geometric rings motif */}
            <svg
              aria-hidden="true"
              viewBox="0 0 800 500"
              className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.10]"
              preserveAspectRatio="xMidYMid slice"
            >
              <circle cx="640" cy="240" r="210" fill="none" stroke="#F4C948" strokeWidth="1.2" />
              <circle cx="640" cy="240" r="320" fill="none" stroke="#FFFFFF" strokeWidth="0.9" />
              <circle cx="140" cy="420" r="260" fill="none" stroke="#FFFFFF" strokeWidth="0.8" />
            </svg>

            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
              {/* Left Hero Copy */}
              <div className="lg:col-span-5 flex flex-col justify-center">
                <p className="text-[12px] font-semibold tracking-[0.04em] text-[#F4C948] mb-3">
                  Prêmio bilionário · Mega da Virada 2026 · Concurso 3.100
                </p>
                <h1 className="font-display font-bold text-white leading-[1.05] tracking-[-0.02em] text-[clamp(2.4rem,4vw,3.5rem)]">
                  Bolão Inteligente
                </h1>
                <p className="mt-4 text-[15px] sm:text-[16px] leading-[1.6] text-white/85 max-w-[46ch]">
                  Organize cotas com pagamento PIX identificado, validação nominal pela coordenação, volantes
                  protocolados e recibo digital em um só lugar.
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onEnterParticipant(summary.flagship?.id, true)}
                    className="focus-ring inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#062418] bg-[#F4C948] rounded-xl hover:bg-[#F7D56C] transition-colors whitespace-nowrap"
                  >
                    Reservar cota
                    <ArrowDown className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <a
                    href="#transparencia"
                    className="focus-ring inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-white bg-white/10 border border-white/20 rounded-xl hover:bg-white/16 transition-colors whitespace-nowrap"
                  >
                    Conferir recibo
                  </a>
                </div>
              </div>

              {/* Right Dual Highlight Cards (Countdown + Executive Live Summary) */}
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
                {/* Card 1: Mega da Virada Countdown */}
                <div className="sm:col-span-7 rounded-2xl bg-[#042A1D]/72 backdrop-blur-sm border border-[#F4C948]/45 p-6 flex flex-col justify-between">
                  <div>
                    <p className="text-[11px] font-semibold tracking-[0.05em] text-[#F4C948]">
                      Prêmio bilionário · Concurso 3.100
                    </p>
                    <h2 className="font-display text-2xl font-semibold text-white mt-1.5">
                      Mega da Virada 2026
                    </h2>
                    <p className="text-sm font-medium text-white/90 mt-1">
                      Prêmio estimado de <strong className="text-[#F4C948]">R$ 1 bilhão</strong>
                    </p>
                    <p className="text-xs text-white/70 mt-3.5 mb-2">Contagem para o sorteio</p>
                    <div
                      className="grid grid-cols-4 gap-2"
                      aria-label="Contagem regressiva para o sorteio da Mega da Virada"
                    >
                      {[
                        { value: countdown.days, label: 'dias' },
                        { value: countdown.hours, label: 'horas' },
                        { value: countdown.minutes, label: 'min' },
                        { value: countdown.seconds, label: 'seg' },
                      ].map((unit) => (
                        <div
                          key={unit.label}
                          className="rounded-xl bg-[#063B2D] border border-white/12 py-2.5 px-1.5 text-center"
                        >
                          <p className="font-mono text-xl sm:text-2xl font-semibold text-white tabular-nums leading-none">
                            {unit.value}
                          </p>
                          <p className="text-[11px] text-white/65 mt-1">{unit.label}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3.5 space-y-1 text-xs text-white/80 tabular-nums">
                      <p>
                        Valor total estimado:{' '}
                        <strong className="text-[#F4C948] font-mono">
                          {formatCurrency(Math.max(summary.flagshipPrize, 1_000_000_000))}
                        </strong>
                      </p>
                      <p>
                        Concurso: <strong className="text-white font-mono">3.100</strong> · Sorteio:{' '}
                        <strong className="text-white">1º de janeiro de 2027, às 11h</strong>
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => onEnterParticipant(summary.flagship?.id, true)}
                      className="focus-ring w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-[#062418] bg-[#F4C948] hover:bg-[#F7D56C] rounded-xl transition-colors"
                    >
                      Participar via PIX
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <a
                      href="#boloes"
                      className="focus-ring w-full inline-flex items-center justify-center gap-2 py-2 px-4 text-xs font-medium text-white/90 border border-white/20 hover:bg-white/10 rounded-xl transition-colors"
                    >
                      Ver cotas disponíveis ({summary.totalAvailableQuotas})
                    </a>
                  </div>
                </div>

                {/* Card 2: Consolidated Live Figures */}
                <div className="sm:col-span-5 rounded-2xl bg-[#042A1D]/62 backdrop-blur-sm border border-white/15 p-6 flex flex-col justify-between">
                  <div>
                    <p className="text-[11px] font-semibold tracking-[0.05em] text-[#C9A96E]">
                      Painel consolidado
                    </p>
                    <h2 className="font-display text-xl font-semibold text-white mt-1.5">
                      Resumo em tempo real
                    </h2>
                    <dl className="mt-5 space-y-3.5 text-sm divide-y divide-white/10">
                      <div className="pt-1">
                        <dt className="text-xs text-white/70">Total confirmado</dt>
                        <dd className="font-mono text-xl font-semibold text-[#F4C948] tabular-nums mt-0.5 whitespace-nowrap">
                          {formatCurrency(summary.totalCollected)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 pt-3">
                        <dt className="text-xs text-white/70 whitespace-nowrap">Cotas confirmadas</dt>
                        <dd className="font-mono text-base font-semibold text-white tabular-nums">
                          {summary.totalConfirmedQuotas}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 pt-3">
                        <dt className="text-xs text-white/70 whitespace-nowrap">Jogos protocolados</dt>
                        <dd className="font-mono text-base font-semibold text-white tabular-nums">
                          {summary.totalTickets}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <button
                    type="button"
                    onClick={onEnterAdmin}
                    className="focus-ring mt-6 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-[#062418] bg-[#E8C96D] hover:bg-[#F4C948] rounded-xl transition-colors"
                  >
                    Painel administrativo
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Light Contrasting Surface Hub (matching reference page transition) */}
        <div className="bg-[#F6F8F6] rounded-t-[28px] mt-2 border-t border-white/15">
          {/* Active Pools Section */}
          <section id="boloes" className="scroll-mt-20 max-w-7xl mx-auto px-5 sm:px-6 pt-14 pb-16">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-xs font-semibold text-[#0A7A58] mb-1.5">Carteiras disponíveis</p>
                <h2 className="font-display text-3xl font-semibold text-[#063B2D] tracking-[-0.015em]">
                  Qual bolão você deseja participar?
                </h2>
              </div>
              {selectedModality !== 'Todas' && (
                <button
                  type="button"
                  onClick={() => setSelectedModality('Todas')}
                  className="text-xs font-semibold text-[#063B2D] underline underline-offset-4 hover:text-[#0A7A58]"
                >
                  Mostrar todas as modalidades
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredPools.map((pool) => {
                const metrics = calculatePoolMetrics(pool, participations, tickets);
                const isOpen = pool.status === 'Aberto' && metrics.availableQuotas > 0;
                return (
                  <article
                    key={pool.id}
                    className="bg-white border border-[#DCE4DF] rounded-2xl p-6 flex flex-col justify-between transition-colors hover:border-[#0A7A58]/60"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3 text-xs text-[#556B62]">
                        <span>
                          {pool.modality} · Conc. {formatContestNumber(pool.contestNumber)}
                        </span>
                        <PoolStatusLabel status={pool.status} />
                      </div>
                      <h3 className="font-display text-xl font-semibold text-[#063B2D] mt-2.5 leading-snug">
                        {pool.name}
                      </h3>
                      <p className="text-sm text-[#4A5D56] mt-2 leading-relaxed">{pool.description}</p>

                      <div className="mt-5 pt-4 border-t border-[#EDF1EE] space-y-2.5">
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="text-[#556B62]">Valor por cota</span>
                          <span className="font-mono font-semibold text-[#063B2D] tabular-nums">
                            {formatCurrency(pool.quotaPrice)}
                          </span>
                        </div>
                        {(pool.organizationFee ?? 0) > 0 && (
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="text-[#556B62]">Taxa única por bolão</span>
                            <span className="font-mono font-medium text-[#10201B] tabular-nums">
                              {formatCurrency(pool.organizationFee ?? 0)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="text-[#556B62]">Sorteio previsto</span>
                          <span className="text-[#10201B] tabular-nums">{formatPoolDrawLabel(pool)}</span>
                        </div>
                        <div className="pt-1">
                          <div className="flex items-baseline justify-between gap-2 text-xs text-[#4A5D56] mb-1.5 tabular-nums">
                            <span>
                              {metrics.confirmedQuotas} de {pool.totalQuotas} cotas confirmadas
                            </span>
                            <span className="font-mono font-semibold text-[#063B2D]">{metrics.progressPercent}%</span>
                          </div>
                          <div className="h-2 w-full bg-[#EBF1ED] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#0A7A58] rounded-full transition-transform duration-300 origin-left"
                              style={{ transform: `scaleX(${Math.max(0.01, metrics.progressPercent / 100)})` }}
                            />
                          </div>
                          <p className="text-xs text-[#556B62] mt-2 tabular-nums">
                            {metrics.availableQuotas} cotas disponíveis
                            {metrics.validatingQuotas > 0 ? ` · ${metrics.validatingQuotas} em validação` : ''}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onEnterParticipant(pool.id, isOpen)}
                        className={`focus-ring flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap ${
                          isOpen
                            ? 'bg-[#063B2D] text-white hover:bg-[#0A5A43]'
                            : 'bg-[#EEF3F0] text-[#063B2D] hover:bg-[#E0E9E4]'
                        }`}
                      >
                        {isOpen ? 'Reservar cota' : 'Ver jogos registrados'}
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                      {onInspectPool && (
                        <button
                          type="button"
                          onClick={() => onInspectPool(pool)}
                          aria-label={`Detalhes e link compartilhável de ${pool.name}`}
                          title="Detalhes e compartilhar"
                          className="focus-ring inline-flex items-center justify-center p-2.5 text-[#063B2D] bg-[#EEF3F0] hover:bg-[#E0E9E4] rounded-xl transition-colors shrink-0"
                        >
                          <Share2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Registered Pool Tickets Highlight (modeled after reference's Últimos resultados grid) */}
          <section id="jogos" className="scroll-mt-20 bg-white border-y border-[#DCE4DF]">
            <div className="max-w-7xl mx-auto px-5 sm:px-6 py-14 lg:py-16">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <p className="text-xs font-semibold text-[#0A7A58] mb-1.5">Apostas oficiais</p>
                  <h2 className="font-display text-3xl font-semibold text-[#063B2D] tracking-[-0.015em]">
                    Últimos volantes protocolados
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterParticipant(undefined, false)}
                  className="focus-ring inline-flex items-center gap-1.5 text-sm font-semibold text-[#063B2D] hover:text-[#0A7A58] whitespace-nowrap"
                >
                  Conferir todos os jogos
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {tickets.slice(0, 6).map((ticket) => {
                  const pool = pools.find((p) => p.id === ticket.poolId);
                  return (
                    <article
                      key={ticket.id}
                      className="bg-[#F9FBFA] border border-[#DCE4DF] rounded-2xl p-5 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-[#556B62]">
                          <strong className="font-semibold text-[#063B2D]">{pool?.modality ?? 'Loteria'}</strong>
                          <span className="font-mono">{ticket.lotericaCode}</span>
                        </div>
                        <p className="text-xs text-[#556B62] mt-1">{ticket.label}</p>

                        <div className="flex flex-wrap gap-1.5 mt-4" aria-label="Dezenas do volante">
                          {ticket.numbers.map((n) => (
                            <span
                              key={n}
                              className="w-8 h-8 rounded-full bg-[#063B2D] text-[#F4C948] font-mono text-xs font-semibold inline-flex items-center justify-center tabular-nums"
                            >
                              {formatDezena(n)}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-5 pt-3.5 border-t border-[#E4EBE6] flex items-center justify-between text-xs">
                        <span className="text-[#556B62] font-mono tabular-nums">{formatCurrency(ticket.cost)}</span>
                        <button
                          type="button"
                          onClick={() => onEnterParticipant(ticket.poolId, false)}
                          className="focus-ring font-semibold text-[#063B2D] hover:text-[#0A7A58] inline-flex items-center gap-1"
                        >
                          Ver no painel
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Transparency & Live Receipt Verifier */}
          <section id="transparencia" className="scroll-mt-20 max-w-7xl mx-auto px-5 sm:px-6 py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6">
                <div className="h-full min-h-[260px] rounded-2xl overflow-hidden border border-[#DCE4DF] bg-[#E8ECE9]">
                  {!ledgerImgFailed ? (
                    <img
                      src={LEDGER_IMG}
                      alt="Pasta verde-esmeralda com envelopes de arquivo e recibos organizados sobre mesa clara"
                      referrerPolicy="no-referrer"
                      onError={() => setLedgerImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-[#4A5D56]">
                      <ShieldCheck className="w-8 h-8 text-[#0A7A58] mb-2" />
                      Arquivo auditável de comprovantes e bilhetes
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold text-[#0A7A58] mb-2">Transparência verificável</p>
                <h2 className="font-display text-3xl font-semibold text-[#063B2D] tracking-[-0.015em]">
                  Confira qualquer recibo emitido pela plataforma
                </h2>
                <p className="text-sm lg:text-[15px] text-[#4A5D56] leading-relaxed mt-3.5">
                  Cada participação confirmada recebe número sequencial e código de verificação próprio. Pesquise o
                  número do recibo abaixo para visualizar a fração exata, a data de validação e os volantes vinculados.
                </p>

                <form onSubmit={handleReceiptLookup} className="mt-6 space-y-3" noValidate>
                  <label htmlFor="receipt-lookup" className="block text-xs font-medium text-[#4A5D56]">
                    Número do recibo ou código de verificação
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Search
                        className="w-4 h-4 text-[#667871] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="receipt-lookup"
                        type="text"
                        value={receiptQuery}
                        onChange={(e) => {
                          setReceiptQuery(e.target.value);
                          if (lookupMessage) setLookupMessage(null);
                        }}
                        placeholder="Ex.: REC-2026-1041"
                        className="focus-ring w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#C9D3CE] rounded-xl placeholder:text-[#8A9993] font-mono"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={lookupLoading}
                      className="focus-ring px-5 py-2.5 text-sm font-semibold text-white bg-[#063B2D] rounded-xl hover:bg-[#0A5A43] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      {lookupLoading ? 'Verificando...' : 'Conferir recibo'}
                    </button>
                  </div>
                  {lookupMessage ? (
                    <p className="text-xs text-[#B42318]" role="alert">
                      {lookupMessage}
                    </p>
                  ) : (
                    <p className="text-xs text-[#556B62]">
                      Consulta protegida: exibe apenas situação, cotas e código de autenticidade (sem dados pessoais).
                    </p>
                  )}
                </form>
              </div>
            </div>
          </section>

          {/* Continue no hub (inspired by reference bottom tool cards) */}
          <section className="max-w-7xl mx-auto px-5 sm:px-6 py-12 border-t border-[#DCE4DF]">
            <div className="mb-8">
              <p className="text-xs font-semibold text-[#0A7A58] mb-1.5">Da reserva à conferência</p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#063B2D]">Continue no painel</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  title: 'Reservar cotas',
                  subtitle: 'Checkout PIX identificado',
                  icon: <Wallet className="w-5 h-5 text-[#063B2D]" aria-hidden="true" />,
                  action: () => onEnterParticipant(summary.flagship?.id, true),
                },
                {
                  title: 'Meus recibos',
                  subtitle: 'Comprovantes auditáveis',
                  icon: <FileCheck2 className="w-5 h-5 text-[#063B2D]" aria-hidden="true" />,
                  action: () => onEnterParticipant(),
                },
                {
                  title: 'Conferir volantes',
                  subtitle: 'Compare dezenas sorteadas',
                  icon: <TicketIcon className="w-5 h-5 text-[#063B2D]" aria-hidden="true" />,
                  action: () => onEnterParticipant(undefined, false),
                },
                {
                  title: 'Administração',
                  subtitle: 'Validação PIX e relatórios',
                  icon: <LayoutDashboard className="w-5 h-5 text-[#063B2D]" aria-hidden="true" />,
                  action: onEnterAdmin,
                },
              ].map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={card.action}
                  className="focus-ring text-left bg-white border border-[#DCE4DF] rounded-2xl p-5 hover:border-[#0A7A58] transition-colors flex flex-col justify-between gap-4"
                >
                  <span className="w-10 h-10 rounded-xl bg-[#ECF6F2] inline-flex items-center justify-center">
                    {card.icon}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#063B2D]">{card.title}</p>
                    <p className="text-xs text-[#556B62] mt-0.5">{card.subtitle}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* FAQ Section */}
          <section id="duvidas" className="scroll-mt-20 max-w-4xl mx-auto px-5 sm:px-6 py-16 border-t border-[#DCE4DF]">
            <div className="mb-8">
              <p className="text-xs font-semibold text-[#0A7A58] mb-1.5">Perguntas frequentes</p>
              <h2 className="font-display text-3xl font-semibold text-[#063B2D]">Esclarecimentos essenciais</h2>
            </div>

            <div className="divide-y divide-[#DCE4DF] border-y border-[#DCE4DF] bg-white rounded-2xl px-6">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.question}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="focus-ring w-full py-5 flex items-center justify-between gap-4 text-left"
                    >
                      <span className="text-[15px] font-medium text-[#10201B]">{item.question}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#667871] shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isOpen && (
                      <p className="pb-5 text-sm text-[#4A5D56] leading-relaxed max-w-[68ch]">
                        {item.answer}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </main>

      {/* Dark Forest Footer */}
      <footer className="bg-[#05160E] border-t border-white/10 text-white">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <BrandMark inverted showEmblem={false} />
            <p className="text-xs text-white/65 mt-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#F4C948]" aria-hidden="true" />
              Gestão coletiva independente · Sem vínculo oficial com a Caixa Econômica Federal · Maiores de 18 anos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-white/75">
            <button type="button" onClick={() => onEnterParticipant()} className="hover:text-[#F4C948] transition-colors">
              Painel do participante
            </button>
            <button type="button" onClick={onEnterAdmin} className="hover:text-[#F4C948] transition-colors">
              Administração
            </button>
            <button type="button" onClick={() => onOpenLegal('terms')} className="hover:text-[#F4C948] transition-colors">
              Termos de Uso
            </button>
            <button type="button" onClick={() => onOpenLegal('privacy')} className="hover:text-[#F4C948] transition-colors">
              Privacidade (LGPD)
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
