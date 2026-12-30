import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCsvExport,
  calculatePoolMetrics,
  calculatePrizeDistribution,
  calculateQuotaTotals,
  checkTicketMatches,
  computeCrc16Ccitt,
  estimateTicketCost,
  generateAuditCode,
  generatePixPayload,
  validateReservationInput,
  validateTicketNumbers,
} from './bolaoLogic';
import type { Participation, Pool, Ticket } from '../types/bolao';

const samplePool: Pool = {
  id: 'pool-1',
  name: 'Mega da Virada Principal',
  modality: 'Mega da Virada',
  contestNumber: '2950',
  drawDate: '2026-12-31',
  estimatedPrize: 650_000_000,
  quotaPrice: 125,
  totalQuotas: 100,
  status: 'Aberto',
  pixKey: 'financeiro@bolaointeligente.com.br',
  pixHolder: 'Bolão Inteligente Gestão Coletiva',
  description: 'Grupo principal para a Mega da Virada.',
  maxNumber: 60,
  minDezenas: 6,
  maxDezenas: 15,
};

test('calculateQuotaTotals computes amount, share percent, and prize share accurately', () => {
  const result = calculateQuotaTotals(samplePool, 4);
  assert.equal(result.totalAmount, 500);
  assert.equal(result.sharePercent, 4);
  assert.equal(result.estimatedPrizeShare, 26_000_000);
});

test('calculatePoolMetrics tallies confirmed, validating, and available quotas', () => {
  const parts: Participation[] = [
    {
      id: 'p1',
      receiptCode: 'REC-001',
      poolId: 'pool-1',
      participantName: 'Ana Souza',
      participantEmail: 'ana@example.com',
      participantPhone: '11999990001',
      quotas: 10,
      totalAmount: 1250,
      status: 'Confirmado',
      pixReference: 'E001',
      verificationHash: 'AAAA-BBBB-CCCC',
      createdAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'p2',
      receiptCode: 'REC-002',
      poolId: 'pool-1',
      participantName: 'Bruno Lima',
      participantEmail: 'bruno@example.com',
      participantPhone: '11999990002',
      quotas: 5,
      totalAmount: 625,
      status: 'Em validação',
      pixReference: 'E002',
      verificationHash: 'DDDD-EEEE-FFFF',
      createdAt: '2026-12-11T10:00:00.000Z',
    },
    {
      id: 'p3',
      receiptCode: 'REC-003',
      poolId: 'pool-1',
      participantName: 'Carlos Reis',
      participantEmail: 'carlos@example.com',
      participantPhone: '11999990003',
      quotas: 3,
      totalAmount: 375,
      status: 'Rejeitado',
      pixReference: 'E003',
      verificationHash: '1111-2222-3333',
      createdAt: '2026-12-12T10:00:00.000Z',
    },
  ];
  const tickets: Ticket[] = [
    {
      id: 't1',
      poolId: 'pool-1',
      label: 'Volante 01',
      numbers: [4, 12, 23, 35, 48, 59],
      cost: 5,
      registeredAt: '2026-12-15T10:00:00.000Z',
      lotericaCode: 'LT-001',
    },
  ];

  const metrics = calculatePoolMetrics(samplePool, parts, tickets);
  assert.equal(metrics.confirmedQuotas, 10);
  assert.equal(metrics.validatingQuotas, 5);
  assert.equal(metrics.availableQuotas, 85);
  assert.equal(metrics.confirmedAmount, 1250);
  assert.equal(metrics.progressPercent, 10);
  assert.equal(metrics.participantsCount, 2);
  assert.equal(metrics.totalTicketsCost, 5);
});

test('validateReservationInput blocks invalid email, missing LGPD consent, and exceeding quotas', () => {
  const res = validateReservationInput(
    {
      poolId: 'pool-1',
      participantName: 'Jo',
      participantEmail: 'invalid-email',
      participantPhone: '11',
      quotas: 20,
      pixReference: '',
      acceptedTerms: false,
    },
    10,
  );
  assert.equal(res.success, false);
  if (!res.success) {
    assert.ok(res.errors.participantName);
    assert.ok(res.errors.participantEmail);
    assert.ok(res.errors.quotas);
    assert.ok(res.errors.pixReference);
    assert.ok(res.errors.acceptedTerms);
  }
});

