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
