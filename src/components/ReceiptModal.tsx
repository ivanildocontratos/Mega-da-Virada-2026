import { Check, Copy, Download, FileCheck, Loader2, Printer, Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Participation, Pool, Ticket } from '../types/bolao';
import {
  formatCurrency,
  formatDateTimeBrasilia,
  formatDezena,
  formatQuotaLabel,
  isPendingPaymentStatus,
} from '../utils/bolaoLogic';
import {
  buildShortValidationLink,
  buildVerificationUrl,
  downloadReceiptPdf,
  generateReceiptQrDataUrl,
  getReceiptStatusCopy,
} from '../utils/pdfReceipt';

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

  const statusCopy = getReceiptStatusCopy(participation);
  const poolTickets = tickets.filter((t) => t.poolId === pool.id);
  const orgFee = participation.organizationFee ?? 0;
  const quotasAmount = participation.quotasAmount ?? Math.max(0, participation.totalAmount - orgFee);
  const quotaLabel = formatQuotaLabel(participation.quotas, participation.quotaNumber);
  const emissionDate = new Date(participation.createdAt);
  const yearLabel = Number.isNaN(emissionDate.getTime())
    ? String(new Date().getFullYear())
    : String(emissionDate.getFullYear());
  const versionLabel = `v${participation.receiptVersion ?? 1}`;
  const verifyUrl = buildVerificationUrl(participation.receiptCode, participation.verificationHash);
  const shortValidationLink = buildShortValidationLink(participation.receiptCode);
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `RECIBO DE PARTICIPAÇÃO — ${pool.name}\nCódigo: ${participation.receiptCode}\nCotas: ${participation.quotas} (${quotaLabel})\nTotal: ${formatCurrency(participation.totalAmount)}\nSituação: ${statusCopy.shortLabel}\nValide em: ${verifyUrl}`,
  )}`;

  const statusBoxClass =
    statusCopy.tone === 'confirmed'
      ? 'bg-[#EEFAF2] border-[#A7F3D0]'
      : statusCopy.tone === 'pending'
        ? 'bg-[#FFFBEB] border-[#FCD34D]'
        : statusCopy.tone === 'rejected'
          ? 'bg-[#FEF2F2] border-[#FECACA]'
          : 'bg-[#F3F4F6] border-[#D1D5DB]';

  const statusHeadingClass =
    statusCopy.tone === 'confirmed'
      ? 'text-[#15803D]'
      : statusCopy.tone === 'pending'
        ? 'text-[#B45309]'
        : statusCopy.tone === 'rejected'
          ? 'text-[#B91C1C]'
          : 'text-[#374151]';

  const statusValueClass =
    statusCopy.tone === 'confirmed'
      ? 'text-[#166534]'
      : statusCopy.tone === 'pending'
        ? 'text-[#B45309]'
        : statusCopy.tone === 'rejected'
          ? 'text-[#B91C1C]'
          : 'text-[#4B5563]';

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(participation.receiptCode);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04251C]/60 backdrop-blur-[2px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-dialog-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-xl shadow-2xl border border-[#DFE5E1]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 bg-[#F6F8F6] border-b border-[#DFE5E1]">
          <span className="text-xs font-medium text-[#4A5D56]">
            {statusCopy.tone === 'confirmed'
              ? 'Recibo oficial de acordo coletivo'
              : statusCopy.tone === 'pending'
                ? 'Recibo provisório · atualiza após confirmação do PIX'
                : 'Registro de recibo'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#0F4123] transition-colors whitespace-nowrap disabled:opacity-60"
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
              className="focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#14532D] border border-[#CBE4D8] bg-[#ECF6F2] rounded-lg hover:bg-[#DDF0E7] transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#10201B] bg-white border border-[#DFE5E1] rounded-lg hover:bg-[#F0F3F1] transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar comprovante"
              className="focus-ring p-1.5 text-[#4A5D56] hover:text-[#10201B] hover:bg-[#E7ECE9] rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Receipt Document Sheet — mirrors reference PDF */}
        <article className="bg-white">
          {/* Deep Emerald Header Banner */}
          <header className="bg-[#14532D] px-6 sm:px-9 py-6 text-white">
            <h2
              id="receipt-dialog-title"
              className="text-xl sm:text-2xl font-bold tracking-tight uppercase"
            >
              RECIBO DE PARTICIPAÇÃO
            </h2>
            <p className="text-sm font-medium text-[#DCEEE3] uppercase mt-1 tracking-wide">
              {pool.name}
              {pool.contestNumber ? ` · CONCURSO ${pool.contestNumber}` : ''}
            </p>
            <p className="text-xs text-[#C4E0CE] mt-1.5">
              Documento interno de acordo coletivo. Não é comprovante oficial de aposta.
            </p>
          </header>

          <div className="px-6 sm:px-9 py-7 space-y-6">
            {pdfError && (
              <p
                role="alert"
                className="no-print text-xs text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-lg px-3 py-2"
              >
                {pdfError}
              </p>
            )}

            {/* Participant Section */}
            <section className="pb-6 border-b border-[#E5E7EB]">
              <p className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                Participante
              </p>
              <p className="text-xl sm:text-2xl font-bold text-[#111827] uppercase mt-1 break-words">
                {participation.participantName}
              </p>
              <p className="text-sm text-[#4B5563] mt-1 break-words">
                {participation.participantCpfMasked ? (
                  <>CPF: {participation.participantCpfMasked} · </>
                ) : null}
                {participation.participantEmail}
                {participation.participantPhone ? ` · ${participation.participantPhone}` : ''}
              </p>
            </section>

            {/* 3-Column Metadata Grid (2 rows) */}
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-6 pb-6 border-b border-[#E5E7EB]">
              <div>
                <dt className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                  {participation.quotas === 1 ? 'Nº da cota' : `Cotas (${participation.quotas})`}
                </dt>
                <dd className="text-xl font-bold text-[#111827] font-mono tabular-nums mt-1">
                  {quotaLabel}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                  {isPendingPaymentStatus(participation.status) ? 'Valor reservado' : 'Valor pago'}
                </dt>
                <dd className="text-xl font-bold text-[#111827] tabular-nums mt-1">
                  {formatCurrency(participation.totalAmount)}
                </dd>
                <dd className="text-[11px] text-[#6B7280] tabular-nums mt-0.5">
                  {orgFee > 0
                    ? `Cotas: ${formatCurrency(quotasAmount)} · Taxa única: ${formatCurrency(orgFee)}`
                    : `${participation.quotas} ${participation.quotas === 1 ? 'cota' : 'cotas'} · ${formatCurrency(quotasAmount)}`}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                  Pagamento
                </dt>
                <dd className={`text-lg font-bold mt-1 ${statusValueClass}`}>
                  {statusCopy.shortLabel}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                  Ano
                </dt>
                <dd className="text-base font-bold text-[#111827] tabular-nums mt-1">{yearLabel}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                  Emissão (Brasília)
                </dt>
                <dd className="text-base text-[#111827] tabular-nums mt-1">
                  {formatDateTimeBrasilia(participation.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                  Versão
                </dt>
                <dd className="text-base font-bold text-[#111827] mt-1">{versionLabel}</dd>
              </div>
            </dl>

            {/* Status Confirmation Box + Real QR Code */}
            <section
              className={`rounded-xl border p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5 ${statusBoxClass}`}
            >
              <div className="space-y-2.5 min-w-0">
                <h3 className={`text-base font-bold uppercase tracking-wide ${statusHeadingClass}`}>
                  {statusCopy.heading}
                </h3>
                <p className="text-xs sm:text-[13px] leading-relaxed text-[#374151]">
                  {statusCopy.description}
                </p>
                <p className="text-xs sm:text-[13px] font-bold leading-relaxed text-[#B45309]">
                  O recibo não substitui o comprovante oficial da aposta emitido pela CAIXA.
                </p>
              </div>
              <div className="flex flex-col items-center shrink-0">
                <div className="w-28 h-28 bg-white rounded-lg border border-[#D1D5DB]/70 p-1.5 flex items-center justify-center">
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt={`QR Code de validação do recibo ${participation.receiptCode}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Loader2 className="w-5 h-5 text-[#14532D] animate-spin" aria-hidden="true" />
                  )}
                </div>
                <span className="text-[10px] font-medium text-[#4B5563] uppercase tracking-wider mt-1.5">
                  QR Code de validação
                </span>
              </div>
            </section>

            {/* Rejection / Refund details */}
            {participation.rejectionReason && (
              <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-sm text-[#B91C1C]">
                <p className="font-semibold">Motivo da recusa</p>
                <p className="mt-1 text-xs">{participation.rejectionReason}</p>
              </div>
            )}

            {participation.refundReason && (
              <div className="p-4 bg-[#F3F4F6] border border-[#D1D5DB] rounded-lg text-sm text-[#374151]">
                <p className="font-semibold">Motivo do estorno</p>
                <p className="mt-1 text-xs">{participation.refundReason}</p>
              </div>
            )}

            {/* Proof SHA-256 metadata if uploaded */}
            {participation.proofFileName && participation.proofSha256 && (
              <div className="p-3.5 bg-[#ECF6F2] border border-[#CBE4D8] rounded-lg flex items-start gap-2.5 text-xs text-[#14532D]">
                <FileCheck className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold">Comprovante anexado: {participation.proofFileName}</p>
                  <p className="font-mono text-[11px] text-[#4A5D56] break-all mt-0.5">
                    SHA-256: {participation.proofSha256}
                  </p>
                </div>
              </div>
            )}

            {/* Validation Code Section */}
            <section className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">
                  Código de validação
                </p>
                <p className="font-mono text-lg sm:text-xl font-bold text-[#111827] tracking-wide tabular-nums mt-0.5">
                  {participation.receiptCode}
                </p>
                <p className="text-xs text-[#6B7280] mt-1 break-all">
                  Valide em: {shortValidationLink}
                </p>
                <p className="text-[11px] text-[#6B7280] font-mono mt-1 break-all">
                  Hash: {participation.verificationHash} · Ref. PIX: {participation.pixReference}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="focus-ring no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#14532D] bg-white border border-[#DFE5E1] rounded-md hover:bg-[#ECF6F2] transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                {copied ? 'Copiado' : 'Copiar código'}
              </button>
            </section>

            {/* Footer Legal Notice (mirrors reference PDF) */}
            <footer className="pt-5 border-t border-[#E5E7EB]">
              <p className="text-[11px] leading-relaxed text-[#6B7280]">
                Recibo emitido eletronicamente pelo Bolão Inteligente. Cada versão é imutável:
                alterações geram nova versão com histórico de auditoria. Guarde este documento. Em
                caso de dúvida, consulte o organizador do bolão.
              </p>
            </footer>

            {/* Official Registered Tickets (when available) */}
            {poolTickets.length > 0 && (
              <section className="pt-2">
                <p className="text-[11px] font-semibold text-[#14532D] uppercase tracking-wider mb-3">
                  Volantes registrados vinculados ({poolTickets.length})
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
                            className="w-7 h-7 rounded-full bg-[#F0F3F1] text-[#14532D] font-mono text-[11px] font-semibold inline-flex items-center justify-center tabular-nums"
                          >
                            {formatDezena(n)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
