import { ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReceiptVerification } from '../types/bolao';
import { formatCurrency, formatDateTimeBrasilia, formatQuotaLabel } from '../utils/bolaoLogic';
import { generateReceiptQrDataUrl } from '../utils/pdfReceipt';
import { PaymentStatusLabel } from './StatusLabel';

interface PublicReceiptModalProps {
  verification: ReceiptVerification | null;
  onClose: () => void;
}

export function PublicReceiptModal({ verification, onClose }: PublicReceiptModalProps) {
  const [qrUrl, setQrUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!verification) {
      setQrUrl(null);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    let active = true;
    generateReceiptQrDataUrl(verification.receiptCode, verification.verificationHash)
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrUrl(null);
      });
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [verification, onClose]);

  if (!verification) return null;

  const isConfirmed = verification.status === 'Confirmado';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04251C]/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="public-receipt-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-[#DFE5E1] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#14532D] px-6 py-5 text-white flex items-start justify-between gap-4">
          <div>
            <h2 id="public-receipt-title" className="text-lg font-bold uppercase tracking-tight">
              Validação de Recibo
            </h2>
            <p className="text-xs text-[#C4E0CE] mt-1">
              Conferência pública de autenticidade (dados pessoais protegidos pela LGPD)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar verificação"
            className="focus-ring p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-baseline justify-between gap-4 pb-4 border-b border-[#E5E7EB]">
            <div>
              <p className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                Código de validação
              </p>
              <p className="font-mono text-xl font-bold text-[#111827] tabular-nums mt-0.5">
                {verification.receiptCode}
              </p>
            </div>
            <PaymentStatusLabel status={verification.status} />
          </div>

          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-[11px] text-[#6B7280] uppercase tracking-wider">Titular (iniciais)</dt>
              <dd className="font-bold text-[#111827] mt-0.5">{verification.participantInitials}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#6B7280] uppercase tracking-wider">Bolão</dt>
              <dd className="font-medium text-[#111827] mt-0.5">{verification.poolName}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#6B7280] uppercase tracking-wider">Cotas</dt>
              <dd className="font-mono font-bold tabular-nums mt-0.5">
                {formatQuotaLabel(verification.quotas)} ({verification.quotas})
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#6B7280] uppercase tracking-wider">Valor total</dt>
              <dd className="font-mono font-bold text-[#14532D] tabular-nums mt-0.5">
                {formatCurrency(verification.totalAmount)}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[11px] text-[#6B7280] uppercase tracking-wider">Emissão (Brasília)</dt>
              <dd className="text-xs text-[#111827] tabular-nums mt-0.5">
                {formatDateTimeBrasilia(verification.createdAt)}
                {verification.validatedAt ? ` · Validado em ${formatDateTimeBrasilia(verification.validatedAt)}` : ''}
              </dd>
            </div>
          </dl>

          <div
            className={`p-4 rounded-xl border flex items-center gap-4 ${
              isConfirmed ? 'bg-[#EEFAF2] border-[#A7F3D0]' : 'bg-[#FFFBEB] border-[#FCD34D]'
            }`}
          >
            {qrUrl && (
              <img
                src={qrUrl}
                alt={`QR Code do recibo ${verification.receiptCode}`}
                className="w-20 h-20 rounded-lg border border-[#D1D5DB]/70 bg-white p-1 shrink-0"
              />
            )}
            <div className="min-w-0 space-y-1">
              <div
                className={`flex items-center gap-1.5 text-xs font-bold uppercase ${
                  isConfirmed ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                {isConfirmed ? 'Recibo autêntico e confirmado' : 'Registro localizado · aguardando validação'}
              </div>
              <p className="font-mono text-xs font-semibold text-[#111827] break-all">
                Hash: {verification.verificationHash}
              </p>
              <p className="text-[11px] font-bold text-[#B45309]">
                O recibo não substitui o comprovante oficial da aposta emitido pela CAIXA.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
