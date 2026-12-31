import { AlertCircle, CheckCircle2, Clock, FileCheck, Lock, RotateCcw, XCircle } from 'lucide-react';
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
  if (status === 'Comprovante enviado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#065A42] whitespace-nowrap">
        <FileCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Comprovante enviado
      </span>
    );
  }
  if (status === 'Em validação' || status === 'Em análise') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A6700] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {status}
      </span>
    );
  }
  if (status === 'Estornado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4A5D56] whitespace-nowrap">
        <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Estornado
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
      {status}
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
  if (status === 'Em andamento') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A6700] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Em andamento
      </span>
    );
  }
  if (status === 'Rascunho') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#667871] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Rascunho
      </span>
    );
  }
  if (status === 'Cancelado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B42318] whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Cancelado
      </span>
    );
  }
  if (status === 'Encerrado' || status === 'Finalizado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4A5D56] whitespace-nowrap">
        <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {status}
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
