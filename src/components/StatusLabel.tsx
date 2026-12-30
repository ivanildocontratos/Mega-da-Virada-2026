import { AlertCircle, CheckCircle2, Clock, Lock, XCircle } from 'lucide-react';
import type { PaymentStatus, PoolStatus } from '../types/bolao';

export function PaymentStatusLabel({ status }: { status: PaymentStatus }) {
  if (status === 'Confirmado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0A6A4C] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Confirmado
      </span>
    );
  }
  if (status === 'Em validação') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A6700] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Em validação
      </span>
    );
  }
  if (status === 'Rejeitado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B42318] whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Recusado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4A5D56] whitespace-nowrap">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Aguardando PIX
    </span>
  );
}

export function PoolStatusLabel({ status }: { status: PoolStatus }) {
  if (status === 'Aberto') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0A6A4C] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Aberto
      </span>
    );
  }
  if (status === 'Encerrado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4A5D56] whitespace-nowrap">
        <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Encerrado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#96702E] whitespace-nowrap">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Sorteado
    </span>
  );
}
