import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function normalizeSupabaseUrl(rawUrl?: string | null): string {
  const cleaned = (rawUrl ?? '').trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawSupabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseUrl = normalizeSupabaseUrl(rawSupabaseUrl);
const supabaseAnonKey = (rawSupabaseKey ?? '').trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface SupabaseHealthStatus {
  configured: boolean;
  reachable: boolean;
  schemaReady: boolean;
  state: 'not_configured' | 'connected' | 'schema_missing' | 'error';
  message: string;
}

export async function checkSupabaseConnection(): Promise<SupabaseHealthStatus> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      configured: false,
      reachable: false,
      schemaReady: false,
      state: 'not_configured',
      message: 'Variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não configuradas.',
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
