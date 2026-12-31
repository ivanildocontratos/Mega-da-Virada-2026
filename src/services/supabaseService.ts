import { supabase } from '../lib/supabase';

export interface SupabaseReservationTotals {
  unit_price: number;
  quotas_amount: number;
  organization_fee: number;
  total_amount: number;
  fee_already_charged: boolean;
}

export interface SupabasePaymentRow {
  id: string;
  receipt_code: string;
  validation_hash: string;
  pool_id: string;
  participant_id: string;
  user_id: string;
  quotas: number;
  unit_price: number;
  quotas_amount: number;
  organization_fee: number;
  total_amount: number;
  status: 'awaiting_payment' | 'proof_submitted' | 'under_review' | 'confirmed' | 'rejected' | 'refunded';
  pix_reference: string | null;
  pix_payload: string | null;
  rejection_reason: string | null;
  refund_reason: string | null;
  created_at: string;
  updated_at: string;
}

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase não está configurado neste ambiente.');
  }
  return supabase;
}

export async function fetchSupabasePools() {
  const client = requireClient();
  const { data, error } = await client
    .from('pools')
    .select('*')
    .order('draw_date', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function calculateSupabaseReservationTotals(
  poolId: string,
  userId: string,
  quotas: number,
): Promise<SupabaseReservationTotals> {
  const client = requireClient();
  const { data, error } = await client.rpc('calculate_reservation_totals', {
    p_pool_id: poolId,
    p_user_id: userId,
    p_quotas: quotas,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row as SupabaseReservationTotals;
}

export async function createSupabaseReservation(
  poolId: string,
  quotas: number,
  pixReference?: string,
): Promise<SupabasePaymentRow> {
  const client = requireClient();
  const { data, error } = await client.rpc('create_reservation_atomic', {
    p_pool_id: poolId,
    p_quotas: quotas,
    p_pix_reference: pixReference?.trim() || null,
  });
  if (error) throw error;
  return data as SupabasePaymentRow;
}

export async function approveSupabasePayment(paymentId: string): Promise<SupabasePaymentRow> {
  const client = requireClient();
  const { data, error } = await client.rpc('approve_payment_atomic', {
    p_payment_id: paymentId,
  });
  if (error) throw error;
  return data as SupabasePaymentRow;
}

export async function rejectSupabasePayment(paymentId: string, reason: string): Promise<SupabasePaymentRow> {
  const client = requireClient();
  const { data, error } = await client.rpc('reject_payment_atomic', {
    p_payment_id: paymentId,
    p_reason: reason,
  });
  if (error) throw error;
  return data as SupabasePaymentRow;
}

export async function refundSupabasePayment(paymentId: string, reason: string): Promise<SupabasePaymentRow> {
  const client = requireClient();
  const { data, error } = await client.rpc('refund_payment_atomic', {
    p_payment_id: paymentId,
    p_reason: reason,
  });
  if (error) throw error;
  return data as SupabasePaymentRow;
}

export async function uploadPaymentReceiptToSupabase(
  userId: string,
  poolId: string,
  paymentId: string,
  file: File,
  sha256Hash: string,
) {
  const client = requireClient();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `${userId}/${poolId}/${paymentId}_${safeName}`;

  const { error: uploadError } = await client.storage
    .from('payment-receipts')
    .upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });
  if (uploadError) throw uploadError;

  const { data, error: dbError } = await client
    .from('payment_receipts')
    .insert({
      payment_id: paymentId,
      user_id: userId,
      pool_id: poolId,
      bucket_id: 'payment-receipts',
      storage_path: storagePath,
      file_name: safeName,
      mime_type: file.type,
      size_bytes: file.size,
      sha256_hash: sha256Hash,
    })
    .select()
    .single();
  if (dbError) throw dbError;
  return data;
}

export async function getSignedReceiptUrl(storagePath: string, expiresInSeconds = 120): Promise<string> {
  const client = requireClient();
  const { data, error } = await client.storage
    .from('payment-receipts')
    .createSignedUrl(storagePath, expiresInSeconds);
  if (error) throw error;
  return data.signedUrl;
}