test('validateTicketNumbers rejects duplicates and sorts valid numbers', () => {
  assert.equal(validateTicketNumbers([1, 1, 2, 3, 4, 5], 6, 15, 60).valid, false);
  assert.equal(validateTicketNumbers([1, 2, 3, 4, 5, 61], 6, 15, 60).valid, false);
  const ok = validateTicketNumbers([59, 4, 33, 12, 27, 8], 6, 15, 60);
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.sorted, [4, 8, 12, 27, 33, 59]);
});

test('estimateTicketCost calculates combination pricing accurately', () => {
  assert.equal(estimateTicketCost('Mega da Virada', 6), 5);
  assert.equal(estimateTicketCost('Mega da Virada', 7), 35);
  assert.equal(estimateTicketCost('Mega da Virada', 8), 140);
  assert.equal(estimateTicketCost('Quina', 5), 2.5);
});

test('checkTicketMatches and audit code helpers are deterministic', () => {
  assert.deepEqual(checkTicketMatches([4, 8, 15, 22, 39, 55], [15, 22, 41, 42, 43, 44]), [15, 22]);
  assert.equal(generateAuditCode('REC-2026-001'), generateAuditCode('REC-2026-001'));
  const csv = buildCsvExport([], [samplePool]);
  assert.ok(csv.includes('Recibo;Bolão;Participante'));
});

test('calculatePoolMetrics uses public aggregate counters when participations list is empty', () => {
  const poolWithCounters: Pool = {
    ...samplePool,
    confirmedQuotas: 24,
    validatingQuotas: 6,
    confirmedAmount: 3000,
  };
  const m = calculatePoolMetrics(poolWithCounters, [], []);
  assert.equal(m.confirmedQuotas, 24);
  assert.equal(m.validatingQuotas, 6);
  assert.equal(m.availableQuotas, 70);
  assert.equal(m.confirmedAmount, 3000);
  assert.equal(m.progressPercent, 24);
});

test('generatePixPayload produces valid EMV BR Code ending with matching CRC16-CCITT', () => {
  const payload = generatePixPayload('+5561984492849', 250, 'REC2026123', 'Ivanildo Francisco Campos');
  assert.ok(payload.startsWith('000201'));
  assert.ok(payload.includes('br.gov.bcb.pix'));
  assert.ok(payload.includes('0114+5561984492849'));
  assert.ok(payload.includes('5406250.00'));
  assert.ok(payload.includes('5925IVANILDO FRANCISCO CAMPOS'));
  const body = payload.slice(0, -4);
  const crc = payload.slice(-4);
  assert.equal(crc, computeCrc16Ccitt(body));
});

test('calculatePrizeDistribution divides net prize strictly per quota', () => {
  const split = calculatePrizeDistribution(
    100,
    [
      {
        id: 'p1',
        receiptCode: 'REC-1',
        poolId: 'pool-1',
        participantName: 'Maria',
        participantEmail: 'm@example.com',
        participantPhone: '11999990000',
        quotas: 4,
        totalAmount: 500,
        status: 'Confirmado',
        pixReference: 'E1',
        verificationHash: 'AAAA-BBBB',
        createdAt: '2026-12-20T00:00:00Z',
      },
      {
        id: 'p2',
        receiptCode: 'REC-2',
        poolId: 'pool-1',
        participantName: 'João',
        participantEmail: 'j@example.com',
        participantPhone: '11999990001',
        quotas: 2,
        totalAmount: 250,
        status: 'Em validação',
        pixReference: 'E2',
        verificationHash: 'CCCC-DDDD',
        createdAt: '2026-12-20T00:00:00Z',
      },
    ],
    10_000,
  );
  assert.equal(split.prizePerQuota, 100);
  assert.equal(split.confirmedQuotas, 4);
  assert.equal(split.entries.length, 1);
  assert.equal(split.entries[0].prizeAmount, 400);
});

