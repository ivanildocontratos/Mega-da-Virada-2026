import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { Participation, Pool, Ticket } from '../types/bolao';
import { formatCurrency, formatDate, formatDateTime, formatDezena } from './bolaoLogic';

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
  let y = 46;
  doc.setTextColor(16, 32, 27);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Dados da participação', 16, y);
  y += 6;
  doc.setDrawColor(223, 229, 225);
  doc.line(16, y, 194, y);
  y += 8;

  const rows: [string, string][] = [
    ['Participante', participation.participantName],
    ['E-mail vinculado', participation.participantEmail],
    ['Telefone', participation.participantPhone],
    ['Bolão / Concurso', `${pool.name} · Conc. ${pool.contestNumber}`],
    ['Modalidade', pool.modality],
    ['Data prevista do sorteio', formatDate(pool.drawDate)],
    [
      'Cotas e fração proporcional',
      `${participation.quotas} de ${pool.totalQuotas} (${sharePercent.toFixed(2).replace('.', ',')}%)`,
    ],
    ['Valor total da reserva', formatCurrency(participation.totalAmount)],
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

  doc.setFontSize(9.5);
  for (const [label, value] of rows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(85, 107, 98);
    doc.text(label, 16, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(16, 32, 27);
    doc.text(value, 74, y, { maxWidth: 120 });
    y += 7;
  }

  if (participation.rejectionReason) {
    y += 4;
    doc.setFillColor(254, 243, 242);
    doc.setDrawColor(254, 205, 202);
    doc.roundedRect(16, y, 178, 16, 2, 2, 'FD');
    doc.setTextColor(180, 35, 24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Motivo da recusa:', 20, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.text(participation.rejectionReason, 20, y + 12, { maxWidth: 170 });
    y += 22;
  }

  // Verification QR Box
  y += 6;
  doc.setFillColor(246, 248, 246);
  doc.setDrawColor(223, 229, 225);
  doc.roundedRect(16, y, 178, 42, 3, 3, 'FD');
  doc.addImage(qrDataUrl, 'PNG', 22, y + 5, 32, 32);

  doc.setTextColor(6, 59, 45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Verificação de autenticidade via QR Code', 60, y + 12);
  doc.setTextColor(74, 93, 86);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Código de auditoria:', 60, y + 20);
  doc.setFont('courier', 'bold');
  doc.setTextColor(6, 59, 45);
  doc.setFontSize(11);
  doc.text(participation.verificationHash, 60, y + 27);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(102, 120, 113);
  doc.setFontSize(7.8);
  doc.text(
    'Aponte a câmera para o QR Code ao lado para conferir a situação atual deste recibo diretamente na página pública de transparência.',
    60,
    y + 34,
    { maxWidth: 126 },
  );
  y += 50;

  // Tickets section
  if (poolTickets.length > 0 && y < 250) {
    doc.setTextColor(16, 32, 27);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`Volantes oficiais vinculados (${poolTickets.length})`, 16, y);
    y += 5;
    doc.setDrawColor(223, 229, 225);
    doc.line(16, y, 194, y);
    y += 7;

    doc.setFontSize(8.8);
    for (const ticket of poolTickets.slice(0, 8)) {
      if (y > 272) break;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(6, 59, 45);
      doc.text(`${ticket.label} (${ticket.lotericaCode})`, 16, y);
      doc.setFont('courier', 'normal');
      doc.setTextColor(16, 32, 27);
      doc.text(ticket.numbers.map(formatDezena).join(' - '), 194, y, { align: 'right' });
      y += 6.5;
    }
  }

  // Footer
  doc.setTextColor(102, 120, 113);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(
    'Documento gerado pelo Bolão Inteligente · Gestão coletiva independente sem vínculo com a Caixa Econômica Federal.',
    105,
    288,
    { align: 'center' },
  );

  const safeCode = participation.receiptCode.replace(/[^A-Z0-9-]/gi, '');
  doc.save(`recibo-${safeCode || 'bolao'}.pdf`);
}
