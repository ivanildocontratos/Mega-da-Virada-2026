import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

dotenv.config({ path: '.env.local' });
dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const assistantRequestSchema = z.object({
  role: z.enum(['participant', 'admin']),
  question: z.string().trim().min(2, 'Escreva uma pergunta mais detalhada.').max(1200),
  context: z
    .object({
      poolsSummary: z
        .array(
          z.object({
            name: z.string().max(120),
            modality: z.string().max(40),
            contestNumber: z.string().max(24),
            status: z.string().max(32),
            quotaPrice: z.number().nonnegative(),
            organizationFee: z.number().nonnegative().optional(),
            totalQuotas: z.number().int().nonnegative(),
            confirmedQuotas: z.number().int().nonnegative(),
            validatingQuotas: z.number().int().nonnegative(),
            availableQuotas: z.number().int().nonnegative(),
            ticketsCount: z.number().int().nonnegative(),
            drawDate: z.string().max(20),
            hasDrawnResult: z.boolean().optional(),
          }),
        )
        .max(20)
        .optional(),
      financialSummary: z
        .object({
          confirmedQuotasAmount: z.number().nonnegative(),
          confirmedFeesAmount: z.number().nonnegative(),
          pendingAmount: z.number().nonnegative(),
          rejectedAmount: z.number().nonnegative(),
          refundedAmount: z.number().nonnegative(),
          pendingCount: z.number().int().nonnegative(),
          confirmedCount: z.number().int().nonnegative(),
        })
        .optional(),
      alerts: z.array(z.string().max(200)).max(15).optional(),
      myReceiptsSummary: z
        .object({
          totalReceipts: z.number().int().nonnegative(),
          confirmedQuotas: z.number().int().nonnegative(),
          pendingCount: z.number().int().nonnegative(),
        })
        .optional(),
    })
    .optional(),
});

// Simple in-memory rate limit per IP (prevents abuse on assistant endpoint)
const rateBucket = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBucket.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count += 1;
  return true;
}

