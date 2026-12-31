-- =============================================================================
-- BOLÃO INTELIGENTE — MIGRATION 0001: MÓDULOS A, B e C
-- Versão: 202612300001
-- Objetivo: Estruturar (sem apagar ou recriar tabelas existentes) os módulos:
--   Módulo A — Usuários e permissões (profiles, user_roles, user_addresses)
--   Módulo B — Gestão de bolões (pools, pool_participants, pool_shares, pool_invitations)
--   Módulo C — Financeiro e pagamentos (payments, payment_receipts, financial_transactions)
--
-- Regras financeiras obrigatórias:
--   - Valores monetários em NUMERIC(12,2) (nunca FLOAT / DOUBLE PRECISION)
--   - Valor padrão da cota: R$ 50,00
--   - Taxa única de organização: R$ 5,00 por participante POR BOLÃO (nunca por cota)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Tipos enumerados (criados de forma idempotente)
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('superadmin', 'admin', 'organizer', 'participant');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.pool_status AS ENUM (
    'draft', 'open', 'closed', 'in_progress', 'drawn', 'finished', 'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.participant_status AS ENUM (
    'pending', 'active', 'confirmed', 'blocked', 'removed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM (
    'awaiting_payment',
    'proof_submitted',
    'under_review',
    'confirmed',
    'rejected',
    'refunded'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.transaction_type AS ENUM (
    'quota_payment',
    'organization_fee',
    'refund',
    'adjustment',
    'bet_purchase',
    'prize_payout'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- MÓDULO A — Usuários e permissões
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email text NOT NULL,
  phone text,
  document_last4 text CHECK (document_last4 IS NULL OR document_last4 ~ '^[0-9]{4}$'),
  avatar_path text,
  is_blocked boolean NOT NULL DEFAULT false,
  blocked_reason text,
  lgpd_accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_lower
  ON public.profiles (lower(email));

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'participant',
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles (user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON public.user_roles (role);

CREATE TABLE IF NOT EXISTS public.user_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Principal',
  zip_code text NOT NULL CHECK (zip_code ~ '^[0-9]{5}-?[0-9]{3}$'),
  street text NOT NULL,
  number text NOT NULL,
  complement text,
  neighborhood text NOT NULL,
  city text NOT NULL,
  state char(2) NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_addresses_user_id ON public.user_addresses (user_id);

-- -----------------------------------------------------------------------------
-- MÓDULO B — Gestão dos bolões
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE,
  name text NOT NULL CHECK (char_length(trim(name)) >= 4),
  modality text NOT NULL CHECK (modality IN ('Mega da Virada', 'Mega-Sena', 'Quina')),
  contest_number text NOT NULL,
  description text NOT NULL DEFAULT '',
  quota_price NUMERIC(12,2) NOT NULL DEFAULT 50.00 CHECK (quota_price > 0),
  organization_fee NUMERIC(12,2) NOT NULL DEFAULT 5.00 CHECK (organization_fee >= 0),
  total_quotas integer NOT NULL CHECK (total_quotas >= 2 AND total_quotas <= 10000),
  confirmed_quotas integer NOT NULL DEFAULT 0 CHECK (confirmed_quotas >= 0),
  pending_quotas integer NOT NULL DEFAULT 0 CHECK (pending_quotas >= 0),
  estimated_prize NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (estimated_prize >= 0),
  pix_key text NOT NULL,
  pix_holder text NOT NULL,
  open_at timestamptz,
  close_at timestamptz,
  draw_date date NOT NULL,
  status public.pool_status NOT NULL DEFAULT 'draft',
  rules_text text,
  is_public boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  organizer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_pools_quotas_capacity CHECK (confirmed_quotas + pending_quotas <= total_quotas),
  CONSTRAINT chk_pools_window CHECK (close_at IS NULL OR open_at IS NULL OR close_at > open_at)
);

CREATE INDEX IF NOT EXISTS idx_pools_status ON public.pools (status);
CREATE INDEX IF NOT EXISTS idx_pools_modality_contest ON public.pools (modality, contest_number);
CREATE INDEX IF NOT EXISTS idx_pools_organizer_id ON public.pools (organizer_id);
CREATE INDEX IF NOT EXISTS idx_pools_draw_date ON public.pools (draw_date);

CREATE TABLE IF NOT EXISTS public.pool_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status public.participant_status NOT NULL DEFAULT 'pending',
  total_quotas integer NOT NULL DEFAULT 0 CHECK (total_quotas >= 0),
  organization_fee_charged boolean NOT NULL DEFAULT false,
  blocked_reason text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pool_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_pool_participants_pool_id ON public.pool_participants (pool_id);
CREATE INDEX IF NOT EXISTS idx_pool_participants_user_id ON public.pool_participants (user_id);
CREATE INDEX IF NOT EXISTS idx_pool_participants_status ON public.pool_participants (status);

CREATE TABLE IF NOT EXISTS public.pool_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  participant_id uuid NOT NULL REFERENCES public.pool_participants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  payment_id uuid, -- FK adicionada após criação de public.payments
  share_count integer NOT NULL CHECK (share_count > 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price > 0),
  subtotal_amount NUMERIC(12,2) NOT NULL CHECK (subtotal_amount = ROUND(share_count * unit_price, 2)),
  status public.payment_status NOT NULL DEFAULT 'awaiting_payment',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pool_shares_pool_id ON public.pool_shares (pool_id);
CREATE INDEX IF NOT EXISTS idx_pool_shares_participant_id ON public.pool_shares (participant_id);
CREATE INDEX IF NOT EXISTS idx_pool_shares_user_id ON public.pool_shares (user_id);

CREATE TABLE IF NOT EXISTS public.pool_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE CASCADE,
  invite_code text NOT NULL UNIQUE DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  invited_email text,
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pool_invitations_pool_id ON public.pool_invitations (pool_id);
CREATE INDEX IF NOT EXISTS idx_pool_invitations_code ON public.pool_invitations (invite_code);

-- -----------------------------------------------------------------------------
-- MÓDULO C — Financeiro e pagamentos
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_code text NOT NULL UNIQUE,
  validation_hash text NOT NULL,
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  participant_id uuid NOT NULL REFERENCES public.pool_participants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  quotas integer NOT NULL CHECK (quotas > 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price > 0),
  quotas_amount NUMERIC(12,2) NOT NULL CHECK (quotas_amount = ROUND(quotas * unit_price, 2)),
  organization_fee NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (organization_fee >= 0),
  total_amount NUMERIC(12,2) NOT NULL CHECK (total_amount = ROUND(quotas_amount + organization_fee, 2)),
  status public.payment_status NOT NULL DEFAULT 'awaiting_payment',
  pix_reference text,
  pix_payload text,
  rejection_reason text,
  refund_reason text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  refunded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  refunded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Evita pagamentos duplicados pela mesma referência PIX (ignorando NULL/vazio)
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique_pix_ref
  ON public.payments (upper(trim(pix_reference)))
  WHERE pix_reference IS NOT NULL AND trim(pix_reference) <> '';

-- Garante no banco que a taxa de organização (> 0) seja cobrada no máximo 1 vez
-- por participante em cada bolão entre pagamentos ativos (não rejeitados/estornados)
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_org_fee_per_pool_user
  ON public.payments (pool_id, user_id)
  WHERE organization_fee > 0 AND status NOT IN ('rejected', 'refunded');

CREATE INDEX IF NOT EXISTS idx_payments_pool_id ON public.payments (pool_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_id ON public.payments (user_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status);
CREATE INDEX IF NOT EXISTS idx_payments_created_at ON public.payments (created_at DESC);

-- FK atrasada pool_shares.payment_id -> payments.id (idempotente)
DO $$ BEGIN
  ALTER TABLE public.pool_shares
    ADD CONSTRAINT fk_pool_shares_payment
    FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  bucket_id text NOT NULL DEFAULT 'payment-receipts',
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sha256_hash text NOT NULL CHECK (sha256_hash ~ '^[a-fA-F0-9]{64}$'),
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_payment_id ON public.payment_receipts (payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_user_id ON public.payment_receipts (user_id);

CREATE TABLE IF NOT EXISTS public.financial_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid REFERENCES public.pools(id) ON DELETE RESTRICT,
  payment_id uuid REFERENCES public.payments(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  tx_type public.transaction_type NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
  description text NOT NULL,
  idempotency_key text UNIQUE,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_financial_transactions_pool_id ON public.financial_transactions (pool_id);
CREATE INDEX IF NOT EXISTS idx_financial_transactions_payment_id ON public.financial_transactions (payment_id);
CREATE INDEX IF NOT EXISTS idx_financial_transactions_type ON public.financial_transactions (tx_type);
CREATE INDEX IF NOT EXISTS idx_financial_transactions_created_at ON public.financial_transactions (created_at DESC);

-- =============================================================================
-- BOLÃO INTELIGENTE — MIGRATION 0002: MÓDULOS D, E, F e G
-- Versão: 202612300002
-- Objetivo: Estruturar (sem apagar ou recriar tabelas existentes) os módulos:
--   Módulo D — Concursos e apostas (lottery_contests, pool_bets, pool_bet_numbers, contest_results)
--   Módulo E — Premiação e rateio (prize_distributions, participant_prizes)
--   Módulo F — Documentos e auditoria (pool_documents, audit_logs)
--   Módulo G — Complementares (notifications, notification_preferences, app_settings,
--              support_conversations, support_messages, ai_interactions)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- MÓDULO D — Concursos e apostas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lottery_contests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modality text NOT NULL CHECK (modality IN ('Mega da Virada', 'Mega-Sena', 'Quina')),
  contest_number text NOT NULL,
  draw_date date NOT NULL,
  max_number integer NOT NULL CHECK (max_number > 0),
  min_dezenas integer NOT NULL CHECK (min_dezenas >= 5),
  max_dezenas integer NOT NULL CHECK (max_dezenas >= min_dezenas),
  estimated_prize NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (estimated_prize >= 0),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'open', 'closed', 'drawn', 'cancelled')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (modality, contest_number)
);

CREATE INDEX IF NOT EXISTS idx_lottery_contests_modality_date
  ON public.lottery_contests (modality, draw_date DESC);

CREATE TABLE IF NOT EXISTS public.pool_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  contest_id uuid NOT NULL REFERENCES public.lottery_contests(id) ON DELETE RESTRICT,
  label text NOT NULL,
  bet_cost NUMERIC(12,2) NOT NULL CHECK (bet_cost > 0),
  numbers_count integer NOT NULL CHECK (numbers_count >= 5),
  loterica_code text UNIQUE,
  ticket_document_path text,
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('draft', 'registered', 'documented', 'cancelled')),
  is_official boolean NOT NULL DEFAULT false,
  registered_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Uma aposta só pode ser marcada como oficial se tiver código da lotérica ou comprovante
  CONSTRAINT chk_pool_bets_official_requires_proof CHECK (
    NOT is_official OR (
      (loterica_code IS NOT NULL AND trim(loterica_code) <> '')
      OR (ticket_document_path IS NOT NULL AND trim(ticket_document_path) <> '')
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_pool_bets_pool_id ON public.pool_bets (pool_id);
CREATE INDEX IF NOT EXISTS idx_pool_bets_contest_id ON public.pool_bets (contest_id);

CREATE TABLE IF NOT EXISTS public.pool_bet_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bet_id uuid NOT NULL REFERENCES public.pool_bets(id) ON DELETE CASCADE,
  number smallint NOT NULL CHECK (number >= 1 AND number <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Impede dezenas repetidas na mesma aposta
  UNIQUE (bet_id, number)
);

CREATE INDEX IF NOT EXISTS idx_pool_bet_numbers_bet_id ON public.pool_bet_numbers (bet_id);

CREATE TABLE IF NOT EXISTS public.contest_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL UNIQUE REFERENCES public.lottery_contests(id) ON DELETE RESTRICT,
  drawn_numbers smallint[] NOT NULL CHECK (array_length(drawn_numbers, 1) >= 5),
  source_name text NOT NULL,
  source_url text,
  is_official boolean NOT NULL DEFAULT true,
  total_prize_pool NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (total_prize_pool >= 0),
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- MÓDULO E — Premiação e rateio
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prize_distributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  contest_id uuid NOT NULL REFERENCES public.lottery_contests(id) ON DELETE RESTRICT,
  gross_prize NUMERIC(16,2) NOT NULL CHECK (gross_prize >= 0),
  net_prize NUMERIC(16,2) NOT NULL CHECK (net_prize >= 0),
  eligible_quotas integer NOT NULL CHECK (eligible_quotas > 0),
  prize_per_quota NUMERIC(16,6) NOT NULL CHECK (prize_per_quota >= 0),
  distributed_total NUMERIC(16,2) NOT NULL CHECK (distributed_total >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'under_review', 'confirmed', 'paid', 'cancelled')),
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Impede distribuição duplicada para o mesmo bolão e concurso
  UNIQUE (pool_id, contest_id)
);

CREATE INDEX IF NOT EXISTS idx_prize_distributions_pool_id ON public.prize_distributions (pool_id);

CREATE TABLE IF NOT EXISTS public.participant_prizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  distribution_id uuid NOT NULL REFERENCES public.prize_distributions(id) ON DELETE RESTRICT,
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  participant_id uuid NOT NULL REFERENCES public.pool_participants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  valid_quotas integer NOT NULL CHECK (valid_quotas > 0),
  share_percent NUMERIC(9,4) NOT NULL CHECK (share_percent > 0 AND share_percent <= 100),
  prize_amount NUMERIC(16,2) NOT NULL CHECK (prize_amount >= 0),
  payout_status text NOT NULL DEFAULT 'pending' CHECK (payout_status IN ('pending', 'scheduled', 'paid', 'cancelled')),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (distribution_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_participant_prizes_user_id ON public.participant_prizes (user_id);
CREATE INDEX IF NOT EXISTS idx_participant_prizes_pool_id ON public.participant_prizes (pool_id);

-- -----------------------------------------------------------------------------
-- MÓDULO F — Documentos e auditoria
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pool_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pools(id) ON DELETE RESTRICT,
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  doc_type text NOT NULL CHECK (doc_type IN ('receipt', 'ticket_proof', 'regulation', 'financial_report', 'other')),
  title text NOT NULL,
  bucket_id text NOT NULL DEFAULT 'pool-documents',
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  sha256_hash text CHECK (sha256_hash IS NULL OR sha256_hash ~ '^[a-fA-F0-9]{64}$'),
  visibility text NOT NULL DEFAULT 'participants' CHECK (visibility IN ('admin_only', 'participants', 'public')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pool_documents_pool_id ON public.pool_documents (pool_id);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);

-- -----------------------------------------------------------------------------
-- MÓDULO G — Recursos complementares
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  category text NOT NULL DEFAULT 'system' CHECK (category IN ('system', 'payment', 'pool', 'result', 'prize', 'security')),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  email_enabled boolean NOT NULL DEFAULT true,
  whatsapp_enabled boolean NOT NULL DEFAULT true,
  payment_alerts boolean NOT NULL DEFAULT true,
  result_alerts boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (key, value, description)
VALUES
  ('default_quota_price', '50.00'::jsonb, 'Valor padrão da cota em BRL'),
  ('default_organization_fee', '5.00'::jsonb, 'Taxa única de organização por participante por bolão em BRL'),
  ('official_receipt_disclaimer', '"Este documento comprova a participação no acordo coletivo identificado. Não substitui o comprovante oficial da aposta emitido pela CAIXA."'::jsonb, 'Aviso obrigatório nos recibos')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_conversations_user_id ON public.support_conversations (user_id);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(trim(body)) >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_messages_conv_id ON public.support_messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS public.ai_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  role_scope text NOT NULL CHECK (role_scope IN ('participant', 'admin')),
  prompt_summary text NOT NULL,
  response_summary text,
  status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'error')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_interactions_user_id ON public.ai_interactions (user_id, created_at DESC);

-- =============================================================================
-- BOLÃO INTELIGENTE — MIGRATION 0003: FUNÇÕES ATÔMICAS, TRIGGERS, RLS E STORAGE
-- Versão: 202612300003
-- Atenção: Execute somente após 0001 e 0002. Totalmente idempotente.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Funções auxiliares de segurança (evitam recursão de RLS)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = p_user_id
      AND role = p_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = p_user_id
      AND role IN ('superadmin', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_pool_organizer(p_user_id uuid, p_pool_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.pools
    WHERE id = p_pool_id
      AND organizer_id = p_user_id
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Triggers utilitários (updated_at, imutabilidade de audit_logs e dezenas)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles', 'user_addresses', 'pools', 'pool_participants', 'pool_shares',
    'payments', 'lottery_contests', 'pool_bets', 'contest_results',
    'prize_distributions', 'participant_prizes', 'notification_preferences',
    'app_settings', 'support_conversations'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      t, t
    );
  END LOOP;
END $$;

-- Impede alteração/exclusão de registros em audit_logs
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Registros de audit_logs são imutáveis e não podem ser alterados ou excluídos.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Valida faixa de dezenas conforme modalidade do concurso
CREATE OR REPLACE FUNCTION public.validate_bet_number_range()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_max_number integer;
BEGIN
  SELECT c.max_number
    INTO v_max_number
  FROM public.pool_bets b
  JOIN public.lottery_contests c ON c.id = b.contest_id
  WHERE b.id = NEW.bet_id;

  IF v_max_number IS NULL THEN
    RAISE EXCEPTION 'Aposta ou concurso não encontrado.';
  END IF;

  IF NEW.number < 1 OR NEW.number > v_max_number THEN
    RAISE EXCEPTION 'Dezena % fora do limite oficial (1 a %).', NEW.number, v_max_number;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pool_bet_numbers_range ON public.pool_bet_numbers;
CREATE TRIGGER trg_pool_bet_numbers_range
  BEFORE INSERT OR UPDATE ON public.pool_bet_numbers
  FOR EACH ROW EXECUTE FUNCTION public.validate_bet_number_range();

-- Cria perfil básico ao registrar usuário no Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(NEW.email, '@', 1)),
    NEW.email
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'participant')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.notification_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- -----------------------------------------------------------------------------
-- 3. Função de auditoria e regras financeiras atômicas
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_audit_event(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_role text;
BEGIN
  SELECT string_agg(role::text, ',')
    INTO v_role
  FROM public.user_roles
  WHERE user_id = auth.uid();

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), COALESCE(v_role, 'system'), p_action, p_entity_type, p_entity_id, COALESCE(p_metadata, '{}'::jsonb))
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- Calcula exatamente: (quotas * quota_price) + taxa única (0 se já cobrada no bolão)
CREATE OR REPLACE FUNCTION public.calculate_reservation_totals(
  p_pool_id uuid,
  p_user_id uuid,
  p_quotas integer
)
RETURNS TABLE (
  unit_price NUMERIC(12,2),
  quotas_amount NUMERIC(12,2),
  organization_fee NUMERIC(12,2),
  total_amount NUMERIC(12,2),
  fee_already_charged boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pool public.pools%ROWTYPE;
  v_has_fee boolean;
BEGIN
  IF p_quotas IS NULL OR p_quotas <= 0 THEN
    RAISE EXCEPTION 'Quantidade de cotas deve ser maior que zero.';
  END IF;

  SELECT * INTO v_pool FROM public.pools WHERE id = p_pool_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bolão não encontrado.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.payments pay
    WHERE pay.pool_id = p_pool_id
      AND pay.user_id = p_user_id
      AND pay.organization_fee > 0
      AND pay.status NOT IN ('rejected', 'refunded')
  ) INTO v_has_fee;

  unit_price := v_pool.quota_price;
  quotas_amount := ROUND(p_quotas * v_pool.quota_price, 2);
  organization_fee := CASE WHEN v_has_fee THEN 0.00 ELSE v_pool.organization_fee END;
  total_amount := ROUND(quotas_amount + organization_fee, 2);
  fee_already_charged := v_has_fee;
  RETURN NEXT;
