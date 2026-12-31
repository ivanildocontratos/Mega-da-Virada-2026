import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_ORGANIZATION_FEE, DEFAULT_PIX_HOLDER, SEED_POOLS } from '../data/seedData';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  AuditLog,
  CoordinatorAdmin,
  LotteryModality,
  Participation,
  PaymentStatus,
  Pool,
  PoolStatus,
  ReceiptVerification,
  Ticket,
} from '../types/bolao';
import {
  type CreatePoolInput,
  estimateTicketCost,
  getModalityConfig,
  type ReservationInput,
} from '../utils/bolaoLogic';
import { getParticipantInitials, type VerifiedProofMetadata } from '../utils/fileSecurity';
import type { AuthUser } from './useAuth';

type DbPoolStatus = 'draft' | 'open' | 'closed' | 'in_progress' | 'drawn' | 'finished' | 'cancelled';
type DbPaymentStatus = 'awaiting_payment' | 'proof_submitted' | 'under_review' | 'confirmed' | 'rejected' | 'refunded';

function dbPoolStatusToUi(status: string): PoolStatus {
  switch (status as DbPoolStatus) {
    case 'draft':
      return 'Rascunho';
    case 'open':
      return 'Aberto';
    case 'closed':
      return 'Encerrado';
    case 'in_progress':
      return 'Em andamento';
    case 'drawn':
      return 'Sorteado';
    case 'finished':
      return 'Finalizado';
    case 'cancelled':
      return 'Cancelado';
    default:
      return 'Aberto';
  }
}

function uiPoolStatusToDb(status: PoolStatus): DbPoolStatus {
  switch (status) {
    case 'Rascunho':
      return 'draft';
    case 'Aberto':
      return 'open';
    case 'Encerrado':
      return 'closed';
    case 'Em andamento':
      return 'in_progress';
    case 'Sorteado':
      return 'drawn';
    case 'Finalizado':
      return 'finished';
    case 'Cancelado':
      return 'cancelled';
    default:
      return 'open';
  }
}

function dbPaymentStatusToUi(status: string): PaymentStatus {
  switch (status as DbPaymentStatus) {
    case 'awaiting_payment':
      return 'Aguardando pagamento';
    case 'proof_submitted':
      return 'Comprovante enviado';
    case 'under_review':
      return 'Em análise';
    case 'confirmed':
      return 'Confirmado';
    case 'rejected':
      return 'Rejeitado';
    case 'refunded':
      return 'Estornado';
    default:
      return 'Em validação';
  }
}

