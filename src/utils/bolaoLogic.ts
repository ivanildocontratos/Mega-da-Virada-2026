import { z } from 'zod';
import type {
  AdminAlert,
  FinancialBreakdown,
  LotteryModality,
  Participation,
  PaymentStatus,
  Pool,
  PoolMetrics,
  Ticket,
} from '../types/bolao';

export const DEFAULT_ORGANIZATION_FEE = 0;

export const OFFICIAL_RECEIPT_DISCLAIMER =
  'Este documento comprova a participação no acordo coletivo identificado. Não substitui o comprovante oficial da aposta emitido pela CAIXA.';

export function isPendingPaymentStatus(status: PaymentStatus): boolean {
  return (
    status === 'Em validação' ||
    status === 'Em análise' ||
    status === 'Comprovante enviado' ||
    status === 'Aguardando PIX' ||
    status === 'Aguardando pagamento'
  );
}

export function isClosedPaymentStatus(status: PaymentStatus): boolean {
  return status === 'Rejeitado' || status === 'Estornado';
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatCompactCurrency(value: number): string {
  if (value >= 1_000_000_000) {
    const bi = value / 1_000_000_000;
    const formatted = Number.isInteger(bi) ? String(bi) : bi.toFixed(1).replace('.', ',');
    return `R$ ${formatted} bi`;
  }
  if (value >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toFixed(0)} mi`;
  }
  return formatCurrency(value);
}

export function formatContestNumber(contestNumber: string): string {
  const digits = contestNumber.replace(/\D/g, '');
  if (!digits) return contestNumber;
  return new Intl.NumberFormat('pt-BR').format(Number(digits));
}

export function formatPoolDrawLabel(pool: Pick<Pool, 'modality' | 'contestNumber' | 'drawDate'>): string {
  const digits = pool.contestNumber.replace(/\D/g, '');
  if (pool.modality === 'Mega da Virada' && pool.drawDate === '2027-01-01' && digits === '3100') {
    return '1º de janeiro de 2027, às 11h';
  }
  return formatDate(pool.drawDate);
}

export function formatDate(isoOrDate: string): string {
  if (!isoOrDate) return '—';
  const normalized = isoOrDate.length === 10 ? `${isoOrDate}T12:00:00` : isoOrDate;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateTimeBrasilia(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatQuotaLabel(quotas: number, startNumber?: number): string {
  const safeQuotas = Math.max(1, Math.floor(quotas));
  const start = Math.max(1, Math.floor(startNumber ?? 1));
  const end = start + safeQuotas - 1;
  const pad = (n: number) => String(n).padStart(3, '0');
  return safeQuotas === 1 ? pad(start) : `${pad(start)}–${pad(end)}`;
}

export function formatDezena(num: number): string {
  return String(num).padStart(2, '0');
}

export function calculateQuotaTotals(
  pool: Pick<Pool, 'quotaPrice' | 'totalQuotas' | 'estimatedPrize' | 'organizationFee'>,
  quotas: number,
  options?: { chargeOrganizationFee?: boolean },
): {
  quotasAmount: number;
  organizationFee: number;
  totalAmount: number;
  sharePercent: number;
  estimatedPrizeShare: number;
} {
  const safeQuotas = Math.max(0, Math.floor(quotas));
  const quotasCents = Math.round(safeQuotas * pool.quotaPrice * 100);
  const feeUnitCents = Math.round(Math.max(0, pool.organizationFee ?? 0) * 100);
  const shouldChargeFee = safeQuotas > 0 && options?.chargeOrganizationFee !== false;
  const organizationFeeCents = shouldChargeFee ? feeUnitCents : 0;
  const totalCents = quotasCents + organizationFeeCents;
  const sharePercent = pool.totalQuotas > 0 ? (safeQuotas / pool.totalQuotas) * 100 : 0;
  const estimatedPrizeShare = pool.totalQuotas > 0 ? (safeQuotas / pool.totalQuotas) * pool.estimatedPrize : 0;
  return {
    quotasAmount: Number((quotasCents / 100).toFixed(2)),
    organizationFee: Number((organizationFeeCents / 100).toFixed(2)),
    totalAmount: Number((totalCents / 100).toFixed(2)),
    sharePercent,
    estimatedPrizeShare,
  };
}

export function calculatePoolMetrics(
  pool: Pool,
  participations: Participation[],
  tickets: Ticket[],
): PoolMetrics {
  const poolParts = participations.filter((p) => p.poolId === pool.id);
  const poolTickets = tickets.filter((t) => t.poolId === pool.id);

  let confirmedQuotas = 0;
  let validatingQuotas = 0;
  let confirmedAmount = 0;
  let confirmedQuotasAmount = 0;
  let confirmedFeesAmount = 0;

  if (poolParts.length > 0) {
    for (const p of poolParts) {
      if (p.status === 'Confirmado') {
        confirmedQuotas += p.quotas;
        confirmedAmount += p.totalAmount;
        const pFee = p.organizationFee ?? 0;
        const pQuotasAmt = p.quotasAmount ?? Math.max(0, p.totalAmount - pFee);
        confirmedQuotasAmount += pQuotasAmt;
        confirmedFeesAmount += pFee;
      } else if (isPendingPaymentStatus(p.status)) {
        validatingQuotas += p.quotas;
      }
    }
  } else {
    confirmedQuotas = Math.max(0, Number(pool.confirmedQuotas ?? 0));
    validatingQuotas = Math.max(0, Number(pool.validatingQuotas ?? 0));
    confirmedAmount = Math.max(0, Number(pool.confirmedAmount ?? 0));
    confirmedFeesAmount = Math.max(0, Number(pool.confirmedFees ?? 0));
    confirmedQuotasAmount = Math.max(0, confirmedAmount - confirmedFeesAmount);
  }

  const availableQuotas = Math.max(0, pool.totalQuotas - confirmedQuotas - validatingQuotas);
  const targetAmount = Number((pool.totalQuotas * pool.quotaPrice).toFixed(2));
  const progressPercent =
    pool.totalQuotas > 0 ? Math.min(100, Math.round((confirmedQuotas / pool.totalQuotas) * 100)) : 0;
  const totalTicketsCost = poolTickets.reduce((acc, t) => acc + t.cost, 0);

  return {
    confirmedQuotas,
    validatingQuotas,
    availableQuotas,
    confirmedAmount: Number(confirmedAmount.toFixed(2)),
    confirmedQuotasAmount: Number(confirmedQuotasAmount.toFixed(2)),
    confirmedFeesAmount: Number(confirmedFeesAmount.toFixed(2)),
    targetAmount,
    progressPercent,
    totalTicketsCost: Number(totalTicketsCost.toFixed(2)),
    ticketsCount: poolTickets.length,
    participantsCount: new Set(
      poolParts.filter((p) => !isClosedPaymentStatus(p.status)).map((p) => p.participantEmail.toLowerCase()),
    ).size,
  };
}

export const reservationSchema = z.object({
  poolId: z.string().min(1, 'Selecione um bolão.'),
  participantName: z.string().trim().min(3, 'Informe seu nome completo (mínimo 3 caracteres).'),
  participantEmail: z.string().trim().email('Informe um e-mail válido.'),
  participantPhone: z.string().trim().min(8, 'Informe um telefone ou WhatsApp válido.'),
  quotas: z.number().int().min(1, 'Reserve ao menos 1 cota.'),
  pixReference: z.string().trim().min(4, 'Informe o código ou identificador do comprovante PIX.'),
  acceptedTerms: z.boolean().refine((v) => v === true, 'Confirme a leitura dos Termos de Uso e da Política de Privacidade (LGPD).'),
});

export type ReservationInput = z.infer<typeof reservationSchema>;

export function validateReservationInput(
  input: ReservationInput,
  availableQuotas: number,
): { success: true; data: ReservationInput } | { success: false; errors: Record<string, string> } {
  const parsed = reservationSchema.safeParse(input);
  const errors: Record<string, string> = {};

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!errors[key]) errors[key] = issue.message;
    }
  }

  if (input.quotas > availableQuotas) {
    errors.quotas =
      availableQuotas === 0
        ? 'Não há cotas disponíveis neste bolão.'
        : `Quantidade acima do disponível (${availableQuotas} cotas restantes).`;
  }

  if (Object.keys(errors).length > 0) {
    return { success: false, errors };
  }
  return { success: true, data: parsed.success ? parsed.data : input };
}

export const createPoolSchema = z.object({
  name: z.string().trim().min(4, 'Nome do bolão deve ter ao menos 4 caracteres.'),
  modality: z.enum(['Mega da Virada', 'Mega-Sena', 'Quina'] as const),
  contestNumber: z.string().trim().min(2, 'Informe o número do concurso.'),
  drawDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe uma data de sorteio válida.'),
  estimatedPrize: z.number().positive('O prêmio estimado deve ser maior que zero.'),
  quotaPrice: z.number().positive('O valor da cota deve ser maior que zero.'),
  organizationFee: z.number().min(0, 'A taxa não pode ser negativa.').max(1000, 'Taxa máxima de R$ 1.000,00.').optional(),
  totalQuotas: z.number().int().min(2, 'O bolão precisa ter ao menos 2 cotas.').max(1000, 'Limite máximo de 1.000 cotas.'),
  pixKey: z.string().trim().min(5, 'Informe uma chave PIX válida.'),
  pixHolder: z.string().trim().min(3, 'Informe o nome do favorecido PIX.').max(160).optional(),
  description: z.string().trim().min(10, 'Descreva brevemente o objetivo do bolão.'),
});

export type CreatePoolInput = z.infer<typeof createPoolSchema>;

export function getModalityConfig(modality: LotteryModality): {
  maxNumber: number;
  minDezenas: number;
  maxDezenas: number;
  baseBetPrice: number;
} {
  if (modality === 'Quina') {
    return { maxNumber: 80, minDezenas: 5, maxDezenas: 15, baseBetPrice: 2.5 };
  }
  return { maxNumber: 60, minDezenas: 6, maxDezenas: 15, baseBetPrice: 5.0 };
}

export function validateTicketNumbers(
  numbers: number[],
  minDezenas: number,
  maxDezenas: number,
  maxNumber: number,
): { valid: boolean; error?: string; sorted: number[] } {
  const unique = Array.from(new Set(numbers));
  if (unique.length !== numbers.length) {
    return { valid: false, error: 'Não é permitido repetir dezenas no mesmo volante.', sorted: [] };
  }
  if (unique.some((n) => !Number.isInteger(n) || n < 1 || n > maxNumber)) {
    return {
      valid: false,
      error: `Todas as dezenas devem ser inteiros entre 01 e ${formatDezena(maxNumber)}.`,
      sorted: [],
    };
  }
  if (unique.length < minDezenas) {
    return {
      valid: false,
      error: `Selecione ao menos ${minDezenas} dezenas para registrar este jogo.`,
      sorted: [],
    };
  }
  if (unique.length > maxDezenas) {
    return {
      valid: false,
      error: `Este bolão aceita no máximo ${maxDezenas} dezenas por volante.`,
      sorted: [],
    };
  }
  return { valid: true, sorted: [...unique].sort((a, b) => a - b) };
}

function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let result = 1;
  for (let i = 1; i <= k; i += 1) {
    result = (result * (n - i + 1)) / i;
  }
  return Math.round(result);
}

export function estimateTicketCost(modality: LotteryModality, dezenasCount: number): number {
  const config = getModalityConfig(modality);
  const games = combinations(dezenasCount, config.minDezenas);
  return Number((games * config.baseBetPrice).toFixed(2));
}

export function generateSurpresinha(count: number, maxNumber: number): number[] {
  const pool = Array.from({ length: maxNumber }, (_, idx) => idx + 1);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, maxNumber)).sort((a, b) => a - b);
}

export function generateAuditCode(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const part1 = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  let hash2 = 5381;
  for (let i = seed.length - 1; i >= 0; i -= 1) {
    hash2 = (hash2 * 33) ^ seed.charCodeAt(i);
  }
  const part2 = (hash2 >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${part1.slice(0, 4)}-${part1.slice(4, 8)}-${part2.slice(0, 4)}`;
}

function emvField(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

function normalizeAscii(value: string, maxLen: number): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 .\-]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, maxLen);
}

