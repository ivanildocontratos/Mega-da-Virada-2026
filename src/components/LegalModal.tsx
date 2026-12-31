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
                  de 18 anos. O recibo emitido comprova a participação no acordo coletivo identificado e{' '}
                  <strong>não substitui o comprovante oficial da aposta emitido pela CAIXA</strong>.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">2. Valor da cota e taxa única de organização</h3>
                <p className="mt-1">
                  O valor de cada cota destina-se exclusivamente ao custeio das apostas oficiais. A taxa de organização
                  (padrão R$ 5,00, quando aplicável ao bolão) é cobrada{' '}
                  <strong>uma única vez por participante por bolão</strong> — nunca por cota — e permanece contabilmente
                  separada do montante das apostas. Em compras adicionais do mesmo participante no mesmo bolão, a taxa
                  não é cobrada novamente.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">3. Reserva, pagamento PIX e confirmação</h3>
                <p className="mt-1">
                  O envio do comprovante PIX não equivale à confirmação automática. A reserva percorre as etapas{' '}
                  <strong>Comprovante enviado / Em validação</strong> até conferência manual no extrato bancário pela
                  coordenação. A cota somente é considerada garantida após o status <strong>Confirmado</strong>.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">4. Apostas, gerador auxiliar e rateio</h3>
                <p className="mt-1">
                  Qualquer gerador de combinações (Surpresinha) atua apenas como ferramenta auxiliar e não promete
                  aumento de probabilidade nem previsão de resultados. Somente bilhetes protocolados na lotérica com
                  código registrado integram as apostas oficiais. O rateio de eventual prêmio líquido é proporcional às
                  cotas confirmadas, com arredondamento exato em centavos.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">5. Cancelamento, recusa e estorno</h3>
                <p className="mt-1">
                  Desistências devem ser solicitadas antes do protocolo dos bilhetes oficiais na lotérica. Pagamentos
                  divergentes são marcados como <strong>Rejeitado</strong> e devoluções após confirmação são
                  registradas como <strong>Estornado</strong> com justificativa na trilha de auditoria. Após o registro
                  dos jogos na lotérica, o valor da cota fica comprometido com o concurso.
                </p>
              </section>
            </>
          ) : (
            <>
              <section>
                <h3 className="font-semibold text-[#063B2D]">1. Dados coletados e finalidade</h3>
                <p className="mt-1">
                  Coletamos nome, e-mail, telefone/WhatsApp, identificador de transação PIX e metadados de integridade
                  do comprovante (assinatura SHA-256) exclusivamente para identificar o titular da cota, viabilizar
                  estornos quando aplicável e manter a auditoria do bolão.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">2. Sigilo na verificação pública</h3>
                <p className="mt-1">
                  A consulta pública por número de recibo ou QR Code exibe apenas iniciais do titular, nome do bolão,
                  quantidade de cotas, valor, situação e código de verificação — nunca e-mail, telefone ou dados
                  bancários completos.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">3. Assistente informativo e não envio de dados pessoais</h3>
                <p className="mt-1">
                  O Assistente Bolão Inteligente opera em modo somente informativo e recebe apenas métricas agregadas e
                  regras gerais dos bolões. Nome, e-mail, telefone e identificadores individuais não são enviados ao
                  serviço do assistente.
                </p>
              </section>
              <section>
                <h3 className="font-semibold text-[#063B2D]">4. Segurança, retenção e direitos do titular (LGPD)</h3>
                <p className="mt-1">
                  O acesso aos dados completos é restrito ao próprio titular autenticado e à coordenação autorizada. As
                  ações críticas (aprovação, recusa, estorno e protocolo de volantes) ficam registradas em trilha de
                  auditoria. Você pode solicitar confirmação, correção de dados ou exclusão de informações pessoais não
                  vinculadas a obrigação de prestação de contas diretamente com a coordenação do grupo.
                </p>
              </section>
            </>
          )}

          <p className="text-xs text-[#667871] pt-3 border-t border-[#EDF1EE]">
            Aviso: este texto é um rascunho operacional alinhado às regras do MVP 2.0 e deve ser revisado e formalizado
            por advogado habilitado (incluindo análise regulatória de taxa de administração, tributação e canal do
            encarregado LGPD) antes da operação comercial em escala.
          </p>
        </div>
      </div>
    </div>
  );
}
