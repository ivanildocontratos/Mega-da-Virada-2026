import { Loader2, MessageSquare, Send, ShieldCheck, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import type { AdminAlert, FinancialBreakdown, Participation, Pool, Ticket } from '../types/bolao';
import { calculatePoolMetrics } from '../utils/bolaoLogic';

interface AssistantDrawerProps {
  role: 'participant' | 'admin';
  pools: Pool[];
  participations: Participation[];
  tickets: Ticket[];
  alerts?: AdminAlert[];
  financial?: FinancialBreakdown;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant' | 'error';
  text: string;
}

const QUICK_PROMPTS_PARTICIPANT = [
  'Como funciona a taxa de organização de R$ 5,00?',
  'Quando minha cota fica confirmada?',
  'O recibo PDF substitui o bilhete da CAIXA?',
];

const QUICK_PROMPTS_ADMIN = [
  'Resuma a situação financeira atual (cotas x taxas).',
  'Quais pendências e alertas exigem atenção agora?',
  'Sugira melhorias operacionais antes do sorteio.',
];

export function AssistantDrawer({
  role,
  pools,
  participations,
  tickets,
  alerts,
  financial,
}: AssistantDrawerProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const buildSanitizedContext = () => {
    const poolsSummary = pools.slice(0, 20).map((pool) => {
      const m = calculatePoolMetrics(pool, participations, tickets);
      return {
        name: pool.name,
        modality: pool.modality,
        contestNumber: pool.contestNumber,
        status: pool.status,
        quotaPrice: pool.quotaPrice,
        organizationFee: pool.organizationFee ?? 0,
        totalQuotas: pool.totalQuotas,
        confirmedQuotas: m.confirmedQuotas,
        validatingQuotas: m.validatingQuotas,
        availableQuotas: m.availableQuotas,
        ticketsCount: m.ticketsCount,
        drawDate: pool.drawDate,
        hasDrawnResult: Boolean(pool.drawnNumbers && pool.drawnNumbers.length > 0),
      };
    });

    if (role === 'admin' && financial) {
      return {
        poolsSummary,
        financialSummary: {
          confirmedQuotasAmount: financial.confirmedQuotasAmount,
          confirmedFeesAmount: financial.confirmedFeesAmount,
          pendingAmount: financial.pendingAmount,
          rejectedAmount: financial.rejectedAmount,
          refundedAmount: financial.refundedAmount,
          pendingCount: financial.pendingCount,
          confirmedCount: financial.confirmedCount,
        },
        alerts: (alerts ?? []).slice(0, 15).map((a) => `${a.title}: ${a.detail}`),
      };
    }

    const confirmed = participations.filter((p) => p.status === 'Confirmado');
    const pending = participations.filter(
      (p) =>
        p.status === 'Em validação' ||
        p.status === 'Em análise' ||
        p.status === 'Comprovante enviado' ||
        p.status === 'Aguardando PIX' ||
        p.status === 'Aguardando pagamento',
    );
    return {
      poolsSummary,
      myReceiptsSummary: {
        totalReceipts: participations.length,
        confirmedQuotas: confirmed.reduce((s, p) => s + p.quotas, 0),
        pendingCount: pending.length,
      },
    };
  };

  const askQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, sender: 'user', text: question }]);
    setLoading(true);
    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          question,
          context: buildSanitizedContext(),
        }),
      });
      const data = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok || !data.answer) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            sender: 'error',
            text: data.error || 'Não foi possível consultar o assistente agora.',
          },
        ]);
        return;
      }
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, sender: 'assistant', text: data.answer! }]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: 'error',
          text: 'Falha de conexão com o servidor do assistente. Tente novamente.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void askQuestion(input);
  };

  const quickPrompts = role === 'admin' ? QUICK_PROMPTS_ADMIN : QUICK_PROMPTS_PARTICIPANT;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="no-print focus-ring fixed bottom-5 left-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#062418] bg-[#F4C948] hover:bg-[#F7D56C] rounded-xl shadow-lg border border-[#D8B238] transition-colors"
      >
        <MessageSquare className="w-4 h-4" aria-hidden="true" />
        <span>Assistente</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#04251C]/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assistant-drawer-title"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md h-full bg-white shadow-2xl border-l border-[#DFE5E1] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#063B2D] text-white flex items-center justify-between gap-3">
              <div>
                <h2 id="assistant-drawer-title" className="font-display text-lg font-semibold leading-tight">
                  Assistente Bolão Inteligente
                </h2>
                <p className="text-[11px] text-white/75 mt-0.5">
                  Modo {role === 'admin' ? 'Coordenação (leitura)' : 'Participante'} · sem dados pessoais
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar assistente"
                className="focus-ring p-2 text-white/80 hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-2.5 bg-[#ECF6F2] border-b border-[#CBE4D8] flex items-center gap-2 text-[11px] text-[#063B2D]">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#0A7A58]" aria-hidden="true" />
              <span>Somente informativo: nunca confirma pagamentos, altera saldos ou aprova cotas.</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FAFBFB]">
              {messages.length === 0 && (
                <div className="space-y-3">
                  <p className="text-xs text-[#4A5D56] leading-relaxed">
                    {role === 'admin'
                      ? 'Pergunte sobre pendências de validação, separação entre cotas e taxas de organização, ou alertas dos bolões ativos.'
                      : 'Tire dúvidas sobre regras, taxa única de organização, comprovantes PIX, recibos em PDF ou conferência de resultados.'}
                  </p>
                  <div className="space-y-2">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void askQuestion(prompt)}
                        className="focus-ring w-full text-left px-3 py-2 text-xs text-[#063B2D] bg-white border border-[#DFE5E1] rounded-lg hover:bg-[#ECF6F2] transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`max-w-[90%] px-3.5 py-2.5 rounded-xl text-xs leading-relaxed whitespace-pre-wrap ${
                    msg.sender === 'user'
                      ? 'ml-auto bg-[#063B2D] text-white'
                      : msg.sender === 'error'
                        ? 'mr-auto bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318]'
                        : 'mr-auto bg-white border border-[#DFE5E1] text-[#10201B]'
                  }`}
                >
                  {msg.text}
                </div>
              ))}

              {loading && (
                <div className="mr-auto inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs bg-white border border-[#DFE5E1] text-[#4A5D56]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  Consultando...
                </div>
              )}
            </div>

            <form onSubmit={handleSubmit} className="p-3 border-t border-[#DFE5E1] bg-white flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Digite sua dúvida..."
                aria-label="Pergunta ao Assistente Bolão Inteligente"
                className="focus-ring flex-1 px-3 py-2 text-sm border border-[#C9D3CE] rounded-lg"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Enviar pergunta"
                className="focus-ring p-2.5 bg-[#063B2D] text-white rounded-lg hover:bg-[#08523F] disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
