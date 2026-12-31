# Migrações Supabase / PostgreSQL — Bolão Inteligente

> **Status neste ambiente:** Projeto Supabase `tigabakatwukslcseycj.supabase.co` conectado e acessível (`GET /api/supabase/status`), mas o schema `public` ainda está vazio (`PGRST205`). Execute o SQL abaixo no SQL Editor do Supabase (`https://supabase.com/dashboard/project/tigabakatwukslcseycj/sql/new`).

## Opção rápida (1 único script)

Copie e execute **`supabase/FULL_SCHEMA_SUPABASE.sql`** no SQL Editor do Supabase. Ele cria todas as **24 tabelas**, índices, constraints, **15 funções/triggers**, **45 políticas RLS**, **3 buckets privados** e os **3 bolões iniciais** com sua chave PIX `+5561984492849`.

## Opção modular (ordem de execução)

1. `migrations/202612300001_modules_a_b_c.sql` — Módulos A, B e C (usuários/papéis, bolões/cotas/convites, pagamentos/comprovantes/transações com `NUMERIC(12,2)` e índice único da taxa de R$ 5,00).
2. `migrations/202612300002_modules_d_e_f_g.sql` — Módulos D, E, F e G (concursos/apostas/dezenas/resultados, rateio, documentos/auditoria imutável, notificações/suporte/IA).
3. `migrations/202612300003_functions_triggers_rls_storage.sql` — Funções atômicas (`create_reservation_atomic`, `approve_payment_atomic`, `reject_payment_atomic`, `refund_payment_atomic`, `distribute_prize_atomic`), triggers, RLS completo e buckets privados do Storage.
4. `seed_bolao_inteligente.sql` — Concursos iniciais, 3 bolões com PIX `+5561984492849` e promoção da conta `ivanildocontratos@gmail.com` a `superadmin`/`admin`.

## Variáveis de ambiente (configure em Secrets — nunca no chat)

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (**exclusiva do backend** — jamais use prefixo `VITE_`)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

## Cenários de homologação SQL

Após executar as 3 migrações no seu projeto Supabase, valide:

```sql
-- 1. Conferir regra financeira (1=55, 2=105, 10=505)
SELECT * FROM public.calculate_reservation_totals('<POOL_UUID>', '<USER_UUID>', 1);
SELECT * FROM public.calculate_reservation_totals('<POOL_UUID>', '<USER_UUID>', 2);
SELECT * FROM public.calculate_reservation_totals('<POOL_UUID>', '<USER_UUID>', 10);

-- 2. Confirmar que compra adicional no mesmo bolão retorna organization_fee = 0.00
-- (após criar um primeiro pagamento não rejeitado/estornado para o mesmo user_id + pool_id)

-- 3. Conferir que audit_logs bloqueia UPDATE/DELETE
UPDATE public.audit_logs SET action = 'teste'; -- deve lançar exceção

-- 4. Conferir que pool_bet_numbers bloqueia dezena duplicada e fora da faixa da modalidade
```
