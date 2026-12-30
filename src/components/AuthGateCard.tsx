import { ArrowLeft, Eye, EyeOff, Loader2, Lock, MailCheck, ShieldAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { BrandMark } from './BrandMark';

interface AuthGateCardProps {
  mode: 'login' | 'forbidden' | 'verify-email';
  targetArea: 'participant' | 'admin';
  userEmail?: string | null;
  signingIn: boolean;
  error: string | null;
  notice?: string | null;
  onSignIn: () => void;
  onSignInWithEmail?: (email: string, password: string) => void;
  onResetPassword?: (email: string) => void;
  onResendVerification?: () => void;
  onRefreshVerification?: () => void;
  onBackHome: () => void;
  onSwitchToParticipant?: () => void;
  onLogout?: () => void;
}

export function AuthGateCard({
  mode,
  targetArea,
  userEmail,
  signingIn,
  error,
  notice,
  onSignIn,
  onSignInWithEmail,
  onResetPassword,
  onResendVerification,
  onRefreshVerification,
  onBackHome,
  onSwitchToParticipant,
  onLogout,
}: AuthGateCardProps) {
  const isAdminArea = targetArea === 'admin';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleEmailSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onSignInWithEmail || signingIn) return;
    onSignInWithEmail(email, password);
  };

  return (
    <div className="min-h-screen bg-[#071A12] flex flex-col">
      <header className="bg-[#05160E] border-b border-white/10 px-5 sm:px-6 h-[68px] flex items-center justify-between">
        <button type="button" onClick={onBackHome} className="focus-ring rounded-md">
          <BrandMark inverted />
        </button>
        <button
          type="button"
          onClick={onBackHome}
          className="focus-ring inline-flex items-center gap-1.5 text-xs font-medium text-white/80 hover:text-[#F4C948] transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Voltar ao início
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-5">
        <div className="w-full max-w-md bg-white border border-[#DCE4DF] rounded-2xl p-8 shadow-2xl">
          <div
            className={`w-12 h-12 rounded-xl inline-flex items-center justify-center mb-5 ${
              mode === 'forbidden'
                ? 'bg-[#FEF3F2] text-[#B42318]'
                : mode === 'verify-email'
                  ? 'bg-[#FEF6DC] text-[#8A6100]'
                  : 'bg-[#ECF6F2] text-[#063B2D]'
            }`}
          >
            {mode === 'forbidden' ? (
              <ShieldAlert className="w-6 h-6" aria-hidden="true" />
            ) : mode === 'verify-email' ? (
              <MailCheck className="w-6 h-6" aria-hidden="true" />
            ) : (
              <Lock className="w-6 h-6" aria-hidden="true" />
            )}
          </div>

          {mode === 'forbidden' ? (
            <>
              <h1 className="font-display text-2xl font-semibold text-[#063B2D]">Acesso restrito</h1>
              <p className="text-sm text-[#4A5D56] mt-2 leading-relaxed">
                A conta conectada (<strong className="text-[#10201B]">{userEmail}</strong>) não possui permissão de
                coordenação para abrir o painel administrativo.
              </p>
              <div className="mt-6 space-y-2.5">
                {onSwitchToParticipant && (
                  <button
                    type="button"
                    onClick={onSwitchToParticipant}
                    className="focus-ring w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#063B2D] rounded-xl hover:bg-[#0A5A43] transition-colors"
                  >
                    Ir para área do participante
                  </button>
                )}
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="focus-ring w-full py-2.5 px-4 text-sm font-medium text-[#063B2D] border border-[#C9D3CE] rounded-xl hover:bg-[#F6F8F6] transition-colors"
                  >
                    Entrar com outra conta
                  </button>
                )}
              </div>
            </>
          ) : mode === 'verify-email' ? (
            <>
              <h1 className="font-display text-2xl font-semibold text-[#063B2D]">Confirme seu e-mail</h1>
              <p className="text-sm text-[#4A5D56] mt-2 leading-relaxed">
                Por segurança, o acesso ao painel exige um e-mail verificado. Confirme o endereço{' '}
                <strong className="text-[#10201B]">{userEmail}</strong> pelo link enviado ou entre com sua conta Google.
              </p>

              {error && (
                <p
                  role="alert"
                  className="mt-4 p-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]"
                >
                  {error}
                </p>
              )}

              {notice && (
                <p
                  role="status"
                  className="mt-4 p-3 rounded-lg bg-[#ECF6F2] border border-[#BFE0D2] text-xs text-[#063B2D]"
                >
                  {notice}
                </p>
              )}

              <div className="mt-6 space-y-2.5">
                {onRefreshVerification && (
                  <button
                    type="button"
                    onClick={onRefreshVerification}
                    disabled={signingIn}
                    className="focus-ring w-full py-2.5 px-4 text-sm font-semibold text-[#062418] bg-[#F4C948] rounded-xl hover:bg-[#F7D56C] transition-colors disabled:opacity-60"
                  >
                    Já verifiquei meu e-mail
                  </button>
                )}
                {onResendVerification && (
                  <button
                    type="button"
                    onClick={onResendVerification}
                    disabled={signingIn}
                    className="focus-ring w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#063B2D] rounded-xl hover:bg-[#0A5A43] transition-colors disabled:opacity-60"
                  >
                    Enviar link de verificação
                  </button>
                )}
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="focus-ring w-full py-2.5 px-4 text-sm font-medium text-[#063B2D] border border-[#C9D3CE] rounded-xl hover:bg-[#F6F8F6] transition-colors"
                  >
                    Sair e entrar com outra conta
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold text-[#0A7A58] mb-1.5">
                {isAdminArea ? 'Área protegida · Coordenação' : 'Área protegida · Participante'}
              </p>
              <h1 className="font-display text-2xl font-semibold text-[#063B2D]">
                {isAdminArea ? 'Entrar na Administração' : 'Entrar no seu painel'}
              </h1>
              <p className="text-sm text-[#4A5D56] mt-2 leading-relaxed">
                {isAdminArea
                  ? 'Acesse com sua conta Google autorizada ou com e-mail e senha cadastrados no Firebase.'
                  : 'Faça login para reservar cotas, enviar comprovantes verificados e acessar seus recibos individuais com PDF e QR Code.'}
              </p>

              {error && (
                <p
                  role="alert"
                  className="mt-4 p-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]"
                >
                  {error}
                </p>
              )}

              {notice && (
                <p
                  role="status"
                  className="mt-4 p-3 rounded-lg bg-[#ECF6F2] border border-[#BFE0D2] text-xs text-[#063B2D]"
                >
                  {notice}
                </p>
              )}

              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="focus-ring mt-6 w-full inline-flex items-center justify-center gap-2.5 py-3 px-4 text-sm font-semibold text-[#062418] bg-[#F4C948] rounded-xl hover:bg-[#F7D56C] transition-colors disabled:opacity-60"
              >
                {signingIn ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Conectando...
                  </>
                ) : (
                  'Continuar com Google'
                )}
              </button>

              {onSignInWithEmail && (
                <>
                  <div className="my-5 flex items-center gap-3 text-[11px] font-medium text-[#667871]">
                    <span className="h-px flex-1 bg-[#E2E8E4]" />
                    <span>ou entre com e-mail e senha</span>
                    <span className="h-px flex-1 bg-[#E2E8E4]" />
                  </div>

                  <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                    <div>
                      <label htmlFor="auth-email" className="block text-xs font-medium text-[#35463F] mb-1">
                        E-mail
                      </label>
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="seu@email.com"
                        className="focus-ring w-full px-3.5 py-2.5 text-sm text-[#10201B] bg-[#FAFBFB] border border-[#C9D3CE] rounded-xl"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="auth-password" className="block text-xs font-medium text-[#35463F]">
                          Senha
                        </label>
                        {onResetPassword && (
                          <button
                            type="button"
                            onClick={() => onResetPassword(email)}
                            disabled={signingIn}
                            className="focus-ring text-[11px] font-medium text-[#0A7A58] hover:text-[#063B2D] disabled:opacity-60"
                          >
                            Esqueci minha senha
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Digite sua senha"
                          className="focus-ring w-full pl-3.5 pr-10 py-2.5 text-sm text-[#10201B] bg-[#FAFBFB] border border-[#C9D3CE] rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          className="focus-ring absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#667871] hover:text-[#10201B] rounded-md"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={signingIn}
                      className="focus-ring w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#063B2D] rounded-xl hover:bg-[#0A5A43] transition-colors disabled:opacity-60"
                    >
                      Entrar com e-mail e senha
                    </button>
                  </form>
                </>
              )}

              <p className="text-xs text-[#667871] mt-4 text-center">
                Sessão protegida com autenticação verificada e controle de permissões por conta.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