END;
$$;

-- Reserva atômica com lock FOR UPDATE em pools
CREATE OR REPLACE FUNCTION public.create_reservation_atomic(
  p_pool_id uuid,
  p_quotas integer,
  p_pix_reference text DEFAULT NULL
)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pool public.pools%ROWTYPE;
  v_calc record;
  v_part public.pool_participants%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_available integer;
  v_receipt_code text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT * INTO v_pool FROM public.pools WHERE id = p_pool_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bolão não encontrado.';
  END IF;
  IF v_pool.status <> 'open' THEN
    RAISE EXCEPTION 'Este bolão não está aberto para novas participações.';
  END IF;
  IF v_pool.close_at IS NOT NULL AND now() > v_pool.close_at THEN
    RAISE EXCEPTION 'O prazo de participação deste bolão já encerrou.';
  END IF;

  v_available := v_pool.total_quotas - v_pool.confirmed_quotas - v_pool.pending_quotas;
  IF p_quotas > v_available THEN
    RAISE EXCEPTION 'Cotas insuficientes. Disponíveis: %.', GREATEST(v_available, 0);
  END IF;

  SELECT * INTO v_calc FROM public.calculate_reservation_totals(p_pool_id, v_uid, p_quotas);

  INSERT INTO public.pool_participants (pool_id, user_id, status, total_quotas, organization_fee_charged)
  VALUES (p_pool_id, v_uid, 'pending', 0, false)
  ON CONFLICT (pool_id, user_id) DO UPDATE SET updated_at = now()
  RETURNING * INTO v_part;

  v_receipt_code := 'REC-' || to_char(now(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.payments (
    receipt_code, validation_hash, pool_id, participant_id, user_id,
    quotas, unit_price, quotas_amount, organization_fee, total_amount,
    status, pix_reference
  ) VALUES (
    v_receipt_code,
    encode(sha256(convert_to(v_receipt_code || ':' || v_uid::text || ':' || now()::text, 'UTF8')), 'hex'),
    p_pool_id, v_part.id, v_uid,
    p_quotas, v_calc.unit_price, v_calc.quotas_amount, v_calc.organization_fee, v_calc.total_amount,
    CASE WHEN p_pix_reference IS NOT NULL AND trim(p_pix_reference) <> '' THEN 'proof_submitted'::public.payment_status ELSE 'awaiting_payment'::public.payment_status END,
    NULLIF(upper(trim(COALESCE(p_pix_reference, ''))), '')
  ) RETURNING * INTO v_payment;

  INSERT INTO public.pool_shares (
    pool_id, participant_id, user_id, payment_id, share_count, unit_price, subtotal_amount, status
  ) VALUES (
    p_pool_id, v_part.id, v_uid, v_payment.id, p_quotas, v_calc.unit_price, v_calc.quotas_amount, v_payment.status
  );

  UPDATE public.pools
     SET pending_quotas = pending_quotas + p_quotas
   WHERE id = p_pool_id;

  PERFORM public.log_audit_event(
    'reservation_created',
    'payments',
    v_payment.id::text,
    jsonb_build_object('receipt_code', v_receipt_code, 'quotas', p_quotas, 'total_amount', v_calc.total_amount, 'organization_fee', v_calc.organization_fee)
  );

  RETURN v_payment;
END;
$$;

-- Aprovação idempotente exclusiva de admin/superadmin
CREATE OR REPLACE FUNCTION public.approve_payment_atomic(p_payment_id uuid)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_payment public.payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado: somente administradores podem confirmar pagamentos.';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento não encontrado.';
  END IF;

  -- Idempotência
  IF v_payment.status = 'confirmed' THEN
    RETURN v_payment;
  END IF;
  IF v_payment.status IN ('rejected', 'refunded') THEN
    RAISE EXCEPTION 'Não é possível confirmar pagamento com status %.', v_payment.status;
  END IF;

  UPDATE public.payments
     SET status = 'confirmed',
         reviewed_by = v_uid,
         reviewed_at = now()
   WHERE id = p_payment_id
   RETURNING * INTO v_payment;

  UPDATE public.pool_shares SET status = 'confirmed' WHERE payment_id = p_payment_id;

  UPDATE public.pools
     SET pending_quotas = GREATEST(0, pending_quotas - v_payment.quotas),
         confirmed_quotas = confirmed_quotas + v_payment.quotas
   WHERE id = v_payment.pool_id;

  UPDATE public.pool_participants
     SET status = 'confirmed',
         total_quotas = total_quotas + v_payment.quotas,
         organization_fee_charged = organization_fee_charged OR (v_payment.organization_fee > 0)
   WHERE id = v_payment.participant_id;

  INSERT INTO public.financial_transactions (
    pool_id, payment_id, user_id, tx_type, amount, description, idempotency_key, created_by
  ) VALUES (
    v_payment.pool_id, v_payment.id, v_payment.user_id, 'quota_payment',
    v_payment.quotas_amount, 'Cotas confirmadas (' || v_payment.receipt_code || ')',
    'approve-quota-' || v_payment.id::text, v_uid
  ) ON CONFLICT (idempotency_key) DO NOTHING;

  IF v_payment.organization_fee > 0 THEN
    INSERT INTO public.financial_transactions (
      pool_id, payment_id, user_id, tx_type, amount, description, idempotency_key, created_by
    ) VALUES (
      v_payment.pool_id, v_payment.id, v_payment.user_id, 'organization_fee',
      v_payment.organization_fee, 'Taxa única de organização (' || v_payment.receipt_code || ')',
      'approve-fee-' || v_payment.id::text, v_uid
    ) ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  PERFORM public.log_audit_event(
    'payment_confirmed',
    'payments',
    v_payment.id::text,
    jsonb_build_object('receipt_code', v_payment.receipt_code, 'quotas_amount', v_payment.quotas_amount, 'organization_fee', v_payment.organization_fee)
  );

  RETURN v_payment;
END;
$$;

-- Rejeição atômica
CREATE OR REPLACE FUNCTION public.reject_payment_atomic(p_payment_id uuid, p_reason text)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_payment public.payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado: somente administradores podem rejeitar pagamentos.';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento não encontrado.';
  END IF;
  IF v_payment.status = 'rejected' THEN
    RETURN v_payment;
  END IF;
  IF v_payment.status <> 'awaiting_payment' AND v_payment.status <> 'proof_submitted' AND v_payment.status <> 'under_review' THEN
    RAISE EXCEPTION 'Status % não permite rejeição.', v_payment.status;
  END IF;

  UPDATE public.payments
     SET status = 'rejected',
         rejection_reason = NULLIF(trim(COALESCE(p_reason, '')), ''),
         reviewed_by = v_uid,
         reviewed_at = now()
   WHERE id = p_payment_id
   RETURNING * INTO v_payment;

  UPDATE public.pool_shares SET status = 'rejected' WHERE payment_id = p_payment_id;
  UPDATE public.pools
     SET pending_quotas = GREATEST(0, pending_quotas - v_payment.quotas)
   WHERE id = v_payment.pool_id;

  PERFORM public.log_audit_event('payment_rejected', 'payments', v_payment.id::text, jsonb_build_object('reason', p_reason));
  RETURN v_payment;
END;
$$;

-- Estorno atômico após confirmação
CREATE OR REPLACE FUNCTION public.refund_payment_atomic(p_payment_id uuid, p_reason text)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_payment public.payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado: somente administradores podem estornar pagamentos.';
  END IF;
  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'Informe a justificativa do estorno (mínimo 5 caracteres).';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento não encontrado.';
  END IF;
  IF v_payment.status = 'refunded' THEN
    RETURN v_payment;
  END IF;
  IF v_payment.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Apenas pagamentos confirmados podem ser estornados.';
  END IF;

  UPDATE public.payments
     SET status = 'refunded',
         refund_reason = trim(p_reason),
         refunded_by = v_uid,
         refunded_at = now()
   WHERE id = p_payment_id
   RETURNING * INTO v_payment;

  UPDATE public.pool_shares SET status = 'refunded' WHERE payment_id = p_payment_id;
  UPDATE public.pools
     SET confirmed_quotas = GREATEST(0, confirmed_quotas - v_payment.quotas)
   WHERE id = v_payment.pool_id;
  UPDATE public.pool_participants
     SET total_quotas = GREATEST(0, total_quotas - v_payment.quotas)
   WHERE id = v_payment.participant_id;

  INSERT INTO public.financial_transactions (
    pool_id, payment_id, user_id, tx_type, amount, description, idempotency_key, created_by
  ) VALUES (
    v_payment.pool_id, v_payment.id, v_payment.user_id, 'refund',
    -v_payment.total_amount, 'Estorno (' || v_payment.receipt_code || '): ' || trim(p_reason),
    'refund-' || v_payment.id::text, v_uid
  ) ON CONFLICT (idempotency_key) DO NOTHING;

  PERFORM public.log_audit_event('payment_refunded', 'payments', v_payment.id::text, jsonb_build_object('reason', trim(p_reason), 'amount', v_payment.total_amount));
  RETURN v_payment;
END;
$$;

-- Conferência de acertos de uma aposta frente ao resultado oficial
CREATE OR REPLACE FUNCTION public.check_bet_matches(p_bet_id uuid)
RETURNS TABLE (matched_numbers smallint[], match_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    COALESCE(array_agg(bn.number ORDER BY bn.number), ARRAY[]::smallint[]) AS matched_numbers,
    COUNT(*)::integer AS match_count
  FROM public.pool_bets b
  JOIN public.pool_bet_numbers bn ON bn.bet_id = b.id
  JOIN public.contest_results r ON r.contest_id = b.contest_id
  WHERE b.id = p_bet_id
    AND bn.number = ANY(r.drawn_numbers);
$$;

-- Rateio proporcional em centavos exatos (método do maior resto)
CREATE OR REPLACE FUNCTION public.distribute_prize_atomic(
  p_pool_id uuid,
  p_contest_id uuid,
  p_gross_prize NUMERIC(16,2),
  p_net_prize NUMERIC(16,2),
  p_notes text DEFAULT NULL
)
RETURNS public.prize_distributions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_eligible_quotas integer;
  v_net_cents bigint;
  v_dist public.prize_distributions%ROWTYPE;
  v_allocated bigint;
  v_remaining bigint;
  v_rec record;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
    RAISE EXCEPTION 'Acesso negado: somente administradores podem distribuir prêmios.';
  END IF;
  IF p_net_prize <= 0 THEN
    RAISE EXCEPTION 'O prêmio líquido deve ser maior que zero.';
  END IF;

  SELECT COALESCE(SUM(total_quotas), 0)::integer
    INTO v_eligible_quotas
  FROM public.pool_participants
  WHERE pool_id = p_pool_id
    AND status = 'confirmed'
    AND total_quotas > 0;

  IF v_eligible_quotas = 0 THEN
    RAISE EXCEPTION 'Não há cotas confirmadas neste bolão para rateio.';
  END IF;

  v_net_cents := ROUND(p_net_prize * 100)::bigint;

  INSERT INTO public.prize_distributions (
    pool_id, contest_id, gross_prize, net_prize, eligible_quotas,
    prize_per_quota, distributed_total, status, notes, created_by
  ) VALUES (
    p_pool_id, p_contest_id, p_gross_prize, p_net_prize, v_eligible_quotas,
    ROUND(p_net_prize / v_eligible_quotas, 6), 0, 'under_review', p_notes, v_uid
  ) RETURNING * INTO v_dist;

  INSERT INTO public.participant_prizes (
    distribution_id, pool_id, participant_id, user_id, valid_quotas, share_percent, prize_amount
  )
  SELECT
    v_dist.id,
    p_pool_id,
    pp.id,
    pp.user_id,
    pp.total_quotas,
    ROUND((pp.total_quotas::numeric / v_eligible_quotas::numeric) * 100, 4),
    (FLOOR((v_net_cents::numeric * pp.total_quotas) / v_eligible_quotas) / 100.0)::NUMERIC(16,2)
  FROM public.pool_participants pp
  WHERE pp.pool_id = p_pool_id
    AND pp.status = 'confirmed'
    AND pp.total_quotas > 0;

  -- Distribui centavos remanescentes pelo maior resto
  SELECT COALESCE(SUM(ROUND(prize_amount * 100)::bigint), 0)
    INTO v_allocated
  FROM public.participant_prizes
  WHERE distribution_id = v_dist.id;

  v_remaining := v_net_cents - v_allocated;
  IF v_remaining > 0 THEN
    FOR v_rec IN
      SELECT pp_prize.id
      FROM public.participant_prizes pp_prize
      WHERE pp_prize.distribution_id = v_dist.id
      ORDER BY (((v_net_cents::numeric * pp_prize.valid_quotas) / v_eligible_quotas)
               - FLOOR((v_net_cents::numeric * pp_prize.valid_quotas) / v_eligible_quotas)) DESC,
               pp_prize.id ASC
      LIMIT v_remaining
    LOOP
      UPDATE public.participant_prizes
         SET prize_amount = prize_amount + 0.01
       WHERE id = v_rec.id;
    END LOOP;
  END IF;

  UPDATE public.prize_distributions
     SET distributed_total = (
       SELECT COALESCE(SUM(prize_amount), 0)
       FROM public.participant_prizes
       WHERE distribution_id = v_dist.id
     )
   WHERE id = v_dist.id
   RETURNING * INTO v_dist;

  PERFORM public.log_audit_event(
    'prize_distribution_created',
    'prize_distributions',
    v_dist.id::text,
    jsonb_build_object('pool_id', p_pool_id, 'contest_id', p_contest_id, 'net_prize', p_net_prize)
  );

  RETURN v_dist;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Row Level Security (RLS) em todas as tabelas protegidas
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles', 'user_roles', 'user_addresses', 'pools', 'pool_participants',
    'pool_shares', 'pool_invitations', 'payments', 'payment_receipts',
    'financial_transactions', 'lottery_contests', 'pool_bets', 'pool_bet_numbers',
    'contest_results', 'prize_distributions', 'participant_prizes',
    'pool_documents', 'audit_logs', 'notifications', 'notification_preferences',
    'app_settings', 'support_conversations', 'support_messages', 'ai_interactions'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
  END LOOP;
END $$;

-- profiles
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS profiles_update_own_safe ON public.profiles;
CREATE POLICY profiles_update_own_safe ON public.profiles
  FOR UPDATE USING (id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (id = auth.uid() OR public.is_admin(auth.uid()));

-- user_roles (somente superadmin gerencia; usuário vê o próprio papel)
DROP POLICY IF EXISTS user_roles_select ON public.user_roles;
CREATE POLICY user_roles_select ON public.user_roles
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS user_roles_manage_superadmin ON public.user_roles;
CREATE POLICY user_roles_manage_superadmin ON public.user_roles
  FOR ALL USING (public.has_role(auth.uid(), 'superadmin'))
  WITH CHECK (public.has_role(auth.uid(), 'superadmin'));

-- user_addresses
DROP POLICY IF EXISTS user_addresses_own_or_admin ON public.user_addresses;
CREATE POLICY user_addresses_own_or_admin ON public.user_addresses
  FOR ALL USING (user_id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- pools
DROP POLICY IF EXISTS pools_select_public_or_admin ON public.pools;
CREATE POLICY pools_select_public_or_admin ON public.pools
  FOR SELECT USING (is_public = true OR public.is_admin(auth.uid()) OR organizer_id = auth.uid());

DROP POLICY IF EXISTS pools_manage_admin_or_org ON public.pools;
CREATE POLICY pools_manage_admin_or_org ON public.pools
  FOR ALL USING (public.is_admin(auth.uid()) OR organizer_id = auth.uid())
  WITH CHECK (public.is_admin(auth.uid()) OR organizer_id = auth.uid());

-- pool_participants
DROP POLICY IF EXISTS pool_participants_select ON public.pool_participants;
CREATE POLICY pool_participants_select ON public.pool_participants
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_admin(auth.uid())
    OR public.is_pool_organizer(auth.uid(), pool_id)
  );

DROP POLICY IF EXISTS pool_participants_manage_admin ON public.pool_participants;
CREATE POLICY pool_participants_manage_admin ON public.pool_participants
  FOR ALL USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- pool_shares
DROP POLICY IF EXISTS pool_shares_select ON public.pool_shares;
CREATE POLICY pool_shares_select ON public.pool_shares
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_admin(auth.uid())
    OR public.is_pool_organizer(auth.uid(), pool_id)
  );

-- pool_invitations
DROP POLICY IF EXISTS pool_invitations_select ON public.pool_invitations;
CREATE POLICY pool_invitations_select ON public.pool_invitations
  FOR SELECT USING (
    (is_active = true AND (expires_at IS NULL OR expires_at > now()))
    OR public.is_admin(auth.uid())
    OR public.is_pool_organizer(auth.uid(), pool_id)
  );

DROP POLICY IF EXISTS pool_invitations_manage ON public.pool_invitations;
CREATE POLICY pool_invitations_manage ON public.pool_invitations
  FOR ALL USING (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), pool_id))
  WITH CHECK (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), pool_id));

