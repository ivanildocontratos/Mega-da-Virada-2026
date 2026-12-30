import { FileText, ShieldCheck, X } from 'lucide-react';
import { useEffect } from 'react';
import { BrandMark } from './BrandMark';

export type LegalTab = 'terms' | 'privacy';

interface LegalModalProps {
  openTab: LegalTab | null;
  onChangeTab: (tab: LegalTab) => void;
  onClose: () => void;
}

export function LegalModal({ openTab, onChangeTab, onClose }: LegalModalProps) {
  useEffect(() => {
    if (!openTab) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openTab, onClose]);

  if (!openTab) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04251C]/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-white border border-[#DFE5E1] rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-[#DFE5E1] flex items-start justify-between gap-4">
          <div>
            <BrandMark showEmblem={false} />
            <h2 id="legal-modal-title" className="text-sm text-[#4A5D56] mt-1">
              Documentos de transparência e proteção de dados
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar documentos legais"
            className="focus-ring p-2 text-[#4A5D56] hover:text-[#10201B] hover:bg-[#F0F3F1] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div role="tablist" aria-label="Documentos legais" className="px-6 pt-4 border-b border-[#DFE5E1] flex items-center gap-2 bg-[#FAFBFB]">
          <button
            type="button"
            role="tab"
            aria-selected={openTab === 'terms'}
            onClick={() => onChangeTab('terms')}
            className={`focus-ring inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              openTab === 'terms'
                ? 'border-[#063B2D] text-[#063B2D]'
                : 'border-transparent text-[#667871] hover:text-[#10201B]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            Termos de Uso e Regras
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={openTab === 'privacy'}
            onClick={() => onChangeTab('privacy')}
            className={`focus-ring inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              openTab === 'privacy'
                ? 'border-[#063B2D] text-[#063B2D]'
                : 'border-transparent text-[#667871] hover:text-[#10201B]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Privacidade (LGPD)
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm text-[#35463F] leading-relaxed">
          {openTab === 'terms' ? (
            <>
              <section>
                <h3 className="font-semibold text-[#063B2D]">1. Natureza do serviço</h3>
                <p className="mt-1">
                  O Bolão Inteligente atua como ferramenta de organização coletiva independente, sem qualquer vínculo,
                  patrocínio ou afiliação oficial com a Caixa Econômica Federal. A participação é exclusiva para maiores
                  de 18 anos.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">2. Reserva, pagamento PIX e confirmação</h3>
                <p className="mt-1">
                  Toda reserva entra inicialmente com situação <strong>Em validação</strong>. A cota somente é
                  considerada garantida após a confirmação efetiva do PIX pela coordenação e emissão do status{' '}
                  <strong>Confirmado</strong> no recibo digital.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">3. Divisão de eventuais prêmios</h3>
                <p className="mt-1">
                  O rateio de qualquer prêmio líquido recebido é estritamente proporcional à fração de cotas
                  confirmadas de cada participante em relação ao total de cotas do grupo registrado no recibo.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">4. Cancelamento e reembolso</h3>
                <p className="mt-1">
                  Pedidos de desistência devem ser solicitados antes do protocolo dos bilhetes oficiais na lotérica.
                  Após o registro das apostas e emissão do código da lotérica, o valor da cota fica comprometido com os
                  jogos do concurso.
                </p>
              </section>
            </>
          ) : (
            <>
              <section>
                <h3 className="font-semibold text-[#063B2D]">1. Dados coletados</h3>
                <p className="mt-1">
                  Coletamos nome, e-mail, telefone/WhatsApp, identificador de transação PIX e metadados de integridade
                  do comprovante (assinatura SHA-256) exclusivamente para identificar o titular da cota e garantir a
                  auditoria do bolão.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">2. Sigilo na verificação pública</h3>
                <p className="mt-1">
                  A consulta pública por número de recibo ou QR Code exibe apenas iniciais do titular, nome do bolão,
                  quantidade de cotas, valor, situação e código de verificação — nunca e-mail, telefone ou dados
                  bancários.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">3. Segurança e retenção</h3>
                <p className="mt-1">
                  O acesso aos dados completos é restrito ao próprio titular autenticado e à coordenação autorizada. As
                  ações críticas ficam registradas em trilha imutável de auditoria para segurança de todos os
                  participantes.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">4. Direitos do titular (LGPD)</h3>
                <p className="mt-1">
                  Você pode solicitar confirmação, correção de dados cadastrais ou exclusão de informações pessoais não
                  vinculadas a obrigação de auditoria contábil diretamente com a coordenação do grupo.
                </p>
              </section>
            </>
          )}

          <p className="text-xs text-[#667871] pt-3 border-t border-[#EDF1EE]">
            Aviso: este texto é um modelo operacional inicial e deve ser revisado por assessoria jurídica antes da
            operação comercial em escala.
          </p>
        </div>
      </div>
    </div>
  );
}
