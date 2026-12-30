import { ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReceiptVerification } from '../types/bolao';
import { formatCurrency, formatDateTime } from '../utils/bolaoLogic';
import { generateReceiptQrDataUrl } from '../utils/pdfReceipt';
import { BrandMark } from './BrandMark';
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04251C]/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="public-receipt-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-[#DFE5E1] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[#DFE5E1]">
          <div>
            <BrandMark showEmblem={false} />
            <h2 id="public-receipt-title" className="text-sm text-[#4A5D56] mt-1">
              Verificação pública de autenticidade (dados pessoais protegidos)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar verificação"
            className="focus-ring p-2 text-[#4A5D56] hover:text-[#10201B] hover:bg-[#F0F3F1] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-baseline justify-between gap-4 pb-4 border-b border-[#DFE5E1]">
            <div>
              <p className="text-xs text-[#667871]">Recibo verificado</p>
              <p className="font-mono text-xl font-semibold text-[#063B2D] tabular-nums mt-0.5">
                {verification.receiptCode}
              </p>
            </div>
            <PaymentStatusLabel status={verification.status} />
          </div>

          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-[#667871]">Titular (iniciais)</dt>
              <dd className="font-medium text-[#10201B] mt-0.5">{verification.participantInitials}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Bolão</dt>
              <dd className="font-medium text-[#10201B] mt-0.5">{verification.poolName}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Cotas</dt>
              <dd className="font-mono tabular-nums mt-0.5">{verification.quotas}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Valor total</dt>
              <dd className="font-mono font-semibold text-[#063B2D] tabular-nums mt-0.5">
                {formatCurrency(verification.totalAmount)}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-[#667871]">Registro</dt>
              <dd className="text-xs text-[#10201B] tabular-nums mt-0.5">
                Emitido em {formatDateTime(verification.createdAt)}
                {verification.validatedAt ? ` · Validado em ${formatDateTime(verification.validatedAt)}` : ''}
              </dd>
            </div>
          </dl>

          <div className="p-4 bg-[#F6F7F6] border border-[#DFE5E1] rounded-lg flex items-center gap-4">
            {qrUrl && (
              <img
                src={qrUrl}
                alt={`QR Code do recibo ${verification.receiptCode}`}
                className="w-16 h-16 rounded border border-[#DFE5E1] bg-white p-1 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[#0A7A58] font-medium">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                Autenticidade confirmada
              </div>
              <p className="font-mono text-sm font-semibold text-[#10201B] mt-1">{verification.verificationHash}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
