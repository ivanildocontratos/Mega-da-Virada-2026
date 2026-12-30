import { z } from 'zod';
import type { LotteryModality, Participation, Pool, PoolMetrics, Ticket } from '../types/bolao';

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
    return `R$ ${(value / 1_000_000_000).toFixed(1).replace('.', ',')} bi`;
  }
  if (value >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toFixed(0)} mi`;
  }
  return formatCurrency(value);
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

export function formatDezena(num: number): string {
  return String(num).padStart(2, '0');
}

export function calculateQuotaTotals(
  pool: Pick<Pool, 'quotaPrice' | 'totalQuotas' | 'estimatedPrize'>,
  quotas: number,
): {
  totalAmount: number;
  sharePercent: number;
  estimatedPrizeShare: number;
} {
  const safeQuotas = Math.max(0, Math.floor(quotas));
  const totalAmount = Number((safeQuotas * pool.quotaPrice).toFixed(2));
  const sharePercent = pool.totalQuotas > 0 ? (safeQuotas / pool.totalQuotas) * 100 : 0;
  const estimatedPrizeShare = pool.totalQuotas > 0 ? (safeQuotas / pool.totalQuotas) * pool.estimatedPrize : 0;
  return { totalAmount, sharePercent, estimatedPrizeShare };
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

  if (poolParts.length > 0) {
    for (const p of poolParts) {
      if (p.status === 'Confirmado') {
        confirmedQuotas += p.quotas;
        confirmedAmount += p.totalAmount;
      } else if (p.status === 'Em validação') {
        validatingQuotas += p.quotas;
      }
    }
  } else {
    confirmedQuotas = Math.max(0, Number(pool.confirmedQuotas ?? 0));
    validatingQuotas = Math.max(0, Number(pool.validatingQuotas ?? 0));
    confirmedAmount = Math.max(0, Number(pool.confirmedAmount ?? 0));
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
    targetAmount,
    progressPercent,
    totalTicketsCost: Number(totalTicketsCost.toFixed(2)),
    ticketsCount: poolTickets.length,
    participantsCount: new Set(
      poolParts.filter((p) => p.status !== 'Rejeitado').map((p) => p.participantEmail.toLowerCase()),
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
  const divisor = totalQuotas > 0 ? totalQuotas : 1;
  const prizePerQuota = safeNet / divisor;
  const confirmed = confirmedParticipations.filter((p) => p.status === 'Confirmado');
  const confirmedQuotas = confirmed.reduce((acc, p) => acc + p.quotas, 0);
  const entries = confirmed.map((p) => ({
    participationId: p.id,
    receiptCode: p.receiptCode,
    participantName: p.participantName,
    quotas: p.quotas,
    sharePercent: (p.quotas / divisor) * 100,
    prizeAmount: Number((p.quotas * prizePerQuota).toFixed(2)),
  }));
  return {
    prizePerQuota: Number(prizePerQuota.toFixed(2)),
    confirmedQuotas,
    distributedTotal: Number(entries.reduce((acc, e) => acc + e.prizeAmount, 0).toFixed(2)),
    entries,
  };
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
