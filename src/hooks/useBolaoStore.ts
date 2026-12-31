import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_ORGANIZATION_FEE, DEFAULT_PIX_HOLDER, SEED_POOLS, SEED_TICKETS } from '../data/seedData';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AuditLog,
  CoordinatorAdmin,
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
  generateAuditCode,
  getModalityConfig,
  type ReservationInput,
} from '../utils/bolaoLogic';
import { getParticipantInitials, type VerifiedProofMetadata } from '../utils/fileSecurity';

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

function mapPoolDoc(id: string, data: Record<string, unknown>): Pool {
  return {
    id,
    name: String(data.name ?? ''),
    modality: data.modality as Pool['modality'],
    contestNumber: String(data.contestNumber ?? ''),
    drawDate: String(data.drawDate ?? ''),
    openDate: typeof data.openDate === 'string' ? data.openDate : undefined,
    closeDate: typeof data.closeDate === 'string' ? data.closeDate : undefined,
    estimatedPrize: Number(data.estimatedPrize ?? 0),
    quotaPrice: Number(data.quotaPrice ?? 0),
    organizationFee: typeof data.organizationFee === 'number' ? data.organizationFee : 0,
    totalQuotas: Number(data.totalQuotas ?? 0),
    status: (data.status as PoolStatus) ?? 'Aberto',
    pixKey: String(data.pixKey ?? ''),
    pixHolder: String(data.pixHolder ?? ''),
    description: String(data.description ?? ''),
    maxNumber: Number(data.maxNumber ?? 60),
    minDezenas: Number(data.minDezenas ?? 6),
    maxDezenas: Number(data.maxDezenas ?? 15),
    confirmedQuotas: typeof data.confirmedQuotas === 'number' ? data.confirmedQuotas : 0,
    validatingQuotas: typeof data.validatingQuotas === 'number' ? data.validatingQuotas : 0,
    confirmedAmount: typeof data.confirmedAmount === 'number' ? data.confirmedAmount : 0,
    confirmedFees: typeof data.confirmedFees === 'number' ? data.confirmedFees : 0,
    drawnNumbers: Array.isArray(data.drawnNumbers) ? data.drawnNumbers.map(Number) : undefined,
    netPrizeAmount: typeof data.netPrizeAmount === 'number' ? data.netPrizeAmount : undefined,
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
    createdAt: data.createdAt ? toIso(data.createdAt) : undefined,
    updatedAt: data.updatedAt ? toIso(data.updatedAt) : undefined,
  };
}

function mapParticipationDoc(id: string, data: Record<string, unknown>): Participation {
  return {
    id,
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
    receiptCode: String(data.receiptCode ?? ''),
    poolId: String(data.poolId ?? ''),
    participantName: String(data.participantName ?? ''),
    participantEmail: String(data.participantEmail ?? ''),
    participantPhone: String(data.participantPhone ?? ''),
    quotas: Number(data.quotas ?? 0),
    quotasAmount: typeof data.quotasAmount === 'number' ? data.quotasAmount : undefined,
    organizationFee: typeof data.organizationFee === 'number' ? data.organizationFee : 0,
    totalAmount: Number(data.totalAmount ?? 0),
    status: (data.status as Participation['status']) ?? 'Em validação',
    pixReference: String(data.pixReference ?? ''),
    verificationHash: String(data.verificationHash ?? ''),
    proofFileName: typeof data.proofFileName === 'string' ? data.proofFileName : undefined,
    proofMimeType:
      data.proofMimeType === 'application/pdf' ||
      data.proofMimeType === 'image/png' ||
      data.proofMimeType === 'image/jpeg'
        ? data.proofMimeType
        : undefined,
    proofSizeBytes: typeof data.proofSizeBytes === 'number' ? data.proofSizeBytes : undefined,
    proofSha256: typeof data.proofSha256 === 'string' ? data.proofSha256 : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: data.updatedAt ? toIso(data.updatedAt) : undefined,
    validatedAt: data.validatedAt ? toIso(data.validatedAt) : undefined,
    acceptedTermsAt: data.acceptedTermsAt ? toIso(data.acceptedTermsAt) : undefined,
    rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : undefined,
    refundReason: typeof data.refundReason === 'string' ? data.refundReason : undefined,
    refundedAt: data.refundedAt ? toIso(data.refundedAt) : undefined,
  };
}

