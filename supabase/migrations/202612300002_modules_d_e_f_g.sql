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
