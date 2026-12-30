import {
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useCallback, useEffect, useState } from 'react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';

const BOOTSTRAPPED_ADMIN_EMAIL = 'ivanildocontratos@gmail.com';

export interface AuthState {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  isPrimaryAdmin: boolean;
  authError: string | null;
  authNotice: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<boolean>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  refreshVerification: () => Promise<boolean>;
  logout: () => Promise<void>;
}

async function syncUserProfile(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    const displayName = (user.displayName || user.email.split('@')[0] || 'Participante').slice(0, 120);
    const photoURL = (user.photoURL || '').slice(0, 500);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        email: user.email.slice(0, 160),
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        userRef,
        {
          displayName,
          email: user.email.slice(0, 160),
          photoURL,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }
  } catch (error) {
    console.error('Erro ao sincronizar perfil:', error);
    // Keep session usable if profile update hits a transient constraint
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
    }
  }
}

async function checkIsAdmin(user: User): Promise<boolean> {
  if (!user.emailVerified) return false;
  if (user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  try {
    const adminDoc = await getDoc(doc(db, 'admins', user.uid));
    return adminDoc.exists();
  } catch {
    return false;
  }
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isPrimaryAdmin, setIsPrimaryAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const hydrateRole = useCallback(async (nextUser: User | null) => {
    setUser(nextUser);
    if (nextUser) {
      const primary = Boolean(nextUser.emailVerified && nextUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL);
      setIsPrimaryAdmin(primary);
      try {
        const [adminFlag] = await Promise.all([
          primary ? Promise.resolve(true) : checkIsAdmin(nextUser),
          syncUserProfile(nextUser).catch(() => undefined),
        ]);
        setIsAdmin(adminFlag);
      } catch {
        setIsAdmin(primary);
      }
    } else {
      setIsAdmin(false);
      setIsPrimaryAdmin(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      await hydrateRole(nextUser);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, [hydrateRole]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Login cancelado antes da confirmação.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('O navegador bloqueou a janela de login. Permita pop-ups para continuar.');
      } else {
        setAuthError('Não foi possível entrar com sua conta Google agora. Tente novamente.');
      }
      return false;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<boolean> => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setAuthError('Informe seu e-mail e sua senha para entrar.');
      return false;
    }
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'O login por e-mail e senha ainda não está ativado no Firebase Console. Use "Continuar com Google" ou ative o provedor E-mail/senha no console.',
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError('E-mail ou senha incorretos, ou usuário ainda não cadastrado no Firebase.');
      } else if (code === 'auth/invalid-email') {
        setAuthError('O formato do e-mail informado não é válido.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Muitas tentativas seguidas. Aguarde alguns minutos ou redefina a senha.');
      } else {
        setAuthError('Não foi possível autenticar com e-mail e senha agora.');
      }
      return false;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<boolean> => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setAuthError('Digite seu e-mail antes de solicitar a redefinição de senha.');
      return false;
    }
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setAuthNotice('Se o e-mail estiver cadastrado, enviamos um link de redefinição de senha.');
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError('Ative o provedor E-mail/senha no Firebase Console para usar redefinição de senha.');
      } else if (code === 'auth/invalid-email') {
        setAuthError('Informe um e-mail válido.');
      } else {
        setAuthError('Não foi possível enviar o e-mail de redefinição agora.');
      }
      return false;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const resendVerificationEmail = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice('Link de verificação enviado. Confira sua caixa de entrada e spam.');
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/too-many-requests') {
        setAuthError('Um link foi enviado recentemente. Aguarde alguns minutos antes de reenviar.');
      } else {
        setAuthError('Não foi possível reenviar o e-mail de verificação agora.');
      }
      return false;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const refreshVerification = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setAuthError(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      await hydrateRole(auth.currentUser);
      if (auth.currentUser.emailVerified) {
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
  }, [hydrateRole]);

  const logout = useCallback(async (): Promise<void> => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signOut(auth);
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
    authError,
    authNotice,
    signingIn,
    signInWithGoogle,
    signInWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshVerification,
    logout,
  };
}