function mapTicketDoc(id: string, data: Record<string, unknown>): Ticket {
  return {
    id,
    poolId: String(data.poolId ?? ''),
    label: String(data.label ?? ''),
    numbers: Array.isArray(data.numbers) ? data.numbers.map(Number) : [],
    cost: Number(data.cost ?? 0),
    lotericaCode: String(data.lotericaCode ?? ''),
    registeredBy: typeof data.registeredBy === 'string' ? data.registeredBy : undefined,
    registeredAt: toIso(data.registeredAt),
  };
}

function mapAuditDoc(id: string, data: Record<string, unknown>): AuditLog {
  return {
    id,
    action: String(data.action ?? ''),
    actor: String(data.actor ?? ''),
    actorUid: typeof data.actorUid === 'string' ? data.actorUid : undefined,
    detail: String(data.detail ?? ''),
    timestamp: toIso(data.timestamp),
  };
}

function mapCoordinatorDoc(id: string, data: Record<string, unknown>): CoordinatorAdmin {
  return {
    uid: String(data.uid ?? id),
    label: String(data.label ?? ''),
    email: typeof data.email === 'string' ? data.email : undefined,
    addedBy: String(data.addedBy ?? ''),
    addedAt: toIso(data.addedAt),
  };
}

export interface UseBolaoStoreOptions {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  isPrimaryAdmin: boolean;
}

