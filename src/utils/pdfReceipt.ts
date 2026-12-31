import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { Participation, Pool, Ticket } from '../types/bolao';
import {
  formatCurrency,
  formatDateTimeBrasilia,
  formatDezena,
  formatQuotaLabel,
  isPendingPaymentStatus,
} from './bolaoLogic';

export interface ReceiptStatusCopy {
  shortLabel: string;
  heading: string;
  description: string;
  tone: 'confirmed' | 'pending' | 'rejected' | 'refunded';
}

export function getReceiptStatusCopy(participation: Participation): ReceiptStatusCopy {
  if (participation.status === 'Confirmado') {
    return {
      shortLabel: 'Confirmado',
      heading: 'PARTICIPAÇÃO CONFIRMADA',
      description:
        'Este documento comprova a participação financeira no bolão identificado acima, conforme as regras de participação aceitas pelo grupo (versão 1 das regras). A participação foi confirmada após a validação do pagamento.',
      tone: 'confirmed',
    };
  }
  if (participation.status === 'Rejeitado') {
    return {
      shortLabel: 'Rejeitado',
      heading: 'PAGAMENTO REJEITADO',
      description:
        'Este registro foi recusado na conferência administrativa e não garante participação neste bolão. Consulte o motivo informado abaixo ou fale com o organizador.',
      tone: 'rejected',
    };
  }
  if (participation.status === 'Estornado') {
    return {
      shortLabel: 'Estornado',
      heading: 'PARTICIPAÇÃO ESTORNADA',
      description:
        'O valor vinculado a este recibo foi estornado após conferência administrativa. As cotas correspondentes foram devolvidas ao saldo do bolão.',
      tone: 'refunded',
    };
  }
  return {
    shortLabel: participation.status,
    heading: 'AGUARDANDO CONFIRMAÇÃO DO PIX',
    description:
      'Recebemos o registro da sua reserva conforme as regras aceitas pelo grupo (versão 1 das regras). Sua participação só será confirmada após a conferência efetiva do PIX pelo administrador no extrato bancário.',
    tone: 'pending',
  };
}

export function buildVerificationUrl(receiptCode: string, verificationHash: string): string {
  if (typeof window === 'undefined') {
    return `https://bolaointeligente.local/?validar=${encodeURIComponent(receiptCode)}&hash=${encodeURIComponent(verificationHash)}`;
  }
  const url = new URL(window.location.origin);
  url.searchParams.set('validar', receiptCode);
  if (verificationHash) {
    url.searchParams.set('hash', verificationHash);
  }
  return url.toString();
}

export function buildShortValidationLink(receiptCode: string): string {
  if (typeof window === 'undefined') {
    return `https://bolaointeligente.local/?validar=${encodeURIComponent(receiptCode)}`;
  }
  return `${window.location.origin}/?validar=${encodeURIComponent(receiptCode)}`;
}

