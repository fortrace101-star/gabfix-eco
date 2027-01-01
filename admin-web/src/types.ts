export type PageId =
  | 'overview'
  | 'bookings'
  | 'approvals'
  | 'payments'
  | 'cash'
  | 'customers'
  | 'cleaners'
  | 'catalogue'
  | 'quotes'
  | 'support'
  | 'chat-archive'
  | 'costs'
  | 'services'
  | 'forms'
  | 'promos'
  | 'reports'
  | 'reviews'
  | 'audit'
  | 'settings'
  | 'team';

export type BookingStatus = 'Pending' | 'Confirmed' | 'In progress' | 'Completed' | 'Cancelled';

export type PaymentState = 'Paid' | 'Deposit paid' | 'Balance due' | 'Refunded' | 'Failed';

export type BookingScopeFact = {
  label: string;
  value: string;
};

export type BookingScopeGroup = {
  id: string;
  title: string;
  facts: BookingScopeFact[];
};

export type BookingMedia = {
  id: string;
  kind: 'image' | 'video';
  url?: string;
  label?: string;
  durationSec?: number;
};
export type BookingInstallment = {
  id: string;
  kind: 'Deposit' | 'Balance' | 'Refund' | 'Failed payment';
  amount: number;
  method: 'MTN MoMo' | 'Airtel Money' | 'Visa card' | 'Cash';
  status: 'Received' | 'Pending' | 'Refunded' | 'Failed' | 'Reconciled';
  dateISO: string;
};
export type StageRow = { label: string; value: string; answered: boolean };
export type StageGroup = { id: string; title: string; rows: StageRow[] };
export type BookingStage = {
  no: 1 | 2 | 3 | 4 | 5 | 6;
  title: 'Details' | 'Job scope' | 'Schedule' | 'Address' | 'Summary' | 'Payment';
  groups: StageGroup[];
};

export type Booking = {
  id: string;
  customerId: string;
  customer: string;
  phone: string;
  service: string;
  area: string;
  dateISO: string;
  time: string;
  hours: number;
  /** When the booking was created (ISO). Used to order the list. */
  createdAt?: string;
  cleanerId?: string;
  /** How many technicians the customer booked; the crew cannot be smaller. */
  techniciansNeeded?: number;
  status: BookingStatus;
  payment: PaymentState;
  total: number;
  paid: number;
  /** Deposit, balance and any later payment for this job, oldest first. */
  installments?: BookingInstallment[];
  /** Every payment row for this job, including failed and refunded attempts. */
  paymentHistory?: BookingInstallment[];
  scope?: {
    summary: string;
    groups?: BookingScopeGroup[];
    facts?: BookingScopeFact[];
  };
  /** Every stage of the booking as the customer filled it in, for the drawer (F5). */
  stages?: BookingStage[];
  media?: BookingMedia[];
  /** Everyone on the job, lead first; `cleanerId` stays the lead. */
  crew?: { id: string; name: string; role: 'Lead' | 'Support' }[];
  /** The active inspection for this job, when the desk could not price it blind. */
  inspection?: { status: BookingStatus | string; scheduledAt: string | null };
  /** Trade checklist answers saved by the crew on this job. */
  checklist?: BookingChecklistRow[];
};

export type BookingChecklistRow = {
  label: string;
  value: string;
  kind: string;
  position: number;
  customerVisible: boolean;
};

export type Cleaner = {
  id: string;
  name: string;
  initials: string;
  /** Public URL of the roster photo the customer app shows, when one is set. */
  photoUrl?: string | null;
  phone: string;
  area: string;
  rating: number;
  jobs: number;
  verified: boolean;
  available: boolean;
  languages: string;
  tone: string;
  cashDue: number;
  cashConfirmedOn?: string;
  cashRemitted: boolean;
  cashDispute?: string;
  /** Handed over from the technician app but not yet approved by the desk. */
  pendingHandoverAmount?: number;
  pendingHandoverCount?: number;
};

export type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  area: string;
  segment: 'Residential' | 'Office';
  bookings: number;
  spend: number;
  lastBooking: string;
  status: 'Active' | 'New' | 'At risk';
  /** A walk-in profile without a sign-in cannot read a support chat. */
  hasAppAccount: boolean;
  /** The owner answered an SMS code on this number; only then can it receive recovery. */
  phoneVerified: boolean;
};

export type Payment = {
  id: string;
  bookingId: string;
  customer: string;
  kind: 'Deposit' | 'Balance' | 'Refund' | 'Failed payment';
  method: 'MTN MoMo' | 'Airtel Money' | 'Visa card' | 'Cash';
  amount: number;
  status: 'Received' | 'Pending' | 'Refunded' | 'Failed' | 'Reconciled';
  dateISO: string;
  /** Gateway reference on a pending/declined attempt; absent on settled ledger rows. */
  providerReference?: string;
};

export type CashCollection = {
  id: string;
  cleanerId: string;
  cleaner: string;
  period: string;
  confirmedOn: string;
  amountDue: number;
  remitted: boolean;
  dispute?: string;
  /** Pending handovers stay out of `amountDue` until approved. */
  pendingAmount?: number;
  pendingCount?: number;
};

/** A technician handover waiting for the desk to check the cash. */
export type PendingHandover = {
  id: string;
  cleanerId: string;
  cleaner: string;
  amount: number;
  note?: string;
  recordedOn: string;
  recordedAtISO: string;
};

export type PromoScope = 'all' | 'category' | 'services';

export type Promo = {
  id: string;
  code: string;
  title?: string;
  caption?: string;
  kind: 'percent' | 'fixed';
  value: number;
  uses: number;
  /** Maximum redemptions; 0 means unlimited. */
  limit: number;
  expires: string;
  active: boolean;
  /** Which services the code discounts. */
  scope: PromoScope;
  /** Category slug when `scope` is `category`. */
  serviceCategory?: string;
  /** Service slugs when `scope` is `services`. */
  serviceSlugs?: string[];
  /** Drives the promo carousel on the customer app home screen. */
  showOnDashboard?: boolean;
};

export type RateTier = { minHours: number; rate: number };

export type RateCard = {
  hourlyRates: RateTier[];
  materialsPerHour: number;
  vatRate: number;
  minimumHours: number;
  maximumHours: number;
  addOnMinutes: number;
  frequencyDiscounts: Record<string, number>;
  addOns: Record<string, number>;
};

export type OperationsSettings = {
  supportPhone: string;
  supportWhatsapp: string;
  supportEmail: string;
  supportHours: string;
  cashReminderHours: number;
  autoAssign: boolean;
  notifyUnassigned: boolean;
  notifyFailedPayment: boolean;
};
