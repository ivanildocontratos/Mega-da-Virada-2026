import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { Participation, Pool, Ticket } from '../types/bolao';
import { formatCurrency, formatDate, formatDateTime, formatDezena, OFFICIAL_RECEIPT_DISCLAIMER } from './bolaoLogic';

export function buildVerificationUrl(receiptCode: string, verificationHash: string): string {
  if (typeof window === 'undefined') {
    return `https://bolaointeligente.local/?recibo=${encodeURIComponent(receiptCode)}&hash=${encodeURIComponent(verificationHash)}`;
  }
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = 'transparencia';
  url.searchParams.set('recibo', receiptCode);
  url.searchParams.set('hash', verificationHash);
  return url.toString();
}

export async function generateReceiptQrDataUrl(receiptCode: string, verificationHash: string): Promise<string> {
  const target = buildVerificationUrl(receiptCode, verificationHash);
  return QRCode.toDataURL(target, {
    width: 240,
    margin: 1,
    color: {
      dark: '#063B2D',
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
  const poolTickets = tickets.filter((t) => t.poolId === pool.id);
  const sharePercent = pool.totalQuotas > 0 ? (participation.quotas / pool.totalQuotas) * 100 : 0;
  const orgFee = participation.organizationFee ?? 0;
  const quotasAmount = participation.quotasAmount ?? Math.max(0, participation.totalAmount - orgFee);

  // Header band
  doc.setFillColor(6, 59, 45);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(244, 201, 72);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Bolão Inteligente', 16, 16);
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Comprovante auditável de participação coletiva', 16, 24);
  doc.setFontSize(10);
  doc.text(participation.receiptCode, 194, 16, { align: 'right' });
  doc.setTextColor(244, 201, 72);
  doc.text(participation.status.toUpperCase(), 194, 24, { align: 'right' });

  // Body details
  let y = 44;
  doc.setTextColor(16, 32, 27);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Dados da participação', 16, y);
  y += 5;
  doc.setDrawColor(223, 229, 225);
  doc.line(16, y, 194, y);
  y += 7;

  const rows: [string, string][] = [
    ['Participante', participation.participantName],
    ['E-mail vinculado', participation.participantEmail],
    ['Telefone', participation.participantPhone],
    ['Bolão / Concurso', `${pool.name} · Conc. ${pool.contestNumber}`],
    ['Modalidade', pool.modality],
    ['Data prevista do sorteio', formatDate(pool.drawDate)],
    [
      'Cotas e fração proporcional',
      `${participation.quotas} de ${pool.totalQuotas} (${sharePercent.toFixed(4).replace('.', ',')}%)`,
    ],
    ['Valor das cotas (apostas)', formatCurrency(quotasAmount)],
    ['Taxa de organização (única)', formatCurrency(orgFee)],
    ['Total recebido / reservado', formatCurrency(participation.totalAmount)],
    ['Identificador PIX', participation.pixReference],
    ['Emitido em', formatDateTime(participation.createdAt)],
  ];

  if (participation.validatedAt) {
    rows.push(['Validado em', formatDateTime(participation.validatedAt)]);
  }
  if (participation.proofFileName && participation.proofSha256) {
    rows.push(['Arquivo comprovante', `${participation.proofFileName} (SHA-256)`]);
    rows.push(['Assinatura do arquivo', participation.proofSha256.slice(0, 32) + '...']);
  }

  doc.setFontSize(9.2);
  for (const [label, value] of rows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(85, 107, 98);
    doc.text(label, 16, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(16, 32, 27);
    doc.text(value, 76, y, { maxWidth: 118 });
    y += 6.2;
  }

  if (participation.rejectionReason) {
    y += 3;
    doc.setFillColor(254, 243, 242);
    doc.setDrawColor(254, 205, 202);
    doc.roundedRect(16, y, 178, 15, 2, 2, 'FD');
    doc.setTextColor(180, 35, 24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text('Motivo da recusa:', 20, y + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.text(participation.rejectionReason, 20, y + 11, { maxWidth: 170 });
    y += 20;
  }

  if (participation.refundReason) {
    y += 3;
    doc.setFillColor(245, 247, 246);
    doc.setDrawColor(201, 211, 206);
    doc.roundedRect(16, y, 178, 15, 2, 2, 'FD');
    doc.setTextColor(53, 70, 63);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text('Motivo do estorno:', 20, y + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.text(participation.refundReason, 20, y + 11, { maxWidth: 170 });
    y += 20;
  }

  // Verification QR Box
  y += 4;
  doc.setFillColor(246, 248, 246);
  doc.setDrawColor(223, 229, 225);
  doc.roundedRect(16, y, 178, 40, 3, 3, 'FD');
  doc.addImage(qrDataUrl, 'PNG', 22, y + 4, 32, 32);

  doc.setTextColor(6, 59, 45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Verificação de autenticidade via QR Code', 60, y + 11);
  doc.setTextColor(74, 93, 86);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Código de validação:', 60, y + 19);
  doc.setFont('courier', 'bold');
  doc.setTextColor(6, 59, 45);
  doc.setFontSize(11);
  doc.text(participation.verificationHash, 60, y + 26);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(102, 120, 113);
  doc.setFontSize(7.6);
  doc.text(
    'Aponte a câmera para o QR Code ao lado para conferir a situação atual deste recibo diretamente na página pública de transparência.',
    60,
    y + 33,
    { maxWidth: 126 },
  );
  y += 48;

  // Tickets section
  if (poolTickets.length > 0 && y < 245) {
    doc.setTextColor(16, 32, 27);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`Volantes registrados vinculados (${poolTickets.length})`, 16, y);
    y += 4.5;
    doc.setDrawColor(223, 229, 225);
    doc.line(16, y, 194, y);
    y += 6.5;

    doc.setFontSize(8.6);
    for (const ticket of poolTickets.slice(0, 6)) {
      if (y > 260) break;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(6, 59, 45);
      doc.text(`${ticket.label} (${ticket.lotericaCode})`, 16, y);
      doc.setFont('courier', 'normal');
      doc.setTextColor(16, 32, 27);
      doc.text(ticket.numbers.map(formatDezena).join(' - '), 194, y, { align: 'right' });
      y += 6;
    }
  }

  // Mandatory legal disclaimer box
  doc.setFillColor(254, 249, 231);
  doc.setDrawColor(244, 201, 72);
  doc.roundedRect(16, 267, 178, 14, 2, 2, 'FD');
  doc.setTextColor(92, 69, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(OFFICIAL_RECEIPT_DISCLAIMER, 105, 275, { align: 'center', maxWidth: 168 });

  // Footer
  doc.setTextColor(102, 120, 113);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(
    'Documento gerado pelo Bolão Inteligente · Gestão coletiva independente sem vínculo oficial com a CAIXA.',
    105,
    288,
    { align: 'center' },
  );

  const safeCode = participation.receiptCode.replace(/[^A-Z0-9-]/gi, '');
  doc.save(`recibo-${safeCode || 'bolao'}.pdf`);
}
