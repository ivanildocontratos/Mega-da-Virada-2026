export const ALLOWED_PROOF_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export type AllowedProofMime = (typeof ALLOWED_PROOF_MIME_TYPES)[number];

export const MAX_PROOF_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export interface VerifiedProofMetadata {
  fileName: string;
  mimeType: AllowedProofMime;
  sizeBytes: number;
  sha256: string;
}

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'comprovante';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/\.+/g, '.')
    .replace(/^\.+/, '')
    .slice(0, 100);
  return cleaned || 'comprovante';
}

function detectMimeByMagicBytes(bytes: Uint8Array): AllowedProofMime | null {
  if (bytes.length < 4) return null;
  // PDF: %PDF (0x25 0x50 0x44 0x46)
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

function bytesToHex(buffer: ArrayBuffer): string {
  const view = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < view.length; i += 1) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function validateProofFile(
  file: File,
): Promise<{ ok: true; metadata: VerifiedProofMetadata } | { ok: false; error: string }> {
  if (file.size <= 0) {
    return { ok: false, error: 'O arquivo selecionado está vazio.' };
  }
  if (file.size > MAX_PROOF_SIZE_BYTES) {
    return { ok: false, error: 'O comprovante deve ter no máximo 2 MB.' };
  }
  if (!ALLOWED_PROOF_MIME_TYPES.includes(file.type as AllowedProofMime)) {
    return { ok: false, error: 'Formato não permitido. Envie PDF, PNG ou JPEG.' };
  }

  const buffer = await file.arrayBuffer();
  const header = new Uint8Array(buffer.slice(0, 8));
  const detected = detectMimeByMagicBytes(header);

  if (!detected || detected !== file.type) {
    return {
      ok: false,
      error: 'A assinatura do arquivo não corresponde ao formato informado (PDF, PNG ou JPEG).',
    };
  }

  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return {
    ok: true,
    metadata: {
      fileName: sanitizeFileName(file.name),
      mimeType: detected,
      sizeBytes: file.size,
      sha256: bytesToHex(digest),
    },
  };
}

export function getParticipantInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}.${parts[parts.length - 1][0]}.`.toUpperCase();
}