export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function generatePixPayload(
  pixKey: string,
  amount: number,
  receiptCode: string,
  merchantName = 'BOLAO INTELIGENTE',
  merchantCity = 'SAO PAULO',
): string {
  const key = pixKey.trim().slice(0, 77);
  const gui = emvField('00', 'br.gov.bcb.pix');
  const keyField = emvField('01', key);
  const merchantAccount = emvField('26', `${gui}${keyField}`);
  const cleanAmount = amount > 0 ? emvField('54', amount.toFixed(2)) : '';
  const txid = receiptCode.replace(/[^A-Z0-9]/gi, '').slice(0, 25).toUpperCase() || '***';
  const additionalData = emvField('62', emvField('05', txid));
  const safeName = normalizeAscii(merchantName, 25) || 'BOLAO INTELIGENTE';
  const safeCity = normalizeAscii(merchantCity, 15) || 'SAO PAULO';

  const body =
    emvField('00', '01') +
    merchantAccount +
    emvField('52', '0000') +
    emvField('53', '986') +
    cleanAmount +
    emvField('58', 'BR') +
    emvField('59', safeName) +
    emvField('60', safeCity) +
    additionalData +
    '6304';

  return `${body}${computeCrc16Ccitt(body)}`;
}

export interface PrizeSplitEntry {
  participationId: string;
  receiptCode: string;
  participantName: string;
  quotas: number;
  sharePercent: number;
  prizeAmount: number;
}

