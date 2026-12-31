import { useCallback, useEffect, useState } from 'react';
import {
  ensureSupabaseInitialized,
  getSupabaseClient,
  isSupabaseConfigured,
  supabase,
  supabaseConfigError,
} from '../lib/supabase';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

export interface AuthState {
  user: AuthUser | null;
  authReady: boolean;
  isAdmin: boolean;
  isPrimaryAdmin: boolean;
  googleEnabled: boolean;
  authError: string | null;
  authNotice: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<boolean>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  signUpWithEmail: (email: string, password: string, fullName: string) => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  refreshVerification: () => Promise<boolean>;
  logout: () => Promise<void>;
}

function mapSupabaseUser(raw: {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown>;
}): AuthUser {
  const metaName =
    typeof raw.user_metadata?.full_name === 'string' && raw.user_metadata.full_name.trim()
      ? raw.user_metadata.full_name.trim()
      : null;
  const avatar =
    typeof raw.user_metadata?.avatar_url === 'string' && raw.user_metadata.avatar_url.trim()
      ? raw.user_metadata.avatar_url.trim()
      : null;
  return {
    uid: raw.id,
    email: raw.email ?? null,
    displayName: metaName ?? (raw.email ? raw.email.split('@')[0] : 'Participante'),
    photoURL: avatar,
    emailVerified: Boolean(raw.email_confirmed_at),
  };
}

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Seu e-mail ainda não foi confirmado. Abra o link enviado para sua caixa de entrada.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'Este e-mail já possui uma conta cadastrada. Use a opção "Entrar".';
  }
  if (lower.includes('password should be at least')) {
    return 'A senha precisa ter pelo menos 6 caracteres.';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'O formato do e-mail informado não é válido.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.';
  }
  if (lower.includes('provider is not enabled')) {
    return 'Este provedor de login não está ativado no painel do Supabase.';
  }
  return message || 'Não foi possível concluir a autenticação agora.';
}