export function useBolaoStore({ user, authReady, isAdmin, isPrimaryAdmin }: UseBolaoStoreOptions) {
  const [pools, setPools] = useState<Pool[]>(SEED_POOLS);
  const [tickets, setTickets] = useState<Ticket[]>(SEED_TICKETS);
  const [participations, setParticipations] = useState<Participation[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [coordinators, setCoordinators] = useState<CoordinatorAdmin[]>([]);
  const [catalogLoadedFromDb, setCatalogLoadedFromDb] = useState(false);
  const [catalogEmptyInDb, setCatalogEmptyInDb] = useState(false);
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  const loadPublicCatalog = useCallback(async () => {
    setLoadingPublic(true);
    try {
      const [poolsSnap, ticketsSnap] = await Promise.all([
        getDocs(query(collection(db, 'pools'), limit(50))),
        getDocs(query(collection(db, 'tickets'), limit(100))),
      ]);
      if (poolsSnap.empty) {
        setCatalogEmptyInDb(true);
        setPools(SEED_POOLS);
        setTickets(SEED_TICKETS);
      } else {
        setCatalogEmptyInDb(false);
        setCatalogLoadedFromDb(true);
        const loadedPools = poolsSnap.docs
          .map((d) => mapPoolDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.drawDate.localeCompare(b.drawDate));
        const loadedTickets = ticketsSnap.docs
          .map((d) => mapTicketDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.registeredAt.localeCompare(a.registeredAt));
        setPools(loadedPools);
        setTickets(loadedTickets);
      }
      setDbError(null);
    } catch (error) {
      console.error('Erro ao carregar catálogo público:', error);
      setDbError('Não foi possível sincronizar os dados públicos no momento.');
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicCatalog();
  }, [loadPublicCatalog]);

  // Real-time participations (strictly scoped by ownerId for regular users; full list for admins)
  useEffect(() => {
    if (!authReady || !user) {
      setParticipations([]);
      return;
    }
    const uid = user.uid;
    const path = 'participations';
    const q = isAdmin
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('ownerId', '==', uid), limit(50));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => mapParticipationDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setParticipations(items);
        setDbError(null);
      },
      (error) => {
        setDbError('Não foi possível carregar as participações da sua conta.');
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch {
          // Logged above
        }
      },
    );
    return unsubscribe;
  }, [authReady, user, isAdmin]);

  // Real-time audit log (admin only)
  useEffect(() => {
    if (!authReady || !user || !isAdmin) {
      setAuditLogs([]);
      return;
    }
    const path = 'auditLogs';
    const q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(80));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setAuditLogs(snapshot.docs.map((d) => mapAuditDoc(d.id, d.data() as Record<string, unknown>)));
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch {
          // Logged above
        }
      },
    );
    return unsubscribe;
  }, [authReady, user, isAdmin]);

  // Coordinators list (primary admin only)
  const loadCoordinators = useCallback(async () => {
    if (!user || !isPrimaryAdmin) {
      setCoordinators([]);
      return;
    }
    try {
      const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
      setCoordinators(snap.docs.map((d) => mapCoordinatorDoc(d.id, d.data() as Record<string, unknown>)));
    } catch {
      setCoordinators([]);
    }
  }, [user, isPrimaryAdmin]);

  useEffect(() => {
    if (authReady && user && isPrimaryAdmin) {
      void loadCoordinators();
    } else {
      setCoordinators([]);
    }
  }, [authReady, user, isPrimaryAdmin, loadCoordinators]);

  const seedInitialCatalog = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!user || !isAdmin) {
      return { ok: false, message: 'Apenas administradores podem inicializar o catálogo.' };
    }
    try {
      const batch = writeBatch(db);
      for (const pool of SEED_POOLS) {
        batch.set(doc(db, 'pools', pool.id), {
          id: pool.id,
          name: pool.name.slice(0, 120),
          modality: pool.modality,
          contestNumber: pool.contestNumber.slice(0, 20),
          drawDate: pool.drawDate,
          estimatedPrize: pool.estimatedPrize,
          quotaPrice: pool.quotaPrice,
          totalQuotas: pool.totalQuotas,
          status: pool.status,
          pixKey: pool.pixKey.slice(0, 160),
          pixHolder: pool.pixHolder.slice(0, 160),
          description: pool.description.slice(0, 600),
          maxNumber: pool.maxNumber,
          minDezenas: pool.minDezenas,
          maxDezenas: pool.maxDezenas,
          confirmedQuotas: 0,
          validatingQuotas: 0,
          confirmedAmount: 0,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const ticket of SEED_TICKETS) {
        batch.set(doc(db, 'tickets', ticket.id), {
          id: ticket.id,
          poolId: ticket.poolId,
          label: ticket.label.slice(0, 120),
          numbers: ticket.numbers,
          cost: ticket.cost,
          lotericaCode: ticket.lotericaCode.slice(0, 48),
          registeredBy: user.uid,
          registeredAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await loadPublicCatalog();
      return { ok: true, message: 'Catálogo inicial (3 bolões e 6 volantes) gravado no banco de dados.' };
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, 'pools');
      } catch {
        // Logged above
      }
      return { ok: false, message: 'Não foi possível gravar o catálogo inicial. Verifique suas permissões.' };
    }
  }, [user, isAdmin, loadPublicCatalog]);

  const verifyReceiptPublic = useCallback(async (rawCode: string): Promise<ReceiptVerification | null> => {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (code.length < 6 || code.length > 32) return null;
    try {
      const snap = await getDoc(doc(db, 'receiptVerifications', code));
      if (!snap.exists()) return null;
      const data = snap.data() as Record<string, unknown>;
      return {
        receiptCode: String(data.receiptCode ?? code),
        ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
        poolId: String(data.poolId ?? ''),
        poolName: String(data.poolName ?? ''),
        participantInitials: String(data.participantInitials ?? 'PA'),
        quotas: Number(data.quotas ?? 0),
        totalAmount: Number(data.totalAmount ?? 0),
        status: (data.status as ReceiptVerification['status']) ?? 'Em validação',
        verificationHash: String(data.verificationHash ?? ''),
        createdAt: toIso(data.createdAt),
        validatedAt: data.validatedAt ? toIso(data.validatedAt) : undefined,
      };
    } catch (error) {
      console.error('Erro ao consultar recibo público:', error);
      return null;
    }
  }, []);

  const submitReservation = useCallback(
    async (
      input: ReservationInput,
      proof?: VerifiedProofMetadata | null,
    ): Promise<{ ok: true; participation: Participation } | { ok: false; error: string }> => {
      if (!user) return { ok: false, error: 'Faça login com sua conta Google para reservar cotas.' };
      if (!catalogLoadedFromDb) {
        return {
          ok: false,
          error: 'O catálogo de bolões ainda não foi inicializado pela coordenação no banco de dados.',
        };
      }

      const partId = makeDocId('part');
      const codeSuffix = String(Date.now()).slice(-6);
      const receiptCode = `REC-2026-${codeSuffix}`;
      const nowIso = new Date().toISOString();
      const logId = makeDocId('aud');
      const verificationHash = generateAuditCode(`${receiptCode}|${user.uid}|${nowIso}`);

      try {
        const resultPool = await runTransaction(db, async (tx) => {
          const poolRef = doc(db, 'pools', input.poolId);
          const poolSnap = await tx.get(poolRef);
          if (!poolSnap.exists()) {
            throw new Error('POOL_NOT_FOUND');
          }
          const poolData = poolSnap.data() as Record<string, unknown>;
          const pool = mapPoolDoc(poolSnap.id, poolData);
          if (pool.status !== 'Aberto') {
            throw new Error('POOL_CLOSED');
          }
          const currentConfirmed = Number(pool.confirmedQuotas ?? 0);
          const currentValidating = Number(pool.validatingQuotas ?? 0);
          const available = pool.totalQuotas - currentConfirmed - currentValidating;
          if (input.quotas > available) {
            throw new Error(`INSUFFICIENT_QUOTAS:${Math.max(0, available)}`);
          }

          const hasPriorFeeInPool = participations.some(
            (p) =>
              p.poolId === pool.id &&
              p.ownerId === user.uid &&
              p.status !== 'Rejeitado' &&
              p.status !== 'Estornado' &&
              (p.organizationFee ?? 0) > 0,
          );
          const quotasAmount = Number((input.quotas * pool.quotaPrice).toFixed(2));
          const organizationFee = hasPriorFeeInPool ? 0 : Number((pool.organizationFee ?? 0).toFixed(2));
          const totalAmount = Number((quotasAmount + organizationFee).toFixed(2));
          const initialStatus: PaymentStatus = proof ? 'Comprovante enviado' : 'Em validação';

          const participationData: Record<string, unknown> = {
            id: partId,
            ownerId: user.uid,
            receiptCode,
            poolId: pool.id,
            participantName: input.participantName.trim().slice(0, 120),
            participantEmail: input.participantEmail.trim().toLowerCase().slice(0, 160),
            participantPhone: input.participantPhone.trim().slice(0, 32),
            quotas: input.quotas,
            quotasAmount,
            organizationFee,
            totalAmount,
            status: initialStatus,
            pixReference: input.pixReference.trim().toUpperCase().slice(0, 120),
            verificationHash: verificationHash.slice(0, 64),
            acceptedTermsAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (proof) {
            participationData.proofFileName = proof.fileName.slice(0, 120);
            participationData.proofMimeType = proof.mimeType;
            participationData.proofSizeBytes = proof.sizeBytes;
            participationData.proofSha256 = proof.sha256;
          }

          tx.update(poolRef, {
            validatingQuotas: currentValidating + input.quotas,
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'receiptVerifications', receiptCode), {
            receiptCode,
            ownerId: user.uid,
            poolId: pool.id,
            poolName: pool.name.slice(0, 120),
            participantInitials: getParticipantInitials(input.participantName),
            quotas: input.quotas,
            totalAmount,
            status: initialStatus,
            verificationHash: verificationHash.slice(0, 64),
            createdAt: serverTimestamp(),
          });
          tx.set(doc(db, 'participations', partId), participationData);
          tx.set(doc(db, 'auditLogs', logId), {
            id: logId,
            action: proof ? 'Comprovante enviado' : 'Reserva registrada',
            actor: input.participantName.trim().slice(0, 120),
            actorUid: user.uid,
            detail: `${receiptCode} (${input.quotas} ${input.quotas === 1 ? 'cota' : 'cotas'} · ${pool.name} · Taxa R$ ${organizationFee.toFixed(2)}) enviada para análise.`.slice(
              0,
              500,
            ),
            timestamp: serverTimestamp(),
          });

          return { pool, quotasAmount, organizationFee, totalAmount, initialStatus };
        });

        await loadPublicCatalog();

        return {
          ok: true,
          participation: {
            id: partId,
            ownerId: user.uid,
            receiptCode,
            poolId: resultPool.pool.id,
            participantName: input.participantName.trim(),
            participantEmail: input.participantEmail.trim().toLowerCase(),
            participantPhone: input.participantPhone.trim(),
            quotas: input.quotas,
            quotasAmount: resultPool.quotasAmount,
            organizationFee: resultPool.organizationFee,
            totalAmount: resultPool.totalAmount,
            status: resultPool.initialStatus,
            pixReference: input.pixReference.trim().toUpperCase(),
            verificationHash,
            proofFileName: proof?.fileName,
            proofMimeType: proof?.mimeType,
            proofSizeBytes: proof?.sizeBytes,
            proofSha256: proof?.sha256,
            createdAt: nowIso,
            updatedAt: nowIso,
            acceptedTermsAt: nowIso,
          },
        };
      } catch (error) {
        if (error instanceof Error) {
          if (error.message === 'POOL_NOT_FOUND') {
            return { ok: false, error: 'Bolão não encontrado.' };
          }
          if (error.message === 'POOL_CLOSED') {
            return { ok: false, error: 'Este bolão não está mais aberto para reservas.' };
          }
          if (error.message.startsWith('INSUFFICIENT_QUOTAS:')) {
            const left = error.message.split(':')[1] ?? '0';
            return {
              ok: false,
              error: left === '0' ? 'Todas as cotas deste bolão já foram reservadas.' : `Restam apenas ${left} cotas disponíveis neste bolão.`,
            };
          }
        }
        try {
          handleFirestoreError(error, OperationType.CREATE, `participations/${partId}`);
        } catch {
          // Logged above
        }
        return { ok: false, error: 'Não foi possível registrar sua reserva agora. Verifique sua conexão e tente novamente.' };
      }
    },
    [user, catalogLoadedFromDb, participations, loadPublicCatalog],
  );

  const approveParticipation = useCallback(
    async (participationId: string): Promise<boolean> => {
      if (!user || !isAdmin) return false;
      const logId = makeDocId('aud');
      try {
        await runTransaction(db, async (tx) => {
          const partRef = doc(db, 'participations', participationId);
          const partSnap = await tx.get(partRef);
          if (!partSnap.exists()) throw new Error('NOT_FOUND');
          const part = mapParticipationDoc(partSnap.id, partSnap.data() as Record<string, unknown>);
          if (part.status === 'Confirmado') return;

          const poolRef = doc(db, 'pools', part.poolId);
          const poolSnap = await tx.get(poolRef);
          if (!poolSnap.exists()) throw new Error('POOL_NOT_FOUND');
          const pool = mapPoolDoc(poolSnap.id, poolSnap.data() as Record<string, unknown>);

          const prevValidating = Number(pool.validatingQuotas ?? 0);
          const prevConfirmed = Number(pool.confirmedQuotas ?? 0);
          const prevAmount = Number(pool.confirmedAmount ?? 0);
          const prevFees = Number(pool.confirmedFees ?? 0);
          const wasPending =
            part.status === 'Em validação' ||
            part.status === 'Em análise' ||
            part.status === 'Comprovante enviado' ||
            part.status === 'Aguardando PIX' ||
            part.status === 'Aguardando pagamento';
          const nextValidating = wasPending ? Math.max(0, prevValidating - part.quotas) : prevValidating;

          tx.update(partRef, {
            status: 'Confirmado',
            validatedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.update(doc(db, 'receiptVerifications', part.receiptCode), {
            status: 'Confirmado',
            validatedAt: serverTimestamp(),
          });
          tx.update(poolRef, {
            validatingQuotas: nextValidating,
            confirmedQuotas: Math.min(pool.totalQuotas, prevConfirmed + part.quotas),
            confirmedAmount: Number((prevAmount + part.totalAmount).toFixed(2)),
            confirmedFees: Number((prevFees + (part.organizationFee ?? 0)).toFixed(2)),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'auditLogs', logId), {
            id: logId,
            action: 'Pagamento confirmado',
            actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
            actorUid: user.uid,
            detail: `Recibo ${part.receiptCode} (${part.participantName} · ${part.quotas} cotas) validado.`.slice(0, 500),
            timestamp: serverTimestamp(),
          });
        });
        await loadPublicCatalog();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, `participations/${participationId}`);
        } catch {
          // Logged above
        }
        return false;
      }
    },
    [user, isAdmin, loadPublicCatalog],
  );

  const rejectParticipation = useCallback(
    async (participationId: string, reason: string): Promise<boolean> => {
      if (!user || !isAdmin) return false;
      const cleanReason = (reason.trim() || 'Comprovante divergente ou não localizado no extrato.').slice(0, 300);
      const logId = makeDocId('aud');
      try {
        await runTransaction(db, async (tx) => {
          const partRef = doc(db, 'participations', participationId);
          const partSnap = await tx.get(partRef);
          if (!partSnap.exists()) throw new Error('NOT_FOUND');
          const part = mapParticipationDoc(partSnap.id, partSnap.data() as Record<string, unknown>);
          if (part.status === 'Rejeitado') return;

          const poolRef = doc(db, 'pools', part.poolId);
          const poolSnap = await tx.get(poolRef);
          if (!poolSnap.exists()) throw new Error('POOL_NOT_FOUND');
          const pool = mapPoolDoc(poolSnap.id, poolSnap.data() as Record<string, unknown>);

          const prevValidating = Number(pool.validatingQuotas ?? 0);
          const prevConfirmed = Number(pool.confirmedQuotas ?? 0);
          const prevAmount = Number(pool.confirmedAmount ?? 0);
          const prevFees = Number(pool.confirmedFees ?? 0);
          const wasPending =
            part.status === 'Em validação' ||
            part.status === 'Em análise' ||
            part.status === 'Comprovante enviado' ||
            part.status === 'Aguardando PIX' ||
            part.status === 'Aguardando pagamento';

          tx.update(partRef, {
            status: 'Rejeitado',
            validatedAt: serverTimestamp(),
            rejectionReason: cleanReason,
            updatedAt: serverTimestamp(),
          });
          tx.update(doc(db, 'receiptVerifications', part.receiptCode), {
            status: 'Rejeitado',
            validatedAt: serverTimestamp(),
          });
          tx.update(poolRef, {
            validatingQuotas: wasPending ? Math.max(0, prevValidating - part.quotas) : prevValidating,
            confirmedQuotas: part.status === 'Confirmado' ? Math.max(0, prevConfirmed - part.quotas) : prevConfirmed,
            confirmedAmount: part.status === 'Confirmado' ? Math.max(0, Number((prevAmount - part.totalAmount).toFixed(2))) : prevAmount,
            confirmedFees: part.status === 'Confirmado' ? Math.max(0, Number((prevFees - (part.organizationFee ?? 0)).toFixed(2))) : prevFees,
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'auditLogs', logId), {
            id: logId,
            action: 'Pagamento recusado',
            actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
            actorUid: user.uid,
            detail: `Recibo ${part.receiptCode} (${part.participantName}) recusado. Motivo: ${cleanReason}`.slice(0, 500),
            timestamp: serverTimestamp(),
          });
        });
        await loadPublicCatalog();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, `participations/${participationId}`);
        } catch {
          // Logged above
        }
        return false;
      }
    },
    [user, isAdmin, loadPublicCatalog],
  );

  const refundParticipation = useCallback(
    async (participationId: string, reason: string): Promise<boolean> => {
      if (!user || !isAdmin) return false;
      const cleanReason = (reason.trim() || 'Estorno autorizado pela coordenação.').slice(0, 300);
      const logId = makeDocId('aud');
      try {
        await runTransaction(db, async (tx) => {
          const partRef = doc(db, 'participations', participationId);
          const partSnap = await tx.get(partRef);
          if (!partSnap.exists()) throw new Error('NOT_FOUND');
          const part = mapParticipationDoc(partSnap.id, partSnap.data() as Record<string, unknown>);
          if (part.status !== 'Confirmado') throw new Error('NOT_CONFIRMED');

          const poolRef = doc(db, 'pools', part.poolId);
          const poolSnap = await tx.get(poolRef);
          if (!poolSnap.exists()) throw new Error('POOL_NOT_FOUND');
          const pool = mapPoolDoc(poolSnap.id, poolSnap.data() as Record<string, unknown>);

          const prevConfirmed = Number(pool.confirmedQuotas ?? 0);
          const prevAmount = Number(pool.confirmedAmount ?? 0);
          const prevFees = Number(pool.confirmedFees ?? 0);

          tx.update(partRef, {
            status: 'Estornado',
            refundReason: cleanReason,
            refundedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.update(doc(db, 'receiptVerifications', part.receiptCode), {
            status: 'Estornado',
            validatedAt: serverTimestamp(),
          });
          tx.update(poolRef, {
            confirmedQuotas: Math.max(0, prevConfirmed - part.quotas),
            confirmedAmount: Math.max(0, Number((prevAmount - part.totalAmount).toFixed(2))),
            confirmedFees: Math.max(0, Number((prevFees - (part.organizationFee ?? 0)).toFixed(2))),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'auditLogs', logId), {
            id: logId,
            action: 'Pagamento estornado',
            actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
            actorUid: user.uid,
            detail: `Recibo ${part.receiptCode} (${part.participantName} · ${part.quotas} cotas) estornado. Motivo: ${cleanReason}`.slice(0, 500),
            timestamp: serverTimestamp(),
          });
        });
        await loadPublicCatalog();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, `participations/${participationId}`);
        } catch {
          // Logged above
        }
        return false;
      }
    },
    [user, isAdmin, loadPublicCatalog],
  );

  const createPool = useCallback(
    async (input: CreatePoolInput): Promise<Pool | null> => {
      if (!user || !isAdmin) return null;
      const config = getModalityConfig(input.modality);
      const poolId = makeDocId('pool');
      const logId = makeDocId('aud');
      const nowIso = new Date().toISOString();
      const poolPayload = {
        id: poolId,
        name: input.name.trim().slice(0, 120),
        modality: input.modality,
        contestNumber: input.contestNumber.trim().slice(0, 20),
        drawDate: input.drawDate,
        estimatedPrize: input.estimatedPrize,
        quotaPrice: input.quotaPrice,
        organizationFee: Number((input.organizationFee ?? DEFAULT_ORGANIZATION_FEE).toFixed(2)),
        totalQuotas: input.totalQuotas,
        status: 'Aberto' as PoolStatus,
        pixKey: input.pixKey.trim().slice(0, 160),
        pixHolder: (input.pixHolder?.trim() || DEFAULT_PIX_HOLDER).slice(0, 160),
        description: input.description.trim().slice(0, 600),
        maxNumber: config.maxNumber,
        minDezenas: config.minDezenas,
        maxDezenas: config.maxDezenas,
        confirmedQuotas: 0,
        validatingQuotas: 0,
        confirmedAmount: 0,
        confirmedFees: 0,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'pools', poolId), poolPayload);
        batch.set(doc(db, 'auditLogs', logId), {
          id: logId,
          action: 'Bolão criado',
          actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
          actorUid: user.uid,
          detail: `Novo grupo "${poolPayload.name}" (${poolPayload.totalQuotas} cotas) aberto para reservas.`.slice(0, 500),
          timestamp: serverTimestamp(),
        });
        await batch.commit();
        await loadPublicCatalog();
        return {
          ...poolPayload,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.CREATE, `pools/${poolId}`);
        } catch {
          // Logged above
        }
        return null;
      }
    },
    [user, isAdmin, loadPublicCatalog],
  );

  const updatePoolStatus = useCallback(
    async (poolId: string, status: PoolStatus): Promise<boolean> => {
      if (!user || !isAdmin) return false;
      const target = pools.find((p) => p.id === poolId);
      if (!target || target.status === status) return false;
      const logId = makeDocId('aud');
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'pools', poolId), {
          status,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'auditLogs', logId), {
          id: logId,
          action: 'Status atualizado',
          actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
          actorUid: user.uid,
          detail: `Bolão "${target.name}" alterado para ${status}.`.slice(0, 500),
          timestamp: serverTimestamp(),
        });
        await batch.commit();
        await loadPublicCatalog();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, `pools/${poolId}`);
        } catch {
          // Logged above
        }
        return false;
      }
    },
    [user, isAdmin, pools, loadPublicCatalog],
  );

  const updateAllPoolsPix = useCallback(
    async (pixKey: string, pixHolder: string): Promise<boolean> => {
      if (!user || !isAdmin || pools.length === 0) return false;
      const cleanKey = pixKey.trim().slice(0, 160);
      const cleanHolder = pixHolder.trim().slice(0, 160);
      if (cleanKey.length < 5 || cleanHolder.length < 3) return false;
      const logId = makeDocId('aud');
      try {
        const batch = writeBatch(db);
        for (const pool of pools) {
          batch.update(doc(db, 'pools', pool.id), {
            pixKey: cleanKey,
            pixHolder: cleanHolder,
            updatedAt: serverTimestamp(),
          });
        }
        batch.set(doc(db, 'auditLogs', logId), {
          id: logId,
          action: 'Chave PIX atualizada',
          actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
          actorUid: user.uid,
          detail: `Chave PIX (${cleanKey}) e favorecido (${cleanHolder}) aplicados em ${pools.length} bolões.`.slice(0, 500),
          timestamp: serverTimestamp(),
        });
        await batch.commit();
        await loadPublicCatalog();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, 'pools');
        } catch {
          // Logged above
        }
        return false;
      }
    },
    [user, isAdmin, pools, loadPublicCatalog],
  );

  const savePoolDrawResult = useCallback(
    async (poolId: string, drawnNumbers: number[], netPrizeAmount: number): Promise<boolean> => {
      if (!user || !isAdmin) return false;
      const target = pools.find((p) => p.id === poolId);
      if (!target) return false;
      const logId = makeDocId('aud');
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'pools', poolId), {
          drawnNumbers,
          netPrizeAmount: Math.max(0, Number(netPrizeAmount.toFixed(2))),
          status: 'Sorteado',
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'auditLogs', logId), {
          id: logId,
          action: 'Resultado publicado',
          actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
          actorUid: user.uid,
          detail: `Dezenas (${drawnNumbers.join(', ')}) e prêmio líquido registrados em "${target.name}".`.slice(0, 500),
          timestamp: serverTimestamp(),
        });
        await batch.commit();
        await loadPublicCatalog();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, `pools/${poolId}`);
        } catch {
          // Logged above
        }
        return false;
      }
    },
    [user, isAdmin, pools, loadPublicCatalog],
  );

  const registerTicket = useCallback(
    async (poolId: string, label: string, sortedNumbers: number[], lotericaCode: string): Promise<boolean> => {
      if (!user || !isAdmin) return false;
      const pool = pools.find((p) => p.id === poolId);
      if (!pool) return false;
      const ticketId = makeDocId('tkt');
      const logId = makeDocId('aud');
      const ticketCost = estimateTicketCost(pool.modality, sortedNumbers.length);
      const nextIndex = tickets.filter((t) => t.poolId === poolId).length + 1;
      const finalLabel = (label.trim() || `Volante ${String(nextIndex).padStart(2, '0')} · ${sortedNumbers.length} dezenas`).slice(0, 120);
      const finalCode = (
        lotericaCode.trim().toUpperCase() || `CX-${String(Math.floor(1000 + Math.random() * 9000))}-${pool.contestNumber}`
      ).slice(0, 48);
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'tickets', ticketId), {
          id: ticketId,
          poolId,
          label: finalLabel,
          numbers: sortedNumbers,
          cost: ticketCost,
          lotericaCode: finalCode,
          registeredBy: user.uid,
          registeredAt: serverTimestamp(),
        });
        batch.set(doc(db, 'auditLogs', logId), {
          id: logId,
          action: 'Volante registrado',
          actor: (user.displayName || user.email || 'Coordenação').slice(0, 120),
          actorUid: user.uid,
          detail: `${finalLabel} (${finalCode}) incluído em "${pool.name}".`.slice(0, 500),
          timestamp: serverTimestamp(),
        });
        await batch.commit();
        await loadPublicCatalog();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.CREATE, `tickets/${ticketId}`);
        } catch {
          // Logged above
        }
        return false;
      }
    },
    [user, isAdmin, pools, tickets, loadPublicCatalog],
  );

  const addCoordinator = useCallback(
    async (uid: string, label: string, email: string): Promise<{ ok: boolean; message: string }> => {
      if (!user || !isPrimaryAdmin) {
        return { ok: false, message: 'Somente o administrador principal pode gerenciar coordenadores.' };
      }
      const cleanUid = uid.trim();
      const cleanLabel = label.trim();
      if (!/^[a-zA-Z0-9_-]{4,128}$/.test(cleanUid)) {
        return { ok: false, message: 'Informe um ID de usuário (UID) válido.' };
      }
      if (cleanLabel.length < 2) {
        return { ok: false, message: 'Informe um nome ou função para o coordenador.' };
      }
      try {
        await setDoc(doc(db, 'admins', cleanUid), {
          uid: cleanUid,
          label: cleanLabel.slice(0, 120),
          email: email.trim().slice(0, 160),
          addedBy: user.uid,
          addedAt: serverTimestamp(),
        });
        await loadCoordinators();
        return { ok: true, message: `Coordenador "${cleanLabel}" autorizado com sucesso.` };
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.CREATE, `admins/${cleanUid}`);
        } catch {
          // Logged above
        }
        return { ok: false, message: 'Não foi possível autorizar este coordenador.' };
      }
    },
    [user, isPrimaryAdmin, loadCoordinators],
  );

  const removeCoordinator = useCallback(
    async (uid: string): Promise<boolean> => {
      if (!user || !isPrimaryAdmin) return false;
      try {
        await deleteDoc(doc(db, 'admins', uid));
        await loadCoordinators();
        return true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.DELETE, `admins/${uid}`);
        } catch {
          // Logged above
        }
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