-- payments (participante NUNCA pode aprovar/alterar pagamento)
DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS payments_manage_admin ON public.payments;
CREATE POLICY payments_manage_admin ON public.payments
  FOR UPDATE USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- payment_receipts
DROP POLICY IF EXISTS payment_receipts_select ON public.payment_receipts;
CREATE POLICY payment_receipts_select ON public.payment_receipts
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS payment_receipts_insert_own ON public.payment_receipts;
CREATE POLICY payment_receipts_insert_own ON public.payment_receipts
  FOR INSERT WITH CHECK (user_id = auth.uid());

-- financial_transactions (somente admin lê; inserção via funções atômicas)
DROP POLICY IF EXISTS financial_transactions_select_admin ON public.financial_transactions;
CREATE POLICY financial_transactions_select_admin ON public.financial_transactions
  FOR SELECT USING (public.is_admin(auth.uid()));

-- lottery_contests & contest_results (leitura pública; escrita somente admin)
DROP POLICY IF EXISTS lottery_contests_select ON public.lottery_contests;
CREATE POLICY lottery_contests_select ON public.lottery_contests FOR SELECT USING (true);

DROP POLICY IF EXISTS lottery_contests_manage ON public.lottery_contests;
CREATE POLICY lottery_contests_manage ON public.lottery_contests
  FOR ALL USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS contest_results_select ON public.contest_results;
