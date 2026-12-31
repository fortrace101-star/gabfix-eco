import type { Database } from '@/lib/database.types';
import { formatMoney, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { ReceiptDocument } from '@/lib/receipt';

export type LaundryStage = Database['public']['Enums']['laundry_status'];

export const LAUNDRY_STAGES: LaundryStage[] = [
  'received',
  'washing',
  'drying',
  'ready',
  'delivered',
];

export const STAGE_LABELS: Record<LaundryStage, string> = {
  received: 'Received',
  washing: 'Washing',
  drying: 'Drying',
  ready: 'Ready',
  delivered: 'Delivered',
};

export function nextStage(stage: LaundryStage): LaundryStage | null {
  const index = LAUNDRY_STAGES.indexOf(stage);
  return index >= 0 && index < LAUNDRY_STAGES.length - 1 ? LAUNDRY_STAGES[index + 1] : null;
}

export type LaundryOrderSummary =
  Database['public']['Views']['laundry_order_summary']['Row'];

export type LaundryLineInput = {
  description: string;
  quantity: number;
  unit: 'item' | 'kg';
  unit_price: number;
};

export type LaundryOrderLine = {
  id: string;
  order_id: string;
  description: string;
  quantity: number;
  unit: 'item' | 'kg';
  unit_price: number;
  amount: number;
  position: number;
};

export type LaundryPayment = {
  id: string;
  amount: number;
  method: Database['public']['Enums']['payment_method'];
  status: Database['public']['Enums']['payment_status'];
  paid_at: string | null;
  created_at: string;
};

export type LaundryEvent = {
  id: string;
  status: LaundryStage;
  note: string | null;
  created_at: string;
};

export type LaundryOrder = Database['public']['Tables']['laundry_orders']['Row'];

export type LaundryOrderDetail = {
  order: LaundryOrder;
  summary: LaundryOrderSummary;
  lines: LaundryOrderLine[];
  payments: LaundryPayment[];
  events: LaundryEvent[];
};

export type LaundryOrderInput = {
  id?: string;
  customerId?: string | null;
  walkInName?: string | null;
  walkInPhone?: string | null;
  notes?: string | null;
  promisedAt?: string | null;
  weightKg?: number | null;
  pieceCount?: number | null;
  /** App orders send null: their lines come from the booking and cannot be rewritten here. */
  lines?: LaundryLineInput[] | null;
};

export type LaundryResult = {
  id: string;
  reference: string;
  total: number;
  paid: number;
  balance: number;
  status?: LaundryStage;
};

export type PriceItem = Database['public']['Tables']['laundry_price_list']['Row'];

export type Machine = Database['public']['Tables']['equipment']['Row'];

export type MachineLog = Database['public']['Tables']['machine_logs']['Row'];

async function fail(error: { message: string } | null): Promise<never> {
  throw new Error(error?.message ?? 'Something went wrong');
}

export async function fetchLaundryOrders(): Promise<LaundryOrderSummary[]> {
  const { data, error } = await supabase
    .from('laundry_order_summary')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) return fail(error);
  return (data ?? []) as LaundryOrderSummary[];
}

export async function fetchLaundryOrder(id: string): Promise<LaundryOrderDetail> {
  const [order, summary, lines, payments, events] = await Promise.all([
    supabase.from('laundry_orders').select('*').eq('id', id).single(),
    supabase.from('laundry_order_summary').select('*').eq('id', id).single(),
    supabase
      .from('laundry_order_lines')
      .select('*')
      .eq('order_id', id)
      .order('position', { ascending: true }),
    supabase
      .from('payments')
      .select('id, amount, method, status, paid_at, created_at')
      .eq('laundry_order_id', id)
      .order('created_at', { ascending: true }),
    supabase
      .from('laundry_order_events')
      .select('id, status, note, created_at')
      .eq('order_id', id)
      .order('created_at', { ascending: true }),
  ]);

  const firstError = order.error ?? summary.error ?? lines.error ?? payments.error ?? events.error;
  if (firstError) return fail(firstError);

  return {
    order: order.data as LaundryOrder,
    summary: summary.data as LaundryOrderSummary,
    lines: (lines.data ?? []) as LaundryOrderLine[],
    payments: (payments.data ?? []) as LaundryPayment[],
    events: (events.data ?? []) as LaundryEvent[],
  };
}

export async function createLaundryOrder(input: LaundryOrderInput): Promise<LaundryResult> {
  const { data, error } = await supabase.rpc('laundry_create_order', {
    p_walk_in_name: input.walkInName ?? undefined,
    p_walk_in_phone: input.walkInPhone ?? undefined,
    p_notes: input.notes ?? undefined,
    p_promised_at: input.promisedAt ?? undefined,
    p_weight_kg: input.weightKg ?? undefined,
    p_piece_count: input.pieceCount ?? undefined,
    p_lines: (input.lines ?? []) as unknown as Database['public']['Functions']['laundry_create_order']['Args']['p_lines'],
  });

  if (error) return fail(error);
  return data as unknown as LaundryResult;
}

