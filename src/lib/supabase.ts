import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import publicSupabaseConfig from '../../supabase-applet-config.json';

export function normalizeSupabaseUrl(rawUrl?: string | null): string {
  const cleaned = (rawUrl ?? '').trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

function isSecretSupabaseKey(key: string): boolean {
  if (/^sb_secret_/i.test(key)) return true;
  if (key.split('.').length === 3) {
    try {
      const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
        role?: string;
      };
      return payload.role === 'service_role';
    } catch {
      return false;
    }
  }
  return false;
}

function buildClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

const envSupabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);
const envSupabaseKey = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim();
const envKeyIsSecret = Boolean(envSupabaseKey && isSecretSupabaseKey(envSupabaseKey));

const bundledUrl = normalizeSupabaseUrl(publicSupabaseConfig.url);
const bundledKey = (publicSupabaseConfig.publishableKey ?? '').trim();
const hasSafeBundledConfig = Boolean(bundledUrl && bundledKey && !isSecretSupabaseKey(bundledKey));

export let supabaseConfigError: string | null = envKeyIsSecret
  ? 'Chave secreta detectada em VITE_SUPABASE_ANON_KEY. Substitua pela chave pública (sb_publishable_... ou anon) em Settings > Secrets.'
  : null;

const initialUrl = !envKeyIsSecret && envSupabaseUrl && envSupabaseKey ? envSupabaseUrl : hasSafeBundledConfig ? bundledUrl : '';
const initialKey = !envKeyIsSecret && envSupabaseUrl && envSupabaseKey ? envSupabaseKey : hasSafeBundledConfig ? bundledKey : '';

export let supabaseUrl = initialUrl;
export let isSupabaseConfigured = Boolean(initialUrl && initialKey);
export let supabase: SupabaseClient | null = isSupabaseConfigured
  ? buildClient(initialUrl, initialKey)
  : null;

let initPromise: Promise<boolean> | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  return supabase;
}

/**
 * Ensures the browser Supabase client is initialized and checks if runtime
 * Secrets override or flag a misconfigured secret key via /api/supabase/public-config.
 */
export async function ensureSupabaseInitialized(): Promise<boolean> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const response = await fetch('/api/supabase/public-config', { cache: 'no-store' });
      if (response.ok) {
        const payload = (await response.json()) as {
          configured?: boolean;
          url?: string;
          anonKey?: string;
          reason?: 'ok' | 'secret_key_detected' | 'missing_env';
        };
        if (payload.reason === 'secret_key_detected') {
          supabaseConfigError =
            'Chave secreta detectada em VITE_SUPABASE_ANON_KEY. Substitua pela chave pública (sb_publishable_... ou anon) em Settings > Secrets.';
          supabaseUrl = '';
          isSupabaseConfigured = false;
          supabase = null;
          return false;
        }
        const cleanUrl = normalizeSupabaseUrl(payload.url);
        const cleanKey = (payload.anonKey ?? '').trim();
        if (payload.configured && cleanUrl && cleanKey && !isSecretSupabaseKey(cleanKey)) {
          supabaseConfigError = null;
          if (cleanUrl !== supabaseUrl || !supabase) {
            supabaseUrl = cleanUrl;
            isSupabaseConfigured = true;
            supabase = buildClient(cleanUrl, cleanKey);
          }
          return true;
        }
      }
      return Boolean(supabase && isSupabaseConfigured);
    } catch {
      initPromise = null;
      return Boolean(supabase && isSupabaseConfigured);
    }
  })();

  return initPromise;
}

export interface SupabaseHealthStatus {
  configured: boolean;
  reachable: boolean;
  schemaReady: boolean;
  state: 'not_configured' | 'connected' | 'schema_missing' | 'error';
  message: string;
}

export async function checkSupabaseConnection(): Promise<SupabaseHealthStatus> {
  await ensureSupabaseInitialized();
  if (!supabase || !isSupabaseConfigured) {
    return {
      configured: false,
      reachable: false,
      schemaReady: false,
      state: 'not_configured',
      message: 'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em Settings > Secrets.',
    };
  }

  try {
    const { error } = await supabase.from('pools').select('id').limit(1);
    if (!error) {
      return {
        configured: true,
        reachable: true,
        schemaReady: true,
        state: 'connected',
        message: 'Supabase conectado e schema public.pools disponível.',
      };
    }

    if (error.code === 'PGRST205' || error.code === '42P01') {
      return {
        configured: true,
        reachable: true,
        schemaReady: false,
        state: 'schema_missing',
        message: 'Projeto Supabase acessível, mas as tabelas SQL ainda não foram criadas no schema public.',
      };
    }

    return {
      configured: true,
      reachable: true,
      schemaReady: false,
      state: 'error',
      message: error.message,
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      schemaReady: false,
      state: 'error',
      message: err instanceof Error ? err.message : 'Falha de conexão com o Supabase.',
    };
  }
}