export function calculatePrizeDistribution(
  totalQuotas: number,
  confirmedParticipations: Participation[],
  netPrizeAmount: number,
): {
  prizePerQuota: number;
  confirmedQuotas: number;
  distributedTotal: number;
  entries: PrizeSplitEntry[];
} {
  const safeNet = Math.max(0, Number.isFinite(netPrizeAmount) ? netPrizeAmount : 0);
  const netCents = Math.round(safeNet * 100);
  const divisor = totalQuotas > 0 ? totalQuotas : 1;
  const confirmed = confirmedParticipations.filter((p) => p.status === 'Confirmado');
  const confirmedQuotas = confirmed.reduce((acc, p) => acc + p.quotas, 0);

  // Integer centavos math with largest-remainder distribution so rounding never drifts
  const exactItems = confirmed.map((p, index) => {
    const exactCents = (netCents * p.quotas) / divisor;
    const floorCents = Math.floor(exactCents);
    return { p, index, floorCents, remainder: exactCents - floorCents };
  });

  if (confirmedQuotas === divisor && exactItems.length > 0) {
    const allocatedCents = exactItems.reduce((sum, item) => sum + item.floorCents, 0);
    let remainingCents = Math.max(0, netCents - allocatedCents);
    const byRemainder = [...exactItems].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    for (let i = 0; i < remainingCents; i += 1) {
      byRemainder[i % byRemainder.length].floorCents += 1;
    }
  }

  const entries: PrizeSplitEntry[] = exactItems.map(({ p, floorCents }) => ({
    participationId: p.id,
    receiptCode: p.receiptCode,
    participantName: p.participantName,
    quotas: p.quotas,
    sharePercent: Number(((p.quotas / divisor) * 100).toFixed(4)),
    prizeAmount: Number((floorCents / 100).toFixed(2)),
  }));

  const distributedCents = exactItems.reduce((sum, item) => sum + item.floorCents, 0);

  return {
    prizePerQuota: Number((netCents / divisor / 100).toFixed(2)),
    confirmedQuotas,
    distributedTotal: Number((distributedCents / 100).toFixed(2)),
    entries,
  };
}