export async function updateLaundryOrder(input: LaundryOrderInput): Promise<LaundryResult> {
  if (!input.id) throw new Error('Missing laundry order');
  const { data, error } = await supabase.rpc('laundry_update_order', {
    p_order: input.id,
    p_customer_id: input.customerId ?? undefined,
    p_walk_in_name: input.walkInName ?? undefined,
    p_walk_in_phone: input.walkInPhone ?? undefined,
    p_notes: input.notes ?? undefined,
    p_promised_at: input.promisedAt ?? undefined,
    p_weight_kg: input.weightKg ?? undefined,
    p_piece_count: input.pieceCount ?? undefined,
    p_lines: (input.lines ?? null) as unknown as Database['public']['Functions']['laundry_update_order']['Args']['p_lines'],
  });

  if (error) return fail(error);
  return data as unknown as LaundryResult;
}

export async function setLaundryStage(
  orderId: string,
  stage: LaundryStage,
  note?: string,
): Promise<LaundryResult> {
  const { data, error } = await supabase.rpc('laundry_set_stage', {
    p_order: orderId,
    p_status: stage,
    p_note: note?.trim() || undefined,
  });

  if (error) return fail(error);
  return data as unknown as LaundryResult;
}

export async function recordLaundryPayment(
  orderId: string,
  amount: number,
  method: 'cash' | 'app',
  note?: string,
): Promise<LaundryResult> {
  const { data, error } = await supabase.rpc('laundry_record_payment', {
    p_order: orderId,
    p_amount: amount,
    p_method: method,
    p_note: note?.trim() || undefined,
  });

  if (error) return fail(error);
  return data as unknown as LaundryResult;
}

export async function markReadyNotified(orderId: string): Promise<void> {
  const { error } = await supabase.rpc('laundry_mark_ready_notified', { p_order: orderId });
  if (error) return fail(error);
}

export type LaundryTicket = {
  shop: { name: string; phone: string };
  reference: string;
  customer_name: string;
  customer_phone: string | null;
  created_at: string;
  promised_at: string | null;
  notes: string | null;
  status: LaundryStage;
  lines: (LaundryLineInput & { amount: number })[];
  total: number;
  paid: number;
  balance: number;
  part_paid: boolean;
};

export async function fetchLaundryTicket(orderId: string): Promise<LaundryTicket> {
  const { data, error } = await supabase.rpc('laundry_ticket', { p_order: orderId });
  if (error) return fail(error);
  return data as unknown as LaundryTicket;
}

/** Maps the server ticket payload onto the shared receipt renderer. */
export function laundryReceiptDocument(ticket: LaundryTicket): ReceiptDocument {
  const issued = new Date(ticket.created_at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const promised = ticket.promised_at
    ? new Date(ticket.promised_at).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Not set';

  return {
    kind: 'Laundry ticket',
    businessName: 'Gabfix Laundry',
    businessLine: `${ticket.shop.name} · ${ticket.shop.phone}`,
    status: STAGE_LABELS[ticket.status],
    reference: ticket.reference,
    issuedLabel: issued,
    meta: [
      { label: 'Customer', value: ticket.customer_name },
      { label: 'Phone', value: ticket.customer_phone || '—' },
      { label: 'Promised', value: promised },
      { label: 'Collected', value: issued },
    ],
    lines: ticket.lines.map((line) => ({
      label: line.description,
      detail: `${line.quantity} ${line.unit === 'kg' ? 'kg' : '×'} · ${formatMoney(line.unit_price)}`,
      value: formatMoney(line.amount ?? line.quantity * line.unit_price),
    })),
    totals: [
      { label: 'Total', value: formatMoney(ticket.total) },
      { label: 'Paid', value: formatMoney(ticket.paid) },
      { label: ticket.part_paid ? 'Balance (part paid)' : 'Balance', value: formatMoney(ticket.balance), emphasis: true },
    ],
    note: ticket.notes || undefined,
    footer: [
      'Keep this ticket to collect your laundry. Bring it with you or quote the reference.',
      'Laundry is priced per item or per kilogram as shown; no VAT is charged on this ticket.',
    ],
  };
}

/** Ready message the operator sends manually; nothing is delivered automatically. */
export function readyMessage(ticket: LaundryTicket): string {
  const balance =
    ticket.balance > 0
      ? ` Balance outstanding: ${formatMoney(ticket.balance)}.`
      : ' Fully paid.';
  return `Hello ${ticket.customer_name}, your laundry ${ticket.reference} is ready for collection at ${ticket.shop.name}.${balance} We are open 08:00–19:00.`;
}

export function whatsappLink(phone: string | null, message: string): string {
  const digits = (phone ?? '').replace(/[^0-9]/g, '');
  const international = digits.startsWith('256')
    ? digits
    : digits.startsWith('0')
      ? `256${digits.slice(1)}`
      : digits;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}

export function smsLink(phone: string | null, message: string): string {
  return `sms:${phone ?? ''}?body=${encodeURIComponent(message)}`;
}

// Price list ------------------------------------------------------------------

export async function fetchPriceList(): Promise<PriceItem[]> {
  const { data, error } = await supabase
    .from('laundry_price_list')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) return fail(error);
  return data ?? [];
}

