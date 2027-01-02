export type Stage = 'active' | 'warn_7d' | 'warn_3d' | 'blocked';
export type Isolation = 'siloed' | 'shared';
export type Plan = 'basic' | 'standard' | 'premium';
export type PayMethod = 'cash' | 'bank_transfer' | 'card' | 'other';

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  site_type: string;
  domain: string | null;
  owner_email: string | null;
  owner_phone: string | null;
  notes: string | null;
  isolation: Isolation;
  stage: Stage;
  project_status: 'running' | 'paused';
  storage_bucket: string | null;
  project_ref: string | null;
  project_url: string | null;
  repo_url: string | null;
  provider: string | null;
  api_endpoint: string | null;
  cdn_url: string | null;
  deploy_type: 'pages' | 'worker';
  deploy_project: string | null;
  deploy_url: string | null;
  deploy_status: 'live' | 'stopped';
  deploy_last_good_id: string | null;
  maintenance_restore_at?: string | null;
  created_at: string;
  updated_at: string;
  subscriptions?: Subscription | Subscription[] | null;
}

export interface Subscription {
  id: string;
  tenant_id: string;
  plan: Plan;
  status: 'active' | 'blocked' | 'paused';
  current_period_start: string;
  current_period_end: string;
  created_at: string;
  updated_at: string;
}

export interface PaymentTx {
  id: string;
  tenant_id: string;
  amount: number;
  currency: string;
  method: PayMethod;
  paid_at: string;
  proof_path: string | null;
  proof_name: string | null;
  notes: string | null;
  created_at: string;
  tenants?: { name: string; slug: string } | null;
}

export interface CentralEvent {
  id: string;
  tenant_id: string | null;
  type: string;
  message: string;
  details: Record<string, unknown>;
  created_at: string;
  tenants?: { name: string; slug: string } | null;
}

export function subOf(t: Tenant): Subscription | null {
  if (!t.subscriptions) return null;
  return Array.isArray(t.subscriptions) ? (t.subscriptions[0] ?? null) : t.subscriptions;
}

export const stageLabels: Record<Stage, string> = {
  active: 'فعّال',
  warn_7d: 'ينتهي خلال ٧ أيام',
  warn_3d: 'ينتهي خلال ٣ أيام',
  blocked: 'موقوف لعدم التجديد',
};

/** حالة الاشتراك (subscriptions.status) — تسميات احترافية موحّدة. */
export const subStatusLabels: Record<string, string> = {
  active: 'فعّال',
  blocked: 'موقوف',
  paused: 'متوقف مؤقتاً',
  past_due: 'متأخر عن السداد',
  canceled: 'ملغي',
  trialing: 'تجريبي',
};

export const planLabels: Record<Plan, string> = {
  basic: 'أساسية',
  standard: 'معيارية',
  premium: 'مميزة',
};

export const methodLabels: Record<PayMethod, string> = {
  cash: 'نقداً',
  bank_transfer: 'تحويل بنكي',
  card: 'بطاقة',
  other: 'أخرى',
};

export const siteTypeLabels: Record<string, string> = {
  restaurant: 'مطعم / كافيه',
  store: 'متجر',
  website: 'موقع',
  other: 'أخرى',
};
