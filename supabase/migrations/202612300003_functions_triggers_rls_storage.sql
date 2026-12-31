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