function mapSupabasePool(
  row: Record<string, unknown>,
  resultMap: Map<string, { drawnNumbers: number[]; netPrizeAmount: number }>,
): Pool {
  const modality = (String(row.modality ?? 'Mega da Virada') as LotteryModality);
  const config = getModalityConfig(modality);
  const contestNumber = String(row.contest_number ?? '');
  const result = resultMap.get(`${modality}::${contestNumber}`);
  const quotaPrice = Number(row.quota_price ?? 50);
  const organizationFee = Number(row.organization_fee ?? DEFAULT_ORGANIZATION_FEE);
  const confirmedQuotas = Number(row.confirmed_quotas ?? 0);
  const pendingQuotas = Number(row.pending_quotas ?? 0);

  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    modality,
    contestNumber,
    drawDate: String(row.draw_date ?? ''),
    openDate: typeof row.open_at === 'string' ? row.open_at.slice(0, 10) : undefined,
    closeDate: typeof row.close_at === 'string' ? row.close_at.slice(0, 10) : undefined,
    estimatedPrize: Number(row.estimated_prize ?? 0),
    quotaPrice,
    organizationFee,
    totalQuotas: Number(row.total_quotas ?? 0),
    status: dbPoolStatusToUi(String(row.status ?? 'open')),
    pixKey: String(row.pix_key ?? ''),
    pixHolder: String(row.pix_holder ?? DEFAULT_PIX_HOLDER),
    description: String(row.description ?? ''),
    maxNumber: config.maxNumber,
    minDezenas: config.minDezenas,
    maxDezenas: config.maxDezenas,
    confirmedQuotas,
    validatingQuotas: pendingQuotas,
    confirmedAmount: Number((confirmedQuotas * quotaPrice).toFixed(2)),
    confirmedFees: 0,
    drawnNumbers: result?.drawnNumbers,
    netPrizeAmount: result?.netPrizeAmount,
    createdBy: typeof row.created_by === 'string' ? row.created_by : undefined,
    createdAt: typeof row.created_at === 'string' ? row.created_at : undefined,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

function mapSupabasePayment(
  row: Record<string, unknown>,
  profileMap: Map<string, { full_name: string; email: string; phone: string | null }>,
  receiptMap: Map<string, { file_name: string; mime_type: string; size_bytes: number; sha256_hash: string }>,
): Participation {
  const userId = String(row.user_id ?? '');
  const paymentId = String(row.id ?? '');
  const profile = profileMap.get(userId);
  const receipt = receiptMap.get(paymentId);

  return {
    id: paymentId,
    ownerId: userId,
    receiptCode: String(row.receipt_code ?? ''),
    poolId: String(row.pool_id ?? ''),
    participantName: profile?.full_name || 'Participante',
    participantEmail: profile?.email || '',
    participantPhone: profile?.phone || '',
    quotas: Number(row.quotas ?? 0),
    quotasAmount: Number(row.quotas_amount ?? 0),
    organizationFee: Number(row.organization_fee ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    status: dbPaymentStatusToUi(String(row.status ?? 'awaiting_payment')),
    pixReference: String(row.pix_reference ?? 'AGUARDANDO'),
    verificationHash: String(row.validation_hash ?? ''),
    proofFileName: receipt?.file_name,
    proofMimeType:
      receipt?.mime_type === 'application/pdf' ||
      receipt?.mime_type === 'image/png' ||
      receipt?.mime_type === 'image/jpeg'
        ? receipt.mime_type
        : undefined,
    proofSizeBytes: receipt?.size_bytes,
    proofSha256: receipt?.sha256_hash,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
    validatedAt: typeof row.reviewed_at === 'string' ? row.reviewed_at : undefined,
    acceptedTermsAt: typeof row.created_at === 'string' ? row.created_at : undefined,
    rejectionReason: typeof row.rejection_reason === 'string' ? row.rejection_reason : undefined,
    refundReason: typeof row.refund_reason === 'string' ? row.refund_reason : undefined,
    refundedAt: typeof row.refunded_at === 'string' ? row.refunded_at : undefined,
    receiptVersion: 1,
  };
}

function makeSlug(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'bolao'}-${suffix}`;
}

export interface UseBolaoStoreOptions {
  user: AuthUser | null;
  authReady: boolean;
  isAdmin: boolean;
  isPrimaryAdmin: boolean;
}

export function useBolaoStore({ user, authReady, isAdmin, isPrimaryAdmin }: UseBolaoStoreOptions) {
  const [pools, setPools] = useState<Pool[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [participations, setParticipations] = useState<Participation[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [coordinators, setCoordinators] = useState<CoordinatorAdmin[]>([]);
  const [catalogLoadedFromDb, setCatalogLoadedFromDb] = useState(false);
  const [catalogEmptyInDb, setCatalogEmptyInDb] = useState(false);
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  const loadPublicCatalog = useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      setDbError(
        'Supabase não está configurado neste ambiente. Adicione VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em Settings > Secrets.',
      );
      setLoadingPublic(false);
      return;
    }
    setLoadingPublic(true);
    try {
      const [poolsRes, contestsRes, resultsRes, betsRes, betNumbersRes] = await Promise.all([
        supabase.from('pools').select('*').order('draw_date', { ascending: true }).limit(100),
        supabase.from('lottery_contests').select('id, modality, contest_number').limit(100),
        supabase.from('contest_results').select('contest_id, drawn_numbers, total_prize_pool').limit(100),
        supabase.from('pool_bets').select('*').order('registered_at', { ascending: false }).limit(200),
        supabase.from('pool_bet_numbers').select('bet_id, number').limit(2000),
      ]);

      if (poolsRes.error) throw poolsRes.error;

      const contestKeyById = new Map<string, string>();
      for (const c of contestsRes.data ?? []) {
        contestKeyById.set(String(c.id), `${String(c.modality)}::${String(c.contest_number)}`);
      }

      const resultMap = new Map<string, { drawnNumbers: number[]; netPrizeAmount: number }>();
      for (const r of resultsRes.data ?? []) {
        const key = contestKeyById.get(String(r.contest_id));
        if (key) {
          resultMap.set(key, {
            drawnNumbers: Array.isArray(r.drawn_numbers) ? r.drawn_numbers.map(Number) : [],
            netPrizeAmount: Number(r.total_prize_pool ?? 0),
          });
        }
      }

      const rawPools = poolsRes.data ?? [];
      if (rawPools.length === 0) {
        setCatalogEmptyInDb(true);
        setCatalogLoadedFromDb(false);
        setPools([]);
      } else {
        setCatalogEmptyInDb(false);
        setCatalogLoadedFromDb(true);
        setPools(rawPools.map((row) => mapSupabasePool(row as Record<string, unknown>, resultMap)));
      }

      const numbersByBet = new Map<string, number[]>();
      for (const n of betNumbersRes.data ?? []) {
        const betId = String(n.bet_id);
        const current = numbersByBet.get(betId) ?? [];
        current.push(Number(n.number));
        numbersByBet.set(betId, current);
      }

      const mappedTickets: Ticket[] = (betsRes.data ?? []).map((b) => {
        const betId = String(b.id);
        const nums = (numbersByBet.get(betId) ?? []).sort((x, y) => x - y);
        return {
          id: betId,
          poolId: String(b.pool_id ?? ''),
          label: String(b.label ?? ''),
          numbers: nums,
          cost: Number(b.bet_cost ?? 0),
          lotericaCode: String(b.loterica_code ?? 'PENDENTE'),
          registeredBy: typeof b.registered_by === 'string' ? b.registered_by : undefined,
          registeredAt: typeof b.registered_at === 'string' ? b.registered_at : new Date().toISOString(),
        };
      });
      setTickets(mappedTickets);
      setDbError(null);
    } catch (error) {
      console.error('Erro ao carregar catálogo Supabase:', error);
      setDbError('Não foi possível sincronizar os bolões com o Supabase no momento.');
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  const loadParticipations = useCallback(async () => {
    if (!supabase || !authReady || !user) {
      setParticipations([]);
      return;
    }
    try {
      let query = supabase
        .from('payments')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (!isAdmin) {
        query = query.eq('user_id', user.uid);
      }

      const [paymentsRes, profilesRes, receiptsRes] = await Promise.all([
        query,
        supabase.from('profiles').select('id, full_name, email, phone').limit(300),
        supabase
          .from('payment_receipts')
          .select('payment_id, file_name, mime_type, size_bytes, sha256_hash')
          .limit(300),
      ]);

      if (paymentsRes.error) throw paymentsRes.error;

      const profileMap = new Map<string, { full_name: string; email: string; phone: string | null }>();
      for (const p of profilesRes.data ?? []) {
        profileMap.set(String(p.id), {
          full_name: String(p.full_name ?? ''),
          email: String(p.email ?? ''),
          phone: typeof p.phone === 'string' ? p.phone : null,
        });
      }

      const receiptMap = new Map<
        string,
        { file_name: string; mime_type: string; size_bytes: number; sha256_hash: string }
      >();
      for (const r of receiptsRes.data ?? []) {
        receiptMap.set(String(r.payment_id), {
          file_name: String(r.file_name ?? ''),
          mime_type: String(r.mime_type ?? ''),
          size_bytes: Number(r.size_bytes ?? 0),
          sha256_hash: String(r.sha256_hash ?? ''),
        });
      }

      setParticipations(
        (paymentsRes.data ?? []).map((row) =>
          mapSupabasePayment(row as Record<string, unknown>, profileMap, receiptMap),
        ),
      );
      setDbError(null);
    } catch (error) {
      console.error('Erro ao carregar participações Supabase:', error);
      setDbError('Não foi possível carregar suas participações no Supabase.');
    }
  }, [authReady, user, isAdmin]);

  const loadAuditLogs = useCallback(async () => {
    if (!supabase || !authReady || !user || !isAdmin) {
      setAuditLogs([]);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      setAuditLogs(
        (data ?? []).map((row) => {
          const meta = row.metadata && typeof row.metadata === 'object' ? JSON.stringify(row.metadata) : '';
          return {
            id: String(row.id),
            action: String(row.action ?? ''),
            actor: String(row.actor_role ?? 'admin'),
            actorUid: typeof row.actor_id === 'string' ? row.actor_id : undefined,
            detail: `${String(row.entity_type ?? '')}${row.entity_id ? ` #${String(row.entity_id).slice(0, 8)}` : ''}${meta && meta !== '{}' ? ` · ${meta}` : ''}`,
            timestamp: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
          };
        }),
      );
    } catch {
      setAuditLogs([]);
    }
  }, [authReady, user, isAdmin]);

  const loadCoordinators = useCallback(async () => {
    if (!supabase || !user || !isPrimaryAdmin) {
      setCoordinators([]);
      return;
    }
    try {
      const [rolesRes, profilesRes] = await Promise.all([
        supabase.from('user_roles').select('*').in('role', ['superadmin', 'admin']),
        supabase.from('profiles').select('id, full_name, email').limit(300),
      ]);
      if (rolesRes.error) throw rolesRes.error;
      const profileMap = new Map<string, { full_name: string; email: string }>();
      for (const p of profilesRes.data ?? []) {
        profileMap.set(String(p.id), {
          full_name: String(p.full_name ?? ''),
          email: String(p.email ?? ''),
        });
      }
      setCoordinators(
        (rolesRes.data ?? []).map((r) => {
          const uid = String(r.user_id);
          const profile = profileMap.get(uid);
          return {
            uid,
            label: `${profile?.full_name || 'Administrador'} (${String(r.role)})`,
            email: profile?.email,
            addedBy: typeof r.granted_by === 'string' ? r.granted_by : 'sistema',
            addedAt: typeof r.granted_at === 'string' ? r.granted_at : new Date().toISOString(),
          };
        }),
      );
    } catch {
      setCoordinators([]);
    }
  }, [user, isPrimaryAdmin]);

  useEffect(() => {
    void loadPublicCatalog();
  }, [loadPublicCatalog]);

  useEffect(() => {
    void loadParticipations();
  }, [loadParticipations]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  useEffect(() => {
    void loadCoordinators();
  }, [loadCoordinators]);

  const seedInitialCatalog = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!supabase || !user || !isAdmin) {
      return { ok: false, message: 'Apenas administradores podem inicializar o catálogo.' };
    }
    try {
      for (const pool of SEED_POOLS) {
        await supabase.from('pools').upsert(
          {
            slug: pool.id,
            name: pool.name,
            modality: pool.modality,
            contest_number: pool.contestNumber,
            description: pool.description,
            quota_price: pool.quotaPrice,
            organization_fee: pool.organizationFee ?? DEFAULT_ORGANIZATION_FEE,
            total_quotas: pool.totalQuotas,
            estimated_prize: pool.estimatedPrize,
            pix_key: pool.pixKey,
            pix_holder: pool.pixHolder,
            draw_date: pool.drawDate,
            status: uiPoolStatusToDb(pool.status),
            is_public: true,
            created_by: user.uid,
            organizer_id: user.uid,
          },
          { onConflict: 'slug' },
        );
      }
      await loadPublicCatalog();
      return { ok: true, message: 'Catálogo inicial sincronizado com o Supabase.' };
    } catch {
      return { ok: false, message: 'Não foi possível gravar o catálogo inicial no Supabase.' };
    }
  }, [user, isAdmin, loadPublicCatalog]);

  const verifyReceiptPublic = useCallback(
    async (rawCode: string): Promise<ReceiptVerification | null> => {
      if (!supabase) return null;
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (code.length < 6 || code.length > 40) return null;

      // 1. Check authenticated payments first (RLS allows owner or admin)
      try {
        const { data: pay } = await supabase
          .from('payments')
          .select('id, receipt_code, validation_hash, pool_id, user_id, quotas, total_amount, status, created_at, reviewed_at')
          .eq('receipt_code', code)
          .maybeSingle();

        if (pay) {
          const pool = pools.find((p) => p.id === String(pay.pool_id));
          let initials = 'PA';
          const { data: prof } = await supabase
            .from('profiles')
            .select('full_name')
            .eq('id', String(pay.user_id))
            .maybeSingle();
          if (prof?.full_name) {
            initials = getParticipantInitials(String(prof.full_name));
          }
          return {
            receiptCode: String(pay.receipt_code),
            ownerId: String(pay.user_id),
            poolId: String(pay.pool_id),
            poolName: pool?.name ?? 'Bolão Inteligente',
            participantInitials: initials,
            quotas: Number(pay.quotas ?? 0),
            totalAmount: Number(pay.total_amount ?? 0),
            status: dbPaymentStatusToUi(String(pay.status)),
            verificationHash: String(pay.validation_hash ?? ''),
            createdAt: String(pay.created_at),
            validatedAt: typeof pay.reviewed_at === 'string' ? pay.reviewed_at : undefined,
          };
        }
      } catch {
        // Proceed to optional public verification RPC
      }

      // 2. Fallback: public SECURITY DEFINER RPC (if deployed by admin)
      try {
        const { data, error } = await supabase.rpc('verify_receipt_public', {
          p_receipt_code: code,
        });
        if (!error && data) {
          const row = Array.isArray(data) ? data[0] : data;
          if (row) {
            return {
              receiptCode: String(row.receipt_code ?? code),
              poolId: String(row.pool_id ?? ''),
              poolName: String(row.pool_name ?? 'Bolão Inteligente'),
              participantInitials: String(row.participant_initials ?? 'PA'),
              quotas: Number(row.quotas ?? 0),
              totalAmount: Number(row.total_amount ?? 0),
              status: dbPaymentStatusToUi(String(row.status ?? 'awaiting_payment')),
              verificationHash: String(row.validation_hash ?? ''),
              createdAt: String(row.created_at ?? new Date().toISOString()),
              validatedAt: typeof row.validated_at === 'string' ? row.validated_at : undefined,
            };
          }
        }
      } catch {
        // Public RPC not deployed yet
      }

      return null;
    },
    [pools],
  );

  const submitReservation = useCallback(
    async (
      input: ReservationInput,
      proof?: VerifiedProofMetadata | null,
    ): Promise<{ ok: true; participation: Participation } | { ok: false; error: string }> => {
      if (!supabase || !user) {
        return { ok: false, error: 'Faça login com e-mail e senha para reservar cotas.' };
      }

      try {
        // Update participant contact info cleanly in profiles
        await supabase
          .from('profiles')
          .update({
            full_name: input.participantName.trim().slice(0, 120),
            phone: input.participantPhone.trim().slice(0, 32),
            lgpd_accepted_at: new Date().toISOString(),
          })
          .eq('id', user.uid);

        const { data, error } = await supabase.rpc('create_reservation_atomic', {
          p_pool_id: input.poolId,
          p_quotas: input.quotas,
          p_pix_reference: input.pixReference.trim().toUpperCase(),
        });

        if (error) {
          const msg = error.message || '';
          if (msg.includes('idx_payments_unique_pix_ref') || msg.toLowerCase().includes('duplicate key')) {
            return {
              ok: false,
              error: 'Este identificador PIX já foi utilizado em outra reserva. Confira o código do comprovante.',
            };
          }
          return { ok: false, error: msg || 'Não foi possível registrar a reserva no Supabase.' };
        }

        const row = data as Record<string, unknown>;
        const participation: Participation = {
          id: String(row.id ?? ''),
          ownerId: String(row.user_id ?? user.uid),
          receiptCode: String(row.receipt_code ?? ''),
          poolId: String(row.pool_id ?? input.poolId),
          participantName: input.participantName.trim(),
          participantEmail: input.participantEmail.trim().toLowerCase(),
          participantPhone: input.participantPhone.trim(),
          quotas: Number(row.quotas ?? input.quotas),
          quotasAmount: Number(row.quotas_amount ?? 0),
          organizationFee: Number(row.organization_fee ?? 0),
          totalAmount: Number(row.total_amount ?? 0),
          status: dbPaymentStatusToUi(String(row.status ?? 'proof_submitted')),
          pixReference: String(row.pix_reference ?? input.pixReference.trim().toUpperCase()),
          verificationHash: String(row.validation_hash ?? ''),
          proofFileName: proof?.fileName,
          proofMimeType: proof?.mimeType,
          proofSizeBytes: proof?.sizeBytes,
          proofSha256: proof?.sha256,
          createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
          updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
          acceptedTermsAt: new Date().toISOString(),
          receiptVersion: 1,
        };

        await Promise.all([loadPublicCatalog(), loadParticipations(), loadAuditLogs()]);
        return { ok: true, participation };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Não foi possível registrar sua reserva agora. Verifique sua conexão e tente novamente.',
        };
      }
    },
    [user, loadPublicCatalog, loadParticipations, loadAuditLogs],
  );

  const approveParticipation = useCallback(
    async (participationId: string): Promise<boolean> => {
      if (!supabase || !user || !isAdmin) return false;
      try {
        const { error } = await supabase.rpc('approve_payment_atomic', {
          p_payment_id: participationId,
        });
        if (error) throw error;
        await Promise.all([loadPublicCatalog(), loadParticipations(), loadAuditLogs()]);
        return true;
      } catch (error) {
        console.error('Erro ao aprovar pagamento:', error);
        return false;
      }
    },
    [user, isAdmin, loadPublicCatalog, loadParticipations, loadAuditLogs],
  );

  const rejectParticipation = useCallback(
    async (participationId: string, reason: string): Promise<boolean> => {
      if (!supabase || !user || !isAdmin) return false;
      try {
        const cleanReason = (reason.trim() || 'Comprovante divergente ou não localizado no extrato.').slice(0, 300);
        const { error } = await supabase.rpc('reject_payment_atomic', {
          p_payment_id: participationId,
          p_reason: cleanReason,
        });
        if (error) throw error;
        await Promise.all([loadPublicCatalog(), loadParticipations(), loadAuditLogs()]);
        return true;
      } catch (error) {
        console.error('Erro ao rejeitar pagamento:', error);
        return false;
      }
    },
    [user, isAdmin, loadPublicCatalog, loadParticipations, loadAuditLogs],
  );

  const refundParticipation = useCallback(
    async (participationId: string, reason: string): Promise<boolean> => {
      if (!supabase || !user || !isAdmin) return false;
      try {
        const cleanReason = (reason.trim() || 'Estorno autorizado pela coordenação.').slice(0, 300);
        const { error } = await supabase.rpc('refund_payment_atomic', {
          p_payment_id: participationId,
          p_reason: cleanReason,
        });
        if (error) throw error;
        await Promise.all([loadPublicCatalog(), loadParticipations(), loadAuditLogs()]);
        return true;
      } catch (error) {
        console.error('Erro ao estornar pagamento:', error);
        return false;
      }
    },
    [user, isAdmin, loadPublicCatalog, loadParticipations, loadAuditLogs],
  );

  const createPool = useCallback(
    async (input: CreatePoolInput): Promise<Pool | null> => {
      if (!supabase || !user || !isAdmin) return null;
      const config = getModalityConfig(input.modality);
      try {
        const { data, error } = await supabase
          .from('pools')
          .insert({
            slug: makeSlug(input.name),
            name: input.name.trim().slice(0, 120),
            modality: input.modality,
            contest_number: input.contestNumber.trim().slice(0, 20),
            description: input.description.trim().slice(0, 600),
            quota_price: input.quotaPrice,
            organization_fee: Number((input.organizationFee ?? DEFAULT_ORGANIZATION_FEE).toFixed(2)),
            total_quotas: input.totalQuotas,
            estimated_prize: input.estimatedPrize,
            pix_key: input.pixKey.trim().slice(0, 160),
            pix_holder: (input.pixHolder?.trim() || DEFAULT_PIX_HOLDER).slice(0, 160),
            draw_date: input.drawDate,
            status: 'open',
            is_public: true,
            created_by: user.uid,
            organizer_id: user.uid,
          })
          .select()
          .single();

        if (error || !data) throw error ?? new Error('Falha ao criar bolão.');
        await supabase.rpc('log_audit_event', {
          p_action: 'pool_created',
          p_entity_type: 'pools',
          p_entity_id: String(data.id),
          p_metadata: { name: input.name.trim(), total_quotas: input.totalQuotas },
        });
        await Promise.all([loadPublicCatalog(), loadAuditLogs()]);
        return {
          ...mapSupabasePool(data as Record<string, unknown>, new Map()),
          maxNumber: config.maxNumber,
          minDezenas: config.minDezenas,
          maxDezenas: config.maxDezenas,
        };
      } catch (error) {
        console.error('Erro ao criar bolão:', error);
        return null;
      }
    },
    [user, isAdmin, loadPublicCatalog, loadAuditLogs],
  );

  const updatePoolStatus = useCallback(
    async (poolId: string, status: PoolStatus): Promise<boolean> => {
      if (!supabase || !user || !isAdmin) return false;
      try {
        const { error } = await supabase
          .from('pools')
          .update({ status: uiPoolStatusToDb(status) })
          .eq('id', poolId);
        if (error) throw error;
        await supabase.rpc('log_audit_event', {
          p_action: 'pool_status_updated',
          p_entity_type: 'pools',
          p_entity_id: poolId,
          p_metadata: { status },
        });
        await Promise.all([loadPublicCatalog(), loadAuditLogs()]);
        return true;
      } catch (error) {
        console.error('Erro ao atualizar status do bolão:', error);
        return false;
      }
    },
    [user, isAdmin, loadPublicCatalog, loadAuditLogs],
  );

  const updateAllPoolsPix = useCallback(
    async (pixKey: string, pixHolder: string): Promise<boolean> => {
      if (!supabase || !user || !isAdmin || pools.length === 0) return false;
      const cleanKey = pixKey.trim().slice(0, 160);
      const cleanHolder = pixHolder.trim().slice(0, 160);
      if (cleanKey.length < 5 || cleanHolder.length < 3) return false;
      try {
        const ids = pools.map((p) => p.id);
        const { error } = await supabase
          .from('pools')
          .update({ pix_key: cleanKey, pix_holder: cleanHolder })
          .in('id', ids);
        if (error) throw error;
        await supabase.rpc('log_audit_event', {
          p_action: 'pix_updated',
          p_entity_type: 'pools',
          p_entity_id: 'all',
          p_metadata: { pix_key: cleanKey, pix_holder: cleanHolder, count: ids.length },
        });
        await Promise.all([loadPublicCatalog(), loadAuditLogs()]);
        return true;
      } catch (error) {
        console.error('Erro ao atualizar PIX:', error);
        return false;
      }
    },
    [user, isAdmin, pools, loadPublicCatalog, loadAuditLogs],
  );

  const ensureContestId = useCallback(
    async (pool: Pool): Promise<string> => {
      if (!supabase) throw new Error('Supabase não configurado.');
      const { data: existing } = await supabase
        .from('lottery_contests')
        .select('id')
        .eq('modality', pool.modality)
        .eq('contest_number', pool.contestNumber)
        .maybeSingle();
      if (existing?.id) return String(existing.id);

      const config = getModalityConfig(pool.modality);
      const { data: created, error } = await supabase
        .from('lottery_contests')
        .insert({
          modality: pool.modality,
          contest_number: pool.contestNumber,
          draw_date: pool.drawDate,
          max_number: config.maxNumber,
          min_dezenas: config.minDezenas,
          max_dezenas: config.maxDezenas,
          estimated_prize: pool.estimatedPrize,
          status: 'open',
          created_by: user?.uid ?? null,
        })
        .select('id')
        .single();
      if (error || !created) throw error ?? new Error('Erro ao registrar concurso.');
      return String(created.id);
    },
    [user],
  );

  const savePoolDrawResult = useCallback(
    async (poolId: string, drawnNumbers: number[], netPrizeAmount: number): Promise<boolean> => {
      if (!supabase || !user || !isAdmin) return false;
      const pool = pools.find((p) => p.id === poolId);
      if (!pool) return false;
      try {
        const contestId = await ensureContestId(pool);
        const { error: resError } = await supabase.from('contest_results').upsert(
          {
            contest_id: contestId,
            drawn_numbers: drawnNumbers,
            source_name: 'Registro administrativo',
            is_official: true,
            total_prize_pool: Math.max(0, Number(netPrizeAmount.toFixed(2))),
            recorded_by: user.uid,
          },
          { onConflict: 'contest_id' },
        );
        if (resError) throw resError;

        await supabase.from('pools').update({ status: 'drawn' }).eq('id', poolId);
        await supabase.rpc('log_audit_event', {
          p_action: 'draw_result_saved',
          p_entity_type: 'contest_results',
          p_entity_id: contestId,
          p_metadata: { pool_id: poolId, drawn_numbers: drawnNumbers, net_prize: netPrizeAmount },
        });
        await Promise.all([loadPublicCatalog(), loadAuditLogs()]);
        return true;
      } catch (error) {
        console.error('Erro ao salvar resultado:', error);
        return false;
      }
    },
    [user, isAdmin, pools, ensureContestId, loadPublicCatalog, loadAuditLogs],
  );

  const registerTicket = useCallback(
    async (poolId: string, label: string, sortedNumbers: number[], lotericaCode: string): Promise<boolean> => {
      if (!supabase || !user || !isAdmin) return false;
      const pool = pools.find((p) => p.id === poolId);
      if (!pool) return false;
      try {
        const contestId = await ensureContestId(pool);
        const ticketCost = estimateTicketCost(pool.modality, sortedNumbers.length);
        const nextIndex = tickets.filter((t) => t.poolId === poolId).length + 1;
        const finalLabel = (
          label.trim() || `Volante ${String(nextIndex).padStart(2, '0')} · ${sortedNumbers.length} dezenas`
        ).slice(0, 120);
        const cleanCode = lotericaCode.trim().toUpperCase().slice(0, 48);

        const { data: bet, error: betError } = await supabase
          .from('pool_bets')
          .insert({
            pool_id: poolId,
            contest_id: contestId,
            label: finalLabel,
            bet_cost: ticketCost,
            numbers_count: sortedNumbers.length,
            loterica_code: cleanCode || null,
            status: cleanCode ? 'documented' : 'registered',
            is_official: Boolean(cleanCode),
            registered_by: user.uid,
          })
          .select('id')
          .single();
        if (betError || !bet) throw betError ?? new Error('Falha ao gravar aposta.');

        const numberRows = sortedNumbers.map((num) => ({
          bet_id: bet.id,
          number: num,
        }));
        const { error: numError } = await supabase.from('pool_bet_numbers').insert(numberRows);
        if (numError) throw numError;

        await supabase.rpc('log_audit_event', {
          p_action: 'bet_registered',
          p_entity_type: 'pool_bets',
          p_entity_id: String(bet.id),
          p_metadata: { label: finalLabel, numbers: sortedNumbers, loterica_code: cleanCode || null },
        });
        await Promise.all([loadPublicCatalog(), loadAuditLogs()]);
        return true;
      } catch (error) {
        console.error('Erro ao registrar volante:', error);
        return false;
      }
    },
    [user, isAdmin, pools, tickets, ensureContestId, loadPublicCatalog, loadAuditLogs],
  );

  const addCoordinator = useCallback(
    async (uid: string, label: string, _email: string): Promise<{ ok: boolean; message: string }> => {
      if (!supabase || !user || !isPrimaryAdmin) {
        return { ok: false, message: 'Somente o superadministrador pode gerenciar administradores.' };
      }
      const cleanUid = uid.trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanUid)) {
        return { ok: false, message: 'Informe um UUID válido do usuário no Supabase Auth.' };
      }
      try {
        const { error } = await supabase.from('user_roles').upsert(
          {
            user_id: cleanUid,
            role: 'admin',
            granted_by: user.uid,
          },
          { onConflict: 'user_id,role' },
        );
        if (error) throw error;
        await loadCoordinators();
        return { ok: true, message: `Administrador "${label || cleanUid}" autorizado com sucesso.` };
      } catch {
        return { ok: false, message: 'Não foi possível autorizar este usuário. Confirme se o UUID existe em profiles.' };
      }
    },
    [user, isPrimaryAdmin, loadCoordinators],
  );

  const removeCoordinator = useCallback(
    async (uid: string): Promise<boolean> => {
      if (!supabase || !user || !isPrimaryAdmin) return false;
      try {
        const { error } = await supabase
          .from('user_roles')
          .delete()
          .eq('user_id', uid)
          .eq('role', 'admin');
        if (error) throw error;
        await loadCoordinators();
        return true;
      } catch {
        return false;
      }
    },
    [user, isPrimaryAdmin, loadCoordinators],
  );

  return {
    pools,
    participations,
    tickets,
    auditLogs,
    coordinators,
    catalogEmptyInDb,
    catalogLoadedFromDb,
    loadingPublic,
    dbError,
    seedInitialCatalog,
    verifyReceiptPublic,
    submitReservation,
    approveParticipation,
    rejectParticipation,
    refundParticipation,
    createPool,
    updatePoolStatus,
    updateAllPoolsPix,
    savePoolDrawResult,
    registerTicket,
    addCoordinator,
    removeCoordinator,
  };
}