CREATE POLICY contest_results_select ON public.contest_results FOR SELECT USING (true);

DROP POLICY IF EXISTS contest_results_manage ON public.contest_results;
CREATE POLICY contest_results_manage ON public.contest_results
  FOR ALL USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- pool_bets & pool_bet_numbers
DROP POLICY IF EXISTS pool_bets_select ON public.pool_bets;
CREATE POLICY pool_bets_select ON public.pool_bets
  FOR SELECT USING (
    public.is_admin(auth.uid())
    OR public.is_pool_organizer(auth.uid(), pool_id)
    OR EXISTS (SELECT 1 FROM public.pools p WHERE p.id = pool_id AND p.is_public = true)
  );

DROP POLICY IF EXISTS pool_bets_manage ON public.pool_bets;
CREATE POLICY pool_bets_manage ON public.pool_bets
  FOR ALL USING (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), pool_id))
  WITH CHECK (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), pool_id));

DROP POLICY IF EXISTS pool_bet_numbers_select ON public.pool_bet_numbers;
CREATE POLICY pool_bet_numbers_select ON public.pool_bet_numbers
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.pool_bets b
      LEFT JOIN public.pools p ON p.id = b.pool_id
      WHERE b.id = bet_id
        AND (p.is_public = true OR public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), b.pool_id))
    )
  );

