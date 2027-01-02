import { supabase, accessToken } from './supabase';
import type { Tenant } from './types';

/** إيقاف / إعادة تفعيل اشتراك: مرحلة + حالة الاشتراك + حدث مركزي. */
export async function setTenantBlocked(tenant: Tenant, blocked: boolean): Promise<void> {
  const db = supabase();
  const { error: tErr } = await db
    .from('tenants')
    .update({ stage: blocked ? 'blocked' : 'active' })
    .eq('id', tenant.id);
  if (tErr) throw tErr;

  const { error: sErr } = await db
    .from('subscriptions')
    .update({ status: blocked ? 'blocked' : 'active' })
    .eq('tenant_id', tenant.id);
  if (sErr) throw sErr;

  const { error: eErr } = await db.from('central_events').insert({
    tenant_id: tenant.id,
    type: blocked ? 'blocked' : 'unblocked',
    message: blocked
      ? `تم إيقاف اشتراك الزبون ${tenant.name} (${tenant.slug}) يدوياً من اللوحة`
      : `تم إعادة تفعيل اشتراك الزبون ${tenant.name} (${tenant.slug}) يدوياً من اللوحة`,
    details: { slug: tenant.slug, manual: true },
  });
  if (eErr) throw eErr;
}

export interface CfProjectOption {
  name: string;
  url: string;
  subdomain?: string;
  productionBranch?: string;
  repoName?: string;
  latestStatus?: string;
  latestAt?: string;
}

export interface ProjectApiResult {
  ok: boolean;
  error?: string;
  paused?: string[];
  stopped?: string[];
  failed?: { slug?: string; error?: string }[];
  count?: number;
  disabled?: boolean;
  graceDays?: number;
  due?: number;
  checked?: number;
  billingWarning?: string;
  restored?: string[];
  summary?: { blocked_now: number; suspended_now: number };
  restoreWarning?: string;
  cloudflareReady?: boolean;
  hasToken?: boolean;
  hasAccountId?: boolean;
  accountId?: string;
  tokenSource?: string | null;
  projects?: CfProjectOption[];
  projectsCount?: number;
}

/** استدعاء /api/project (التوكن يُقرأ في السيرفر فقط). */
export async function callProjectApi(body: Record<string, unknown>): Promise<ProjectApiResult> {
  const token = await accessToken();
  const res = await fetch('/api/project', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({ ok: false, error: 'رد غير متوقع من السيرفر' }))) as ProjectApiResult;
  if (!res.ok && data.ok === undefined) data.ok = false;
  return data;
}

/** فتح إيصال عبر Signed URL (إدارة فقط عبر RLS، صلاحية قصيرة). */
export async function openProof(proofPath: string): Promise<void> {
  const { data, error } = await supabase().storage
    .from('payment-proofs')
    .createSignedUrl(proofPath, 60);
  if (error) throw error;
  if (data.signedUrl) window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
}