export function computeFinancialBreakdown(participations: Participation[]): FinancialBreakdown {
  let confirmedQuotasCents = 0;
  let confirmedFeesCents = 0;
  let pendingCents = 0;
  let rejectedCents = 0;
  let refundedCents = 0;
  let confirmedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let refundedCount = 0;
  const allEmails = new Set<string>();
  const activeEmails = new Set<string>();
  const pendingEmails = new Set<string>();

  for (const p of participations) {
    const email = p.participantEmail.toLowerCase();
    allEmails.add(email);
    const totalCents = Math.round(p.totalAmount * 100);
    const feeCents = Math.round((p.organizationFee ?? 0) * 100);
    const quotasCents =
      p.quotasAmount !== undefined ? Math.round(p.quotasAmount * 100) : Math.max(0, totalCents - feeCents);

    if (p.status === 'Confirmado') {
      confirmedCount += 1;
      confirmedQuotasCents += quotasCents;
      confirmedFeesCents += feeCents;
      activeEmails.add(email);
    } else if (isPendingPaymentStatus(p.status)) {
      pendingCount += 1;
      pendingCents += totalCents;
      pendingEmails.add(email);
    } else if (p.status === 'Estornado') {
      refundedCount += 1;
      refundedCents += totalCents;
    } else {
      rejectedCount += 1;
      rejectedCents += totalCents;
    }
  }

  return {
    confirmedQuotasAmount: Number((confirmedQuotasCents / 100).toFixed(2)),
    confirmedFeesAmount: Number((confirmedFeesCents / 100).toFixed(2)),
    confirmedTotalAmount: Number(((confirmedQuotasCents + confirmedFeesCents) / 100).toFixed(2)),
    pendingAmount: Number((pendingCents / 100).toFixed(2)),
    rejectedAmount: Number((rejectedCents / 100).toFixed(2)),
    refundedAmount: Number((refundedCents / 100).toFixed(2)),
    confirmedCount,
    pendingCount,
    rejectedCount,
    refundedCount,
    totalParticipants: allEmails.size,
    activeParticipants: activeEmails.size,
    pendingParticipants: pendingEmails.size,
  };
}

