import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function normalizeSupabaseUrl(rawUrl?: string | null): string {
  const cleaned = (rawUrl ?? '').trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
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

export let supabaseUrl = envSupabaseUrl;
export let isSupabaseConfigured = Boolean(envSupabaseUrl && envSupabaseKey);
export let supabase: SupabaseClient | null = isSupabaseConfigured
  ? buildClient(envSupabaseUrl, envSupabaseKey)
  : null;

let initPromise: Promise<boolean> | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  return supabase;
}

/**
 * Ensures the browser Supabase client is initialized even if Vite built dist/
 * before runtime environment Secrets were injected (fetches public URL/anonKey
 * from /api/supabase/public-config).
 */
export async function ensureSupabaseInitialized(): Promise<boolean> {
  if (supabase && isSupabaseConfigured) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const response = await fetch('/api/supabase/public-config', { cache: 'no-store' });
      if (!response.ok) return false;
      const payload = (await response.json()) as {
        configured?: boolean;
        url?: string;
        anonKey?: string;
      };
      const cleanUrl = normalizeSupabaseUrl(payload.url);
      const cleanKey = (payload.anonKey ?? '').trim();
      if (payload.configured && cleanUrl && cleanKey) {
        supabaseUrl = cleanUrl;
        isSupabaseConfigured = true;
        supabase = buildClient(cleanUrl, cleanKey);
        return true;
      }
      return false;
    } catch {
      return false;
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