export async function generateReceiptQrDataUrl(receiptCode: string, verificationHash: string): Promise<string> {
  const target = buildVerificationUrl(receiptCode, verificationHash);
  return QRCode.toDataURL(target, {
    width: 320,
    margin: 1,
    color: {
      dark: '#14532D',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}

export async function downloadReceiptPdf(
  participation: Participation,
  pool: Pool,
  tickets: Ticket[],
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const qrDataUrl = await generateReceiptQrDataUrl(participation.receiptCode, participation.verificationHash);
  const statusCopy = getReceiptStatusCopy(participation);
  const orgFee = participation.organizationFee ?? 0;
  const quotasAmount = participation.quotasAmount ?? Math.max(0, participation.totalAmount - orgFee);
  const quotaLabel = formatQuotaLabel(participation.quotas, participation.quotaNumber);
  const emissionDate = new Date(participation.createdAt);
  const yearLabel = Number.isNaN(emissionDate.getTime())
    ? String(new Date().getFullYear())
    : String(emissionDate.getFullYear());
  const versionLabel = `v${participation.receiptVersion ?? 1}`;
  const shortValidationUrl = buildShortValidationLink(participation.receiptCode);
  const poolTickets = tickets.filter((t) => t.poolId === pool.id);

  // Header banner (matches reference PDF deep emerald #14532D)
  doc.setFillColor(20, 83, 45);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('RECIBO DE PARTICIPAÇÃO', 17, 15.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(220, 238, 227);
  const poolTitle = `${pool.name}${pool.contestNumber ? ` · CONCURSO ${pool.contestNumber}` : ''}`.toUpperCase();
  doc.text(poolTitle.slice(0, 68), 17, 23);
  doc.setFontSize(8.2);
  doc.setTextColor(196, 224, 206);
  doc.text('Documento interno de acordo coletivo. Não é comprovante oficial de aposta.', 17, 29);

  // Participant block
  let y = 50;
  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text('PARTICIPANTE', 17, y);
  y += 7;
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.text(participation.participantName.toUpperCase(), 17, y, { maxWidth: 176 });
  y += 6.5;
  doc.setTextColor(75, 85, 99);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const docIdLine = participation.participantCpfMasked
    ? `CPF: ${participation.participantCpfMasked}  ·  ${participation.participantEmail}`
    : `${participation.participantEmail}${participation.participantPhone ? `  ·  ${participation.participantPhone}` : ''}`;
  doc.text(docIdLine, 17, y, { maxWidth: 176 });

  y += 10;
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.3);
  doc.line(17, y, 193, y);

  // Row 1: 3-column grid
  y += 10;
  const col1 = 17;
  const col2 = 76;
  const col3 = 138;

  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.text(participation.quotas === 1 ? 'Nº DA COTA' : `COTAS (${participation.quotas})`, col1, y);
  doc.text(isPendingPaymentStatus(participation.status) ? 'VALOR RESERVADO' : 'VALOR PAGO', col2, y);
  doc.text('PAGAMENTO', col3, y);

  y += 7;
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.text(quotaLabel, col1, y);
  doc.text(formatCurrency(participation.totalAmount), col2, y);

  // Status value color
  if (statusCopy.tone === 'confirmed') {
    doc.setTextColor(22, 101, 52);
  } else if (statusCopy.tone === 'pending') {
    doc.setTextColor(180, 83, 9);
  } else if (statusCopy.tone === 'rejected') {
    doc.setTextColor(185, 28, 28);
  } else {
    doc.setTextColor(75, 85, 99);
  }
  doc.setFontSize(12);
  doc.text(statusCopy.shortLabel, col3, y);

  // Financial breakdown micro-line (preserves R$ 50 + R$ 5 rule explicitly)
  y += 5;
  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(
    orgFee > 0
      ? `Cotas: ${formatCurrency(quotasAmount)} · Taxa única: ${formatCurrency(orgFee)}`
      : `${participation.quotas} ${participation.quotas === 1 ? 'cota' : 'cotas'} · ${formatCurrency(quotasAmount)}`,
    col2,
    y,
  );

  // Row 2: Ano, Emissão (Brasília), Versão
  y += 12;
  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.text('ANO', col1, y);
  doc.text('EMISSÃO (BRASÍLIA)', col2, y);
  doc.text('VERSÃO', col3, y);

  y += 6;
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(yearLabel, col1, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(formatDateTimeBrasilia(participation.createdAt), col2, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(versionLabel, col3, y);

  y += 12;
  doc.setDrawColor(229, 231, 235);
  doc.line(17, y, 193, y);

  // Status box + Real QR Code
  y += 12;
  const boxHeight = 52;
  if (statusCopy.tone === 'confirmed') {
    doc.setFillColor(238, 250, 242);
    doc.setDrawColor(167, 243, 208);
  } else if (statusCopy.tone === 'pending') {
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(252, 211, 77);
  } else if (statusCopy.tone === 'rejected') {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(254, 202, 202);
  } else {
    doc.setFillColor(243, 244, 246);
    doc.setDrawColor(209, 213, 219);
  }
  doc.setLineWidth(0.35);
  doc.roundedRect(17, y, 176, boxHeight, 3, 3, 'FD');

  if (statusCopy.tone === 'confirmed') {
    doc.setTextColor(21, 128, 61);
  } else if (statusCopy.tone === 'pending') {
    doc.setTextColor(180, 83, 9);
  } else if (statusCopy.tone === 'rejected') {
    doc.setTextColor(185, 28, 28);
  } else {
    doc.setTextColor(55, 65, 81);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(statusCopy.heading, 24, y + 11);

  doc.setTextColor(55, 65, 81);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.7);
  doc.text(statusCopy.description, 24, y + 19, { maxWidth: 112, lineHeightFactor: 1.45 });

  doc.setTextColor(180, 83, 9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(
    'O recibo não substitui o comprovante oficial da aposta emitido pela CAIXA.',
    24,
    y + 40,
    { maxWidth: 112, lineHeightFactor: 1.35 },
  );

  // Real QR Code on the right
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(148, y + 6, 36, 36, 1.5, 1.5, 'F');
  doc.addImage(qrDataUrl, 'PNG', 149.5, y + 7.5, 33, 33);
  doc.setTextColor(75, 85, 99);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.text('QR CODE DE VALIDAÇÃO', 166, y + 46.5, { align: 'center' });

  // Validation code section
  y += boxHeight + 13;
  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.text('CÓDIGO DE VALIDAÇÃO', 17, y);

  y += 6.5;
  doc.setTextColor(17, 24, 39);
  doc.setFont('courier', 'bold');
  doc.setFontSize(13.5);
  doc.text(participation.receiptCode, 17, y);

  y += 6;
  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Valide em: ${shortValidationUrl}`, 17, y, { maxWidth: 176 });

  y += 5;
  doc.setFontSize(7.4);
  doc.text(`Hash de auditoria: ${participation.verificationHash}  ·  PIX Ref.: ${participation.pixReference}`, 17, y, {
    maxWidth: 176,
  });

  if (participation.rejectionReason) {
    y += 8;
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(254, 202, 202);
    doc.roundedRect(17, y, 176, 13, 2, 2, 'FD');
    doc.setTextColor(185, 28, 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(`Motivo da recusa: ${participation.rejectionReason}`, 21, y + 8, { maxWidth: 168 });
    y += 14;
  } else if (participation.refundReason) {
    y += 8;
    doc.setFillColor(243, 244, 246);
    doc.setDrawColor(209, 213, 219);
    doc.roundedRect(17, y, 176, 13, 2, 2, 'FD');
    doc.setTextColor(55, 65, 81);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(`Motivo do estorno: ${participation.refundReason}`, 21, y + 8, { maxWidth: 168 });
    y += 14;
  }

  // Footer divider & legal copy (matches reference PDF)
  y += 12;
  doc.setDrawColor(229, 231, 235);
  doc.line(17, y, 193, y);
  y += 6.5;
  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.text(
    'Recibo emitido eletronicamente pelo Bolão Inteligente. Cada versão é imutável: alterações geram nova versão com histórico de auditoria. Guarde este documento. Em caso de dúvida, consulte o organizador do bolão.',
    17,
    y,
    { maxWidth: 176, lineHeightFactor: 1.4 },
  );

  // Optional tickets summary below footer when registered
  if (poolTickets.length > 0 && y < 245) {
    y += 16;
    doc.setTextColor(20, 83, 45);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(`VOLANTES OFICIAIS VINCULADOS (${poolTickets.length})`, 17, y);
    y += 4;
    doc.setDrawColor(229, 231, 235);
    doc.line(17, y, 193, y);
    y += 6;
    doc.setFontSize(8.2);
    for (const ticket of poolTickets.slice(0, 6)) {
      if (y > 282) break;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(20, 83, 45);
      doc.text(`${ticket.label} (${ticket.lotericaCode})`, 17, y);
      doc.setFont('courier', 'normal');
      doc.setTextColor(17, 24, 39);
      doc.text(ticket.numbers.map(formatDezena).join(' - '), 193, y, { align: 'right' });
      y += 5.5;
    }
  }

  const safeCode = participation.receiptCode.replace(/[^A-Z0-9-]/gi, '');
  doc.save(`recibo-${safeCode || 'bolao'}.pdf`);
}