export function computeAdminAlerts(
  pools: Pool[],
  participations: Participation[],
  tickets: Ticket[],
): AdminAlert[] {
  const alerts: AdminAlert[] = [];
  const pending = participations.filter((p) => isPendingPaymentStatus(p.status));
  if (pending.length > 0) {
    const withProof = pending.filter((p) => Boolean(p.proofSha256)).length;
    alerts.push({
      id: 'pending-validations',
      severity: 'high',
      title: `${pending.length} ${pending.length === 1 ? 'pagamento pendente' : 'pagamentos pendentes'}`,
      detail:
        withProof > 0
          ? `${withProof} com comprovante anexado aguardando conferência no extrato bancário.`
          : 'Confira o recebimento na conta antes de confirmar as cotas.',
      targetTab: 'validations',
    });
  }

  const now = Date.now();
  for (const pool of pools) {
    const metrics = calculatePoolMetrics(pool, participations, tickets);
    if (pool.status === 'Aberto' && metrics.availableQuotas <= Math.max(2, Math.ceil(pool.totalQuotas * 0.1))) {
      alerts.push({
        id: `near-limit-${pool.id}`,
        severity: 'medium',
        title: `Cotas próximas do limite: ${pool.name}`,
        detail: `Restam ${metrics.availableQuotas} de ${pool.totalQuotas} cotas disponíveis.`,
        targetTab: 'pools',
      });
    }
    if ((pool.status === 'Aberto' || pool.status === 'Em andamento') && metrics.ticketsCount === 0) {
      alerts.push({
        id: `no-tickets-${pool.id}`,
        severity: 'medium',
        title: `Sem volantes documentados: ${pool.name}`,
        detail: 'Cadastre os bilhetes protocolados na lotérica para manter a transparência.',
        targetTab: 'games',
      });
    }
    const drawTime = new Date(`${pool.drawDate}T23:00:00-03:00`).getTime();
    if (pool.status === 'Aberto' && Number.isFinite(drawTime)) {
      const hoursLeft = (drawTime - now) / 3_600_000;
      if (hoursLeft > 0 && hoursLeft <= 48) {
        alerts.push({
          id: `closing-soon-${pool.id}`,
          severity: 'info',
          title: `Sorteio próximo: ${pool.name}`,
          detail: `Previsto para ${formatDate(pool.drawDate)} — planeje o encerramento das vendas.`,
          targetTab: 'pools',
        });
      }
    }
    if (pool.status === 'Encerrado' && (!pool.drawnNumbers || pool.drawnNumbers.length === 0)) {
      alerts.push({
        id: `awaiting-result-${pool.id}`,
        severity: 'info',
        title: `Resultado aguardando registro: ${pool.name}`,
        detail: 'Lance as dezenas oficiais após o sorteio para liberar a conferência e o rateio.',
        targetTab: 'games',
      });
    }
  }

  return alerts;
}

