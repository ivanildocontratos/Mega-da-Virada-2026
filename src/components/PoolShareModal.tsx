import { Check, Copy, Share2, Ticket as TicketIcon, Users, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { Participation, Pool, Ticket } from '../types/bolao';
import {
  buildPoolShareUrl,
  buildWhatsAppInviteText,
  calculatePoolMetrics,
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  formatDezena,
} from '../utils/bolaoLogic';
import { BrandMark } from './BrandMark';
import { PoolStatusLabel } from './StatusLabel';

interface PoolShareModalProps {
  pool: Pool | null;
  participations: Participation[];
  tickets: Ticket[];
  onClose: () => void;
  onReserve: (poolId: string) => void;
}

export function PoolShareModal({ pool, participations, tickets, onClose, onReserve }: PoolShareModalProps) {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!pool) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pool, onClose]);

  useEffect(() => {
    if (!pool) {
      setQrUrl(null);
      return;
    }
    let active = true;
    const url = buildPoolShareUrl(pool.id);
    QRCode.toDataURL(url, {
      width: 220,
      margin: 1,
      color: { dark: '#063B2D', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((dataUrl) => {
        if (active) setQrUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrUrl(null);
      });
    return () => {
      active = false;
    };
  }, [pool]);

  if (!pool) return null;

  const metrics = calculatePoolMetrics(pool, participations, tickets);
  const poolTickets = tickets.filter((t) => t.poolId === pool.id);
  const shareUrl = buildPoolShareUrl(pool.id);
  const inviteText = buildWhatsAppInviteText(pool, metrics.availableQuotas, shareUrl);
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(inviteText)}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04251C]/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pool-share-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white border border-[#DFE5E1] rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-[#DFE5E1] flex items-start justify-between gap-4">
          <div>
            <BrandMark showEmblem={false} />
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="text-xs font-medium text-[#667871]">
                {pool.modality} · Conc. {pool.contestNumber}
              </span>
              <PoolStatusLabel status={pool.status} />
            </div>
            <h2 id="pool-share-title" className="font-display text-2xl font-semibold text-[#063B2D] mt-1">
              {pool.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes do bolão"
            className="focus-ring p-2 text-[#4A5D56] hover:text-[#10201B] hover:bg-[#F0F3F1] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <p className="text-sm text-[#4A5D56] leading-relaxed">{pool.description}</p>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-[#FAFBFB] border border-[#E6ECE8] rounded-xl text-sm">
            <div>
              <dt className="text-xs text-[#667871]">Valor da cota</dt>
              <dd className="font-mono font-semibold text-[#063B2D] tabular-nums mt-0.5">
                {formatCurrency(pool.quotaPrice)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Taxa única</dt>
              <dd className="font-mono font-medium text-[#10201B] tabular-nums mt-0.5">
                {formatCurrency(pool.organizationFee ?? 0)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Disponíveis</dt>
              <dd className="font-mono font-semibold text-[#10201B] tabular-nums mt-0.5">
                {metrics.availableQuotas}/{pool.totalQuotas}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#667871]">Sorteio</dt>
              <dd className="font-medium text-[#10201B] tabular-nums mt-0.5">{formatDate(pool.drawDate)}</dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#4A5D56]">
            <div className="flex items-center gap-2 p-3 border border-[#E6ECE8] rounded-lg">
              <Users className="w-4 h-4 text-[#0A7A58] shrink-0" aria-hidden="true" />
              <span>
                Prêmio estimado: <strong className="text-[#10201B]">{formatCompactCurrency(pool.estimatedPrize)}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 p-3 border border-[#E6ECE8] rounded-lg">
              <TicketIcon className="w-4 h-4 text-[#0A7A58] shrink-0" aria-hidden="true" />
              <span>
                Volantes documentados: <strong className="text-[#10201B]">{poolTickets.length}</strong>
              </span>
            </div>
          </div>

          <div className="p-4 bg-[#ECF6F2] border border-[#CBE4D8] rounded-xl text-xs text-[#063B2D] space-y-1 leading-relaxed">
            <p className="font-semibold">Regras de participação e transparência</p>
            <p>
              A taxa de organização ({formatCurrency(pool.organizationFee ?? 0)}) é cobrada uma única vez por
              participante neste bolão — nunca por cota — e fica separada do dinheiro destinado às apostas.
            </p>
            <p>As cotas somente são garantidas após validação efetiva do PIX pela coordenação.</p>
          </div>

          {poolTickets.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-[#4A5D56] mb-2">Volantes vinculados ({poolTickets.length})</p>
              <div className="divide-y divide-[#EDF1EE] border border-[#DFE5E1] rounded-xl max-h-44 overflow-y-auto">
                {poolTickets.map((ticket) => (
                  <div key={ticket.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-[#10201B]">{ticket.label}</p>
                      <p className="font-mono text-[11px] text-[#667871]">{ticket.lotericaCode}</p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {ticket.numbers.map((n) => (
                        <span
                          key={n}
                          className="w-6 h-6 rounded-full bg-[#F0F3F1] text-[#063B2D] font-mono text-[10px] font-semibold inline-flex items-center justify-center tabular-nums"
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

          {/* Share & QR Invite */}
          <div className="p-4 bg-[#F6F8F6] border border-[#DFE5E1] rounded-xl flex flex-col sm:flex-row sm:items-center gap-4">
            {qrUrl && (
              <img
                src={qrUrl}
                alt={`QR Code de convite para ${pool.name}`}
                className="w-24 h-24 rounded-lg border border-[#DFE5E1] bg-white p-1 shrink-0"
              />
            )}
            <div className="flex-1 min-w-0 space-y-2">
              <p className="text-xs font-semibold text-[#063B2D]">Convite e link compartilhável</p>
              <p className="font-mono text-[11px] text-[#4A5D56] break-all bg-white border border-[#DFE5E1] rounded-md px-2.5 py-1.5">
                {shareUrl}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="focus-ring inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#063B2D] bg-white border border-[#C9D3CE] rounded-lg hover:bg-[#ECF6F2] whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Link copiado' : 'Copiar link'}
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0A7A58] rounded-lg hover:bg-[#065A42] whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Compartilhar no WhatsApp
                </a>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[#EDF1EE]">
            <button
              type="button"
              onClick={onClose}
              className="focus-ring px-4 py-2.5 text-xs font-medium text-[#4A5D56] hover:text-[#10201B]"
            >
              Fechar
            </button>
            {pool.status === 'Aberto' && metrics.availableQuotas > 0 && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReserve(pool.id);
                }}
                className="focus-ring px-5 py-2.5 text-xs font-semibold text-[#062418] bg-[#F4C948] hover:bg-[#F7D56C] rounded-xl transition-colors"
              >
                Reservar cota neste bolão
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