DROP POLICY IF EXISTS pool_bet_numbers_manage ON public.pool_bet_numbers;
CREATE POLICY pool_bet_numbers_manage ON public.pool_bet_numbers
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.pool_bets b
      WHERE b.id = bet_id
        AND (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), b.pool_id))
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.pool_bets b
      WHERE b.id = bet_id
        AND (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), b.pool_id))
    )
  );

-- prize_distributions & participant_prizes
DROP POLICY IF EXISTS prize_distributions_select ON public.prize_distributions;
CREATE POLICY prize_distributions_select ON public.prize_distributions
  FOR SELECT USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.pool_participants pp
      WHERE pp.pool_id = prize_distributions.pool_id AND pp.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS prize_distributions_manage ON public.prize_distributions;
CREATE POLICY prize_distributions_manage ON public.prize_distributions
  FOR ALL USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS participant_prizes_select ON public.participant_prizes;
CREATE POLICY participant_prizes_select ON public.participant_prizes
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- pool_documents
DROP POLICY IF EXISTS pool_documents_select ON public.pool_documents;
CREATE POLICY pool_documents_select ON public.pool_documents
  FOR SELECT USING (
    visibility = 'public'
    OR public.is_admin(auth.uid())
    OR (
      visibility = 'participants'
      AND EXISTS (
        SELECT 1 FROM public.pool_participants pp
        WHERE pp.pool_id = pool_documents.pool_id AND pp.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS pool_documents_manage ON public.pool_documents;
CREATE POLICY pool_documents_manage ON public.pool_documents
  FOR ALL USING (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), pool_id))
  WITH CHECK (public.is_admin(auth.uid()) OR public.is_pool_organizer(auth.uid(), pool_id));

-- audit_logs (somente admin lê; sem policy de UPDATE/DELETE)
DROP POLICY IF EXISTS audit_logs_select_admin ON public.audit_logs;
CREATE POLICY audit_logs_select_admin ON public.audit_logs
  FOR SELECT USING (public.is_admin(auth.uid()));

-- notifications & preferences
DROP POLICY IF EXISTS notifications_own ON public.notifications;
CREATE POLICY notifications_own ON public.notifications
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_mark_read ON public.notifications;
CREATE POLICY notifications_mark_read ON public.notifications
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS notification_prefs_own ON public.notification_preferences;
CREATE POLICY notification_prefs_own ON public.notification_preferences
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- app_settings
DROP POLICY IF EXISTS app_settings_select ON public.app_settings;
CREATE POLICY app_settings_select ON public.app_settings FOR SELECT USING (true);

DROP POLICY IF EXISTS app_settings_manage ON public.app_settings;
CREATE POLICY app_settings_manage ON public.app_settings
  FOR ALL USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- support_conversations & support_messages
DROP POLICY IF EXISTS support_conversations_select ON public.support_conversations;
CREATE POLICY support_conversations_select ON public.support_conversations
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS support_conversations_insert ON public.support_conversations;
CREATE POLICY support_conversations_insert ON public.support_conversations
  FOR INSERT WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS support_messages_select ON public.support_messages;
CREATE POLICY support_messages_select ON public.support_messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.support_conversations c
      WHERE c.id = conversation_id AND (c.user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS support_messages_insert ON public.support_messages;
CREATE POLICY support_messages_insert ON public.support_messages
  FOR INSERT WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.support_conversations c
      WHERE c.id = conversation_id AND (c.user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

-- ai_interactions
DROP POLICY IF EXISTS ai_interactions_select ON public.ai_interactions;
CREATE POLICY ai_interactions_select ON public.ai_interactions
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- -----------------------------------------------------------------------------
-- 5. Buckets privados do Supabase Storage e políticas de acesso
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('payment-receipts', 'payment-receipts', false, 5242880, ARRAY['application/pdf', 'image/png', 'image/jpeg']),
  ('pool-documents', 'pool-documents', false, 10485760, ARRAY['application/pdf', 'image/png', 'image/jpeg']),
  ('user-avatars', 'user-avatars', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- payment-receipts: caminho esperado -> {user_id}/{pool_id}/{filename}
DROP POLICY IF EXISTS storage_receipts_read ON storage.objects;
CREATE POLICY storage_receipts_read ON storage.objects
  FOR SELECT USING (
    bucket_id = 'payment-receipts'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS storage_receipts_upload ON storage.objects;
CREATE POLICY storage_receipts_upload ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'payment-receipts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- pool-documents: caminho esperado -> {pool_id}/{filename}
DROP POLICY IF EXISTS storage_pool_docs_manage ON storage.objects;
CREATE POLICY storage_pool_docs_manage ON storage.objects
  FOR ALL USING (
    bucket_id = 'pool-documents'
    AND public.is_admin(auth.uid())
  ) WITH CHECK (
    bucket_id = 'pool-documents'
    AND public.is_admin(auth.uid())
  );

-- user-avatars: caminho esperado -> {user_id}/{filename}
DROP POLICY IF EXISTS storage_avatars_own ON storage.objects;
CREATE POLICY storage_avatars_own ON storage.objects
  FOR ALL USING (
    bucket_id = 'user-avatars'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin(auth.uid()))
  ) WITH CHECK (
    bucket_id = 'user-avatars'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin(auth.uid()))
  );

-- Recarrega imediatamente o cache do schema na API PostgREST
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- BOLÃO INTELIGENTE — SEED INICIAL OPCIONAL (Supabase SQL Editor)
-- Execute SOMENTE DEPOIS de rodar as migrações 0001, 0002 e 0003.
-- Idempotente (usa ON CONFLICT DO NOTHING — nunca duplica nem apaga dados).
-- =============================================================================

-- 1. Concursos oficiais iniciais
INSERT INTO public.lottery_contests (modality, contest_number, draw_date, max_number, min_dezenas, max_dezenas, estimated_prize, status)
VALUES
  ('Mega da Virada', '2950', '2026-12-31', 60, 6, 15, 650000000.00, 'open'),
  ('Quina', '6621', '2026-12-28', 80, 5, 15, 12000000.00, 'closed')
ON CONFLICT (modality, contest_number) DO NOTHING;

-- 2. Carteiras iniciais (cota R$ 50,00 + taxa única R$ 5,00 por participante/bolão)
INSERT INTO public.pools (
  slug, name, modality, contest_number, description,
  quota_price, organization_fee, total_quotas, estimated_prize,
  pix_key, pix_holder, draw_date, status, is_public
)
VALUES
  (
    'mega-virada-2026',
    'Mega da Virada Principal',
    'Mega da Virada',
    '2950',
    'Carteira principal com apostas combinadas de 7 a 9 dezenas registradas em lotérica credenciada, com recibo digital individual.',
    50.00, 5.00, 120, 650000000.00,
    '+5561984492849', 'Ivanildo Francisco Campos',
    '2026-12-31', 'open', true
  ),
  (
    'grupo-executivo-2026',
    'Grupo Corporativo Executivo',
    'Mega da Virada',
    '2950',
    'Grupo fechado voltado a empresas e equipes com prestação de contas consolidada e conferência individual.',
    50.00, 5.00, 40, 650000000.00,
    '+5561984492849', 'Ivanildo Francisco Campos',
    '2026-12-31', 'open', true
  ),
  (
    'quina-especial-2026',
    'Quina Especial de Fim de Ano',
    'Quina',
    '6621',
    'Bolão complementar de Quina com 6 dezenas por volante. Vendas encerradas para consolidação dos bilhetes.',
    50.00, 5.00, 60, 12000000.00,
    '+5561984492849', 'Ivanildo Francisco Campos',
    '2026-12-28', 'closed', true
  )
ON CONFLICT (slug) DO NOTHING;

-- 3. Promover o administrador principal (funciona tanto se a conta já existia quanto após cadastro)
INSERT INTO public.profiles (id, full_name, email)
SELECT id, COALESCE(raw_user_meta_data ->> 'full_name', 'Ivanildo Francisco Campos'), email
FROM auth.users
WHERE lower(email) = 'ivanildocontratos@gmail.com'
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'superadmin'::public.app_role
FROM auth.users
WHERE lower(email) = 'ivanildocontratos@gmail.com'
ON CONFLICT (user_id, role) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM auth.users
WHERE lower(email) = 'ivanildocontratos@gmail.com'
ON CONFLICT (user_id, role) DO NOTHING;

NOTIFY pgrst, 'reload schema';
