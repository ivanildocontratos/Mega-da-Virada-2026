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
