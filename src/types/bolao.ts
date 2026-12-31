export type LotteryModality = 'Mega da Virada' | 'Mega-Sena' | 'Quina';

export type PoolStatus =
  | 'Rascunho'
  | 'Aberto'
  | 'Encerrado'
  | 'Em andamento'
  | 'Finalizado'
  | 'Cancelado'
  | 'Sorteado';

export type PaymentStatus =
  | 'Aguardando pagamento'
  | 'Aguardando PIX'
  | 'Comprovante enviado'
  | 'Em análise'
  | 'Em validação'
  | 'Confirmado'
  | 'Rejeitado'
  | 'Estornado';

export type AppView = 'landing' | 'participant' | 'admin';

export type ParticipantTab = 'overview' | 'reserve' | 'receipts' | 'games';

export type AdminTab = 'overview' | 'validations' | 'pools' | 'participants' | 'games' | 'team' | 'audit';

export interface Pool {
  id: string;
  slug?: string;
  name: string;
  modality: LotteryModality;
  contestNumber: string;
  drawDate: string; // YYYY-MM-DD
  openDate?: string; // YYYY-MM-DD
  closeDate?: string; // YYYY-MM-DD
  estimatedPrize: number;
  quotaPrice: number;
  organizationFee?: number; // Charged once per participant per pool (e.g. R$ 5,00)
  totalQuotas: number;
  status: PoolStatus;
  pixKey: string;
  pixHolder: string;
  description: string;
  maxNumber: number; // 60 for Mega, 80 for Quina
  minDezenas: number; // 6 for Mega, 5 for Quina
  maxDezenas: number; // 15 for Mega/Quina
  confirmedQuotas?: number;
  validatingQuotas?: number;
  confirmedAmount?: number;
  confirmedFees?: number;
  drawnNumbers?: number[];
  netPrizeAmount?: number;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CoordinatorAdmin {
  uid: string;
  label: string;
  email?: string;
  addedBy: string;
  addedAt: string;
}

export interface Participation {
  id: string;
  ownerId?: string;
  receiptCode: string;
  poolId: string;
  participantName: string;
  participantEmail: string;
  participantPhone: string;
  quotas: number;
  quotasAmount?: number; // Strictly money destined to bets (quotas * quotaPrice)
  organizationFee?: number; // One-time organization fee per participant per pool
  totalAmount: number; // quotasAmount + organizationFee
  status: PaymentStatus;
  pixReference: string;
  verificationHash: string;
  proofFileName?: string;
  proofMimeType?: 'application/pdf' | 'image/png' | 'image/jpeg';
  proofSizeBytes?: number;
  proofSha256?: string;
  createdAt: string; // ISO
  updatedAt?: string; // ISO
  validatedAt?: string; // ISO
  acceptedTermsAt?: string; // ISO
  rejectionReason?: string;
  refundReason?: string;
  refundedAt?: string; // ISO
  participantCpfMasked?: string;
  quotaNumber?: number;
  receiptVersion?: number;
}

export interface ReceiptVerification {
  receiptCode: string;
  ownerId?: string;
  poolId: string;
  poolName: string;
  participantInitials: string;
  quotas: number;
  totalAmount: number;
  status: PaymentStatus;
  verificationHash: string;
  createdAt: string; // ISO
  validatedAt?: string; // ISO
}

export interface Ticket {
  id: string;
  poolId: string;
  label: string;
  numbers: number[];
  cost: number;
  registeredBy?: string;
  registeredAt: string; // ISO
  lotericaCode: string;
}

export interface AuditLog {
  id: string;
  action: string;
  actor: string;
  actorUid?: string;
  detail: string;
  timestamp: string; // ISO
}

export interface PoolMetrics {
  confirmedQuotas: number;
  validatingQuotas: number;
  availableQuotas: number;
  confirmedAmount: number;
  confirmedQuotasAmount: number;
  confirmedFeesAmount: number;
  targetAmount: number;
  progressPercent: number;
  totalTicketsCost: number;
  ticketsCount: number;
  participantsCount: number;
}

export interface FinancialBreakdown {
  confirmedQuotasAmount: number;
  confirmedFeesAmount: number;
  confirmedTotalAmount: number;
  pendingAmount: number;
  rejectedAmount: number;
  refundedAmount: number;
  confirmedCount: number;
  pendingCount: number;
  rejectedCount: number;
  refundedCount: number;
  totalParticipants: number;
  activeParticipants: number;
  pendingParticipants: number;
}

export interface AdminAlert {
  id: string;
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  targetTab: AdminTab;
}