export async function savePriceItem(item: {
  id?: string;
  name: string;
  unit: 'item' | 'kg';
  unit_price: number;
  active: boolean;
  sort_order: number;
}): Promise<void> {
  const payload = {
    name: item.name.trim(),
    unit: item.unit,
    unit_price: item.unit_price,
    active: item.active,
    sort_order: item.sort_order,
  };

  const { error } = item.id
    ? await supabase.from('laundry_price_list').update(payload).eq('id', item.id)
    : await supabase.from('laundry_price_list').insert(payload);

  if (error) return fail(error);
}

export async function deletePriceItem(id: string): Promise<void> {
  const { error } = await supabase.from('laundry_price_list').delete().eq('id', id);
  if (error) return fail(error);
}

// Machines --------------------------------------------------------------------

export async function fetchMachines(): Promise<Machine[]> {
  const { data, error } = await supabase
    .from('equipment')
    .select('*')
    .order('name', { ascending: true });

  if (error) return fail(error);
  return data ?? [];
}

export async function fetchOpenMachineLogs(): Promise<MachineLog[]> {
  const { data, error } = await supabase
    .from('machine_logs')
    .select('*')
    .is('ended_at', null)
    .order('started_at', { ascending: false });

  if (error) return fail(error);
  return data ?? [];
}

export async function startMachine(
  equipmentId: string,
  operatorId: string,
  orderId?: string | null,
): Promise<void> {
  const { error: logError } = await supabase.from('machine_logs').insert({
    equipment_id: equipmentId,
    operator_id: operatorId,
    laundry_order_id: orderId || null,
    action: 'start',
  });
  if (logError) return fail(logError);

  const { error } = await supabase
    .from('equipment')
    .update({ status: 'in_use' })
    .eq('id', equipmentId);
  if (error) return fail(error);
}

export async function stopMachine(equipmentId: string, logId: string): Promise<void> {
  const { error: logError } = await supabase
    .from('machine_logs')
    .update({ ended_at: new Date().toISOString() })
    .eq('id', logId);
  if (logError) return fail(logError);

  const { error } = await supabase
    .from('equipment')
    .update({ status: 'available' })
    .eq('id', equipmentId);
  if (error) return fail(error);
}

export async function createMachine(name: string, type: string | null): Promise<void> {
  const { error } = await supabase.from('equipment').insert({
    name: name.trim(),
    type: type?.trim() || null,
  });
  if (error) return fail(error);
}

export type ShopTakings = { total: number; count: number };

/** Shop cash today, kept separate from contract-job cash and commission. */
export async function fetchShopTakings(): Promise<ShopTakings> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const { data, error } = await supabase
    .from('payments')
    .select('amount')
    .not('laundry_order_id', 'is', null)
    .eq('status', 'paid')
    .gte('paid_at', start.toISOString());

  if (error) return fail(error);
  const rows = data ?? [];
  return {
    total: rows.reduce((sum, row) => sum + Number(row.amount), 0),
    count: rows.length,
  };
}

export function serviceDue(machine: Machine): boolean {
  if (!machine.last_service_date) return false;
  const last = new Date(machine.last_service_date).getTime();
  return Date.now() - last > 90 * 24 * 60 * 60 * 1000;
}

/** Compact promised label used in lists; follows the same Today/Tomorrow rhythm. */
export function promisedLabel(iso: string | null): string {
  if (!iso) return 'No promised time';
  const date = new Date(iso);
  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const isTomorrow =
    date.getFullYear() === tomorrow.getFullYear() &&
    date.getMonth() === tomorrow.getMonth() &&
    date.getDate() === tomorrow.getDate();

  if (sameDay) return `Today ${formatTime(iso)}`;
  if (isTomorrow) return `Tomorrow ${formatTime(iso)}`;
  return `${date.getDate()}/${date.getMonth() + 1} ${formatTime(iso)}`;
}