export function buildPoolShareUrl(
  poolIdOrSlug: string,
  options?: { directReserve?: boolean; baseUrl?: string },
): string {
  const cleanKey = poolIdOrSlug.trim();
  const base =
    options?.baseUrl ??
    (typeof window !== 'undefined' ? window.location.href : 'https://bolaointeligente.local/');
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('bolao', cleanKey);
  if (options?.directReserve) {
    url.searchParams.set('acao', 'reservar');
  }
  return url.toString();
}

export function buildWhatsAppInviteText(
  pool: Pool,
  availableQuotas: number,
  shareUrl: string,
  customDescription?: string,
): string {
  const description = (customDescription ?? pool.description ?? '').trim();
  const descriptionBlock = description ? `${description}\n\n` : '';
  const feeLine =
    (pool.organizationFee ?? 0) > 0
      ? `\nTaxa única de organização por bolão: ${formatCurrency(pool.organizationFee ?? 0)}`
      : '';
  const prizeLine =
    pool.estimatedPrize > 0
      ? `\nValor total estimado: ${formatCurrency(pool.estimatedPrize)}`
      : '';
  const isBillionPool = pool.estimatedPrize >= 1_000_000_000;
  const headerTag = isBillionPool ? ' — Prêmio bilionário!' : '';
  const formattedContest = formatContestNumber(pool.contestNumber);
  const drawLabel = formatPoolDrawLabel(pool);
  return (
    `*${pool.name}${headerTag}*\n` +
    `${pool.modality} · Concurso ${formattedContest}\n\n` +
    descriptionBlock +
    `Valor da cota: ${formatCurrency(pool.quotaPrice)}${feeLine}${prizeLine}\n` +
    `Cotas disponíveis: ${availableQuotas} de ${pool.totalQuotas}\n` +
    `Sorteio: ${drawLabel}\n\n` +
    `Para fazer sua reserva e acompanhar seu recibo digital, acesse:\n${shareUrl}`
  );
}

export function checkTicketMatches(ticketNumbers: number[], drawnNumbers: number[]): number[] {
  const drawnSet = new Set(drawnNumbers);
  return ticketNumbers.filter((n) => drawnSet.has(n)).sort((a, b) => a - b);
}

export function buildCsvExport(participations: Participation[], pools: Pool[]): string {
  const poolMap = new Map(pools.map((p) => [p.id, p.name]));
  const escapeCsv = (val: string | number) => {
    const str = String(val);
    if (/[",;\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = ['Recibo', 'Bolão', 'Participante', 'E-mail', 'Telefone', 'Cotas', 'Valor (BRL)', 'Status', 'Ref. PIX', 'Código Auditoria', 'Data'];
  const rows = participations.map((p) => [
    p.receiptCode,
    poolMap.get(p.poolId) ?? p.poolId,
    p.participantName,
    p.participantEmail,
    p.participantPhone,
    p.quotas,
    p.totalAmount.toFixed(2).replace('.', ','),
    p.status,
    p.pixReference,
    p.verificationHash,
    formatDateTime(p.createdAt),
  ]);
  return [header, ...rows].map((row) => row.map(escapeCsv).join(';')).join('\n');
}