async function fetchUserRoles(uid: string): Promise<{ isAdmin: boolean; isPrimaryAdmin: boolean }> {
  if (!supabase) return { isAdmin: false, isPrimaryAdmin: false };
  try {
    const { data, error } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', uid);
    if (error || !Array.isArray(data)) {
      return { isAdmin: false, isPrimaryAdmin: false };
    }
    const roles = data.map((row) => String(row.role));
    const isPrimaryAdmin = roles.includes('superadmin');
    const isAdmin = isPrimaryAdmin || roles.includes('admin');
    return { isAdmin, isPrimaryAdmin };
  } catch {
    return { isAdmin: false, isPrimaryAdmin: false };
  }
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isPrimaryAdmin, setIsPrimaryAdmin] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const hydrateSessionUser = useCallback(
    async (
      rawUser: {
        id: string;
        email?: string | null;
        email_confirmed_at?: string | null;
        user_metadata?: Record<string, unknown>;
      } | null,
    ) => {
      if (!rawUser) {
        setUser(null);
        setIsAdmin(false);
        setIsPrimaryAdmin(false);
        return;
      }
      const mapped = mapSupabaseUser(rawUser);
      setUser(mapped);
      const roles = await fetchUserRoles(rawUser.id);
      setIsAdmin(roles.isAdmin);
      setIsPrimaryAdmin(roles.isPrimaryAdmin);
    },
    [],
  );

  // Detect live Supabase auth provider availability (email / google) without exposing secrets
  useEffect(() => {
    let active = true;
    fetch('/api/supabase/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.authProviders) return;
        setGoogleEnabled(Boolean(data.authProviders.google));
      })
      .catch(() => {
        if (active) setGoogleEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      await ensureSupabaseInitialized();
      if (!active) return;

      const client = getSupabaseClient();
      if (!client || !isSupabaseConfigured) {
        setAuthError(
          supabaseConfigError ??
            'Supabase não está configurado neste ambiente. Adicione VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em Settings > Secrets.',
        );
        setAuthReady(true);
        return;
      }

      try {
        const { data } = await client.auth.getSession();
        if (!active) return;
        await hydrateSessionUser(data.session?.user ?? null);
      } catch {
        // Ignore transient session load errors
      } finally {
        if (active) setAuthReady(true);
      }

      const { data: subscription } = client.auth.onAuthStateChange((_event, session) => {
        void hydrateSessionUser(session?.user ?? null).finally(() => {
          if (active) setAuthReady(true);
        });
      });
      unsubscribe = () => subscription.subscription.unsubscribe();
    })();

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [hydrateSessionUser]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!supabase) {
      setAuthError('Supabase não está configurado neste ambiente. Adicione VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em Settings > Secrets.');
      return false;
    }
    if (!googleEnabled) {
      setAuthError('O login com Google ainda não está ativado no Supabase. Use e-mail e senha abaixo.');
      return false;
    }
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) {
        setAuthError(translateAuthError(error.message));
        return false;
      }
      return true;
    } catch {
      setAuthError('Não foi possível iniciar o login com Google agora.');
      return false;
    } finally {
      setSigningIn(false);
    }
  }, [googleEnabled]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      if (!supabase) {
        setAuthError('Supabase não está configurado neste ambiente. Adicione VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em Settings > Secrets.');
        return false;
      }
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        setAuthError('Informe seu e-mail e sua senha para entrar.');
        return false;
      }
      setAuthError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          setAuthError(translateAuthError(error.message));
          return false;
        }
        await hydrateSessionUser(data.user ?? null);
        return true;
      } catch {
        setAuthError('Não foi possível autenticar com e-mail e senha agora.');
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [hydrateSessionUser],
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, fullName: string): Promise<boolean> => {
      if (!supabase) {
        setAuthError('Supabase não está configurado neste ambiente. Adicione VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em Settings > Secrets.');
        return false;
      }
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = fullName.trim();
      if (cleanName.length < 2) {
        setAuthError('Informe seu nome completo (mínimo 2 caracteres).');
        return false;
      }
      if (!cleanEmail || !password) {
        setAuthError('Informe um e-mail válido e crie uma senha.');
        return false;
      }
      if (password.length < 6) {
        setAuthError('A senha precisa ter pelo menos 6 caracteres.');
        return false;
      }
      setAuthError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { full_name: cleanName.slice(0, 120) },
            emailRedirectTo: window.location.origin,
          },
        });
        if (error) {
          setAuthError(translateAuthError(error.message));
          return false;
        }
        if (data.session?.user) {
          await hydrateSessionUser(data.session.user);
          setAuthNotice('Conta criada e autenticada com sucesso!');
        } else {
          setAuthNotice(
            'Conta criada! Enviamos um link de confirmação para o seu e-mail. Confirme para acessar o painel.',
          );
        }
        return true;
      } catch {
        setAuthError('Não foi possível criar sua conta agora.');
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [hydrateSessionUser],
  );

  const sendPasswordReset = useCallback(async (email: string): Promise<boolean> => {
    if (!supabase) {
      setAuthError('Supabase não está configurado neste ambiente. Adicione VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em Settings > Secrets.');
      return false;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setAuthError('Digite seu e-mail antes de solicitar a redefinição de senha.');
      return false;
    }
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });
      if (error) {
        setAuthError(translateAuthError(error.message));
        return false;
      }
      setAuthNotice('Se o e-mail estiver cadastrado, enviamos um link de redefinição de senha.');
      return true;
    } catch {
      setAuthError('Não foi possível enviar o e-mail de redefinição agora.');
      return false;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const resendVerificationEmail = useCallback(async (): Promise<boolean> => {
    if (!supabase || !user?.email) return false;
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: user.email,
      });
      if (error) {
        setAuthError(translateAuthError(error.message));
        return false;
      }
      setAuthNotice('Link de verificação reenviado. Confira sua caixa de entrada e spam.');
      return true;
    } catch {
      setAuthError('Não foi possível reenviar o e-mail de verificação agora.');
      return false;
    } finally {
      setSigningIn(false);
    }
  }, [user]);

  const refreshVerification = useCallback(async (): Promise<boolean> => {
    if (!supabase) return false;
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error) {
        setAuthError('Não foi possível atualizar o status de verificação agora.');
        return false;
      }
      const nextUser = data.session?.user ?? null;
      await hydrateSessionUser(nextUser);
      if (nextUser?.email_confirmed_at) {
        return true;
      }
      setAuthNotice('E-mail ainda não confirmado. Abra o link recebido na sua caixa de entrada.');
      return false;
    } catch {
      setAuthError('Não foi possível atualizar o status de verificação agora.');
      return false;
    } finally {
      setSigningIn(false);
    }
  }, [hydrateSessionUser]);

  const logout = useCallback(async (): Promise<void> => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
      setUser(null);
      setIsAdmin(false);
      setIsPrimaryAdmin(false);
    } catch {
      setAuthError('Não foi possível encerrar a sessão agora.');
    }
  }, []);

  return {
    user,
    authReady,
    isAdmin,
    isPrimaryAdmin,
    googleEnabled,
    authError,
    authNotice,
    signingIn,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshVerification,
    logout,
  };
}