function buildSystemInstruction(role: 'participant' | 'admin'): string {
  const baseRules =
    'Você é o Assistente Bolão Inteligente. Responda sempre em português do Brasil, de forma objetiva, educada e transparente.\n' +
    'Regras financeiras da plataforma: cada cota tem valor definido por bolão (por exemplo R$ 50,00) e NÃO há taxa de organização — 100% do valor pago por cota destina-se às apostas do bolão.\n' +
    'Restrições obrigatórias:\n' +
    '- Você é exclusivamente informativo e somente leitura.\n' +
    '- NUNCA confirme pagamentos, altere saldos, aprove participantes ou execute repasses.\n' +
    '- NUNCA invente valores financeiros, resultados de sorteio ou probabilidades maiores de ganhar.\n' +
    '- Deixe claro quando necessário que a plataforma é gestão coletiva independente sem vínculo com a CAIXA e que o recibo digital não substitui o bilhete oficial da lotérica.\n' +
    '- Não solicite nem exponha dados pessoais (CPF, senhas, chaves privadas ou tokens).';

  if (role === 'admin') {
    return (
      `${baseRules}\n` +
      'Nível atual: COORDENAÇÃO / ADMINISTRADOR.\n' +
      'Ajude a resumir indicadores reais recebidos no contexto, apontar pendências de validação, inconsistências operacionais, bolões sem volantes documentados e melhorias de processo.'
    );
  }

  return (
    `${baseRules}\n` +
    'Nível atual: PARTICIPANTE.\n' +
    'Explique regras de participação, cálculo das cotas, envio de comprovante PIX, recibos com PDF/QR Code, transparência e conferência de resultados.'
  );
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  function isSecretSupabaseKey(key: string): boolean {
    if (/^sb_secret_/i.test(key)) return true;
    if (key.split('.').length === 3) {
      try {
        const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')) as {
          role?: string;
        };
        return payload.role === 'service_role';
      } catch {
        return false;
      }
    }
    return false;
  }

  function loadPublicSupabaseConfig(): {
    configured: boolean;
    url: string;
    anonKey: string;
    reason: 'ok' | 'secret_key_detected' | 'missing_env';
  } {
    const envUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '')
      .trim()
      .replace(/\/rest\/v1\/?$/i, '')
      .replace(/\/+$/, '');
    const envKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();

    if (envKey && isSecretSupabaseKey(envKey)) {
      return { configured: false, url: '', anonKey: '', reason: 'secret_key_detected' };
    }

    if (envUrl && envKey) {
      return { configured: true, url: envUrl, anonKey: envKey, reason: 'ok' };
    }

    try {
      const configPath = path.resolve(__dirname, 'supabase-applet-config.json');
      if (fs.existsSync(configPath)) {
        const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
          url?: string;
          publishableKey?: string;
          anonKey?: string;
        };
        const fileUrl = (raw.url || '').trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
        const fileKey = (raw.publishableKey || raw.anonKey || '').trim();
        if (fileUrl && fileKey && !isSecretSupabaseKey(fileKey)) {
          return { configured: true, url: fileUrl, anonKey: fileKey, reason: 'ok' };
        }
      }
    } catch {
      // Ignore malformed public config file
    }

    return { configured: false, url: '', anonKey: '', reason: 'missing_env' };
  }

  app.get('/api/supabase/public-config', (_req: Request, res: Response) => {
    res.json(loadPublicSupabaseConfig());
  });

  app.get('/api/supabase/status', async (_req: Request, res: Response) => {
    const { configured, url: baseUrl, anonKey, reason } = loadPublicSupabaseConfig();

    if (!configured || !baseUrl || !anonKey) {
      res.json({
        configured: false,
        reachable: false,
        schemaReady: false,
        state: 'not_configured',
        reason,
      });
      return;
    }

    try {
      const [authResp, poolsResp] = await Promise.all([
        fetch(`${baseUrl}/auth/v1/settings`, { headers: { apikey: anonKey } }),
        fetch(`${baseUrl}/rest/v1/pools?select=id&limit=0`, {
          headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
        }),
      ]);

      const authSettings = authResp.ok
        ? ((await authResp.json()) as { external?: { email?: boolean; google?: boolean } })
        : null;
      const poolsBody = poolsResp.ok ? null : ((await poolsResp.json().catch(() => null)) as { code?: string } | null);
      const schemaReady = poolsResp.ok;
      const missingSchema = poolsResp.status === 404 || poolsBody?.code === 'PGRST205';

      res.json({
        configured: true,
        reachable: authResp.ok,
        schemaReady,
        state: schemaReady ? 'connected' : missingSchema ? 'schema_missing' : 'error',
        authProviders: {
          email: Boolean(authSettings?.external?.email),
          google: Boolean(authSettings?.external?.google),
        },
        projectHost: new URL(baseUrl).host,
      });
    } catch {
      res.status(502).json({
        configured: true,
        reachable: false,
        schemaReady: false,
        state: 'unreachable',
      });
    }
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Limite temporário de consultas atingido. Aguarde um minuto.' });
      return;
    }

    const parsed = assistantRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Solicitação inválida.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'O Assistente Bolão Inteligente requer a chave do servidor configurada no painel de Secrets.',
      });
      return;
    }

    const { role, question, context } = parsed.data;
    const sanitizedContext =
      role === 'admin'
        ? context ?? {}
        : {
            poolsSummary: context?.poolsSummary ?? [],
            myReceiptsSummary: context?.myReceiptsSummary,
          };

    const userPrompt =
      `Contexto atual real (somente leitura, sem dados pessoais):\n${JSON.stringify(sanitizedContext)}\n\n` +
      `Pergunta do usuário:\n${question}`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: userPrompt,
        system_instruction: buildSystemInstruction(role),
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        res.status(502).json({ error: 'O assistente não retornou resposta para esta consulta. Tente reformular.' });
        return;
      }

      res.json({ answer });
    } catch (error) {
      console.error('Erro no endpoint /api/assistant:', error);
      const status = (error as { status?: number })?.status;
      if (status === 429) {
        res.status(429).json({ error: 'Cota temporária do assistente atingida. Tente novamente em instantes.' });
        return;
      }
      if (status === 400 || status === 403) {
        res.status(502).json({
          error: 'Verifique a chave configurada no painel Settings > Secrets para habilitar o assistente.',
        });
        return;
      }
      res.status(500).json({ error: 'Não foi possível consultar o assistente agora. Tente novamente.' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bolão Inteligente server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
