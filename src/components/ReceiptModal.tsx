import { Check, Copy, Download, FileCheck, Loader2, Printer, Share2, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Participation, Pool, Ticket } from '../types/bolao';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDezena,
  OFFICIAL_RECEIPT_DISCLAIMER,
} from '../utils/bolaoLogic';
import { buildVerificationUrl, downloadReceiptPdf, generateReceiptQrDataUrl } from '../utils/pdfReceipt';
import { BrandMark } from './BrandMark';
import { PaymentStatusLabel } from './StatusLabel';

interface ReceiptModalProps {
  participation: Participation | null;
  pool: Pool | undefined;
  tickets: Ticket[];
  onClose: () => void;
}

export function ReceiptModal({ participation, pool, tickets, onClose }: ReceiptModalProps) {
  const [copied, setCopied] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  useEffect(() => {
    if (!participation) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [participation, onClose]);

  useEffect(() => {
    if (!participation) {
      setQrUrl(null);
      setPdfError(null);
      return;
    }
    let active = true;
    generateReceiptQrDataUrl(participation.receiptCode, participation.verificationHash)
      .then((dataUrl) => {
        if (active) setQrUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrUrl(null);
      });
    return () => {
      active = false;
    };
  }, [participation]);

  if (!participation || !pool) return null;

  const poolTickets = tickets.filter((t) => t.poolId === pool.id);
  const sharePercent = pool.totalQuotas > 0 ? (participation.quotas / pool.totalQuotas) * 100 : 0;
  const orgFee = participation.organizationFee ?? 0;
  const quotasAmount = participation.quotasAmount ?? Math.max(0, participation.totalAmount - orgFee);
  const verifyUrl = buildVerificationUrl(participation.receiptCode, participation.verificationHash);
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `Comprovante Bolão Inteligente\nRecibo: ${participation.receiptCode}\nBolão: ${pool.name}\nSituação: ${participation.status}\nCódigo: ${participation.verificationHash}\nVerificar: ${verifyUrl}`,
  )}`;

  const handleCopyHash = async () => {
    try {
      await navigator.clipboard.writeText(participation.verificationHash);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  const handleDownloadPdf = async () => {
    setPdfError(null);
    setDownloadingPdf(true);
    try {
      await downloadReceiptPdf(participation, pool, tickets);
    } catch {
      setPdfError('Não foi possível gerar o PDF agora. Use a opção Imprimir.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04251C]/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-dialog-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white border border-[#DFE5E1] rounded-xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-5 border-b border-[#DFE5E1]">
          <div>
            <BrandMark showEmblem={false} />
            <h2 id="receipt-dialog-title" className="text-sm text-[#4A5D56] mt-1">
              Comprovante auditável de participação coletiva
            </h2>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="focus-ring inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#062418] bg-[#F4C948] rounded-lg hover:bg-[#F7D56C] transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Baixar PDF
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#063B2D] border border-[#CBE4D8] bg-[#ECF6F2] rounded-lg hover:bg-[#DDF0E7] transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="focus-ring inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#10201B] border border-[#DFE5E1] rounded-lg hover:bg-[#F6F7F6] transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar comprovante"
              className="focus-ring p-2 text-[#4A5D56] hover:text-[#10201B] hover:bg-[#F0F3F1] rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {pdfError && (
            <p role="alert" className="text-xs text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-lg px-3 py-2">
              {pdfError}
            </p>
          )}

          <div className="flex flex-wrap items-baseline justify-between gap-4 pb-5 border-b border-[#DFE5E1]">
            <div>
              <p className="text-xs text-[#667871]">Número do recibo</p>
              <p className="font-mono text-xl font-semibold text-[#063B2D] tabular-nums mt-0.5">
                {participation.receiptCode}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs text-[#667871] mb-1">Situação financeira</p>
              <PaymentStatusLabel status={participation.status} />
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
            <div>
              <dt className="text-xs text-[#667871]">Participante</dt>
              <dd className="font-medium text-[#10201B] mt-0.5">{participation.participantName}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">E-mail vinculado</dt>
              <dd className="text-[#10201B] mt-0.5">{participation.participantEmail}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Bolão / Concurso</dt>
              <dd className="font-medium text-[#10201B] mt-0.5">
                {pool.name} · Conc. {pool.contestNumber}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Data do sorteio</dt>
              <dd className="text-[#10201B] mt-0.5 tabular-nums">{formatDate(pool.drawDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Quantidade e fração</dt>
              <dd className="font-medium text-[#10201B] mt-0.5 tabular-nums">
                {participation.quotas} {participation.quotas === 1 ? 'cota' : 'cotas'} de {pool.totalQuotas} ({sharePercent.toFixed(4).replace('.', ',')}%)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Composição financeira</dt>
              <dd className="text-xs text-[#10201B] mt-0.5 tabular-nums">
                Cotas: <strong className="font-mono">{formatCurrency(quotasAmount)}</strong> · Taxa única:{' '}
                <strong className="font-mono">{formatCurrency(orgFee)}</strong>
              </dd>
              <dd className="font-mono text-sm font-semibold text-[#063B2D] mt-0.5 tabular-nums">
                Total: {formatCurrency(participation.totalAmount)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Identificador PIX</dt>
              <dd className="font-mono text-xs text-[#10201B] mt-1 break-all">{participation.pixReference}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Registro e conferência</dt>
              <dd className="text-xs text-[#10201B] mt-1 tabular-nums">
                Emitido em {formatDateTime(participation.createdAt)}
                {participation.validatedAt ? ` · Validado em ${formatDateTime(participation.validatedAt)}` : ''}
              </dd>
            </div>
          </dl>

          {participation.proofFileName && participation.proofSha256 && (
            <div className="p-3.5 bg-[#ECF6F2] border border-[#CBE4D8] rounded-lg flex items-start gap-2.5 text-xs text-[#063B2D]">
              <FileCheck className="w-4 h-4 text-[#0A7A58] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-semibold">Comprovante validado: {participation.proofFileName}</p>
                <p className="font-mono text-[11px] text-[#4A5D56] break-all mt-0.5">
                  SHA-256: {participation.proofSha256}
                </p>
              </div>
            </div>
          )}

          {participation.rejectionReason && (
            <div className="p-4 bg-[#FEF3F2] border border-[#FECDCA] rounded-lg text-sm text-[#B42318]">
              <p className="font-medium">Motivo da recusa</p>
              <p className="mt-1 text-xs">{participation.rejectionReason}</p>
            </div>
          )}

          {participation.refundReason && (
            <div className="p-4 bg-[#F6F7F6] border border-[#C9D3CE] rounded-lg text-sm text-[#35463F]">
              <p className="font-medium">Motivo do estorno</p>
              <p className="mt-1 text-xs">{participation.refundReason}</p>
            </div>
          )}

          {/* QR Code & Verification Hash Block */}
          <div className="p-4 bg-[#F6F7F6] border border-[#DFE5E1] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {qrUrl && (
                <img
                  src={qrUrl}
                  alt={`QR Code de verificação do recibo ${participation.receiptCode}`}
                  className="w-20 h-20 rounded-md border border-[#DFE5E1] bg-white p-1 shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-[#667871]">
                  <ShieldCheck className="w-4 h-4 text-[#0A7A58] shrink-0" aria-hidden="true" />
                  <span>Código de verificação e QR Code</span>
                </div>
                <p className="font-mono text-sm font-semibold text-[#10201B] tracking-wide tabular-nums mt-1">
                  {participation.verificationHash}
                </p>
                <p className="text-[11px] text-[#667871] mt-1">
                  Escaneie o QR Code para conferir a autenticidade na área pública.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyHash}
              className="focus-ring no-print inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#063B2D] bg-white border border-[#DFE5E1] rounded-md hover:bg-[#ECF6F2] transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
              {copied ? 'Copiado' : 'Copiar código'}
            </button>
          </div>

          {poolTickets.length > 0 && (
            <div className="pt-2">
              <p className="text-xs font-medium text-[#4A5D56] mb-3">
                Jogos oficiais vinculados a este bolão ({poolTickets.length})
              </p>
              <div className="divide-y divide-[#DFE5E1] border border-[#DFE5E1] rounded-lg">
                {poolTickets.map((ticket) => (
                  <div key={ticket.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-[#10201B]">{ticket.label}</p>
                      <p className="font-mono text-[11px] text-[#667871] mt-0.5">{ticket.lotericaCode}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ticket.numbers.map((n) => (
                        <span
                          key={n}
                          className="w-7 h-7 rounded-full bg-[#F0F3F1] text-[#063B2D] font-mono text-[11px] font-semibold inline-flex items-center justify-center tabular-nums"
                        >
                          {formatDezena(n)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-[#5C4500] bg-[#FEF9E7] border border-[#F4C948]/60 rounded-lg px-4 py-3 text-center">
            {OFFICIAL_RECEIPT_DISCLAIMER}
          </p>
        </div>
      </div>
    </div>
  );
}
