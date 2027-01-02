export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { dateStyle: 'medium' }).format(new Date(iso));
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('ar-IQ-u-nu-latn', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** مبالغ بالدينار العراقي */
export function fmtIQD(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return '0 د.ع';
  return `${new Intl.NumberFormat('en-US').format(amount)} د.ع`;
}

export function daysLeft(iso: string | null | undefined): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

export function addMonths(base: Date, months: number): Date {
  const d = new Date(base);
  d.setMonth(d.getMonth() + months);
  return d;
}

export function monthStartISO(): string {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
}

/** مبلغ مختصر للجارتات: ١٢ ألف / ١.٥ مليون د.ع */
export function fmtCompactIQD(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return '0';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) {
    const v = amount / 1_000_000;
    return `${Number(v.toFixed(1))} مليون`;
  }
  if (abs >= 1_000) {
    const v = amount / 1_000;
    return `${Number(v.toFixed(v >= 100 ? 0 : 1))} ألف`;
  }
  return `${Math.round(amount)}`;
}

export interface MonthBucket {
  key: string;
  label: string;
  title: string;
  value: number;
  count: number;
}

/** تجميع مبالغ آخر N شهر حسب تاريخ الدفعة — لعرض أعمدة الجارت الشهري */
export function revenueByMonth(
  rows: { amount?: number | null; paid_at?: string | null }[],
  months = 6,
): MonthBucket[] {
  const now = new Date();
  const buckets: MonthBucket[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key,
      label: new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { month: 'short' }).format(d),
      title: new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { month: 'long', year: 'numeric' }).format(d),
      value: 0,
      count: 0,
    });
  }
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  for (const r of rows) {
    if (!r.paid_at) continue;
    const d = new Date(r.paid_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const b = byKey.get(key);
    if (!b) continue;
    b.value += Number(r.amount ?? 0);
    b.count += 1;
  }
  return buckets;
}

export interface DayBucket {
  key: string;
  label: string;
  title: string;
  value: number;
}

/** عدّ عناصر آخر N يوم حسب تاريخ زمني — لجارت حركة الأحداث */
export function countByLastDays(
  rows: { created_at?: string | null }[],
  days = 7,
): DayBucket[] {
  const now = new Date();
  const buckets: DayBucket[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    buckets.push({
      key,
      label: new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { weekday: 'short' }).format(d),
      title: new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }).format(d),
      value: 0,
    });
  }
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  for (const r of rows) {
    if (!r.created_at) continue;
    const d = new Date(r.created_at);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const b = byKey.get(key);
    if (b) b.value += 1;
  }
  return buckets;
}

/* تحويل الكلمات العربية الشائعة بمجال الزبائن إلى مقابل إنجليزي معروف */
const SLUG_WORDS: Record<string, string> = {
  مطعم: 'matam',
  مطاعم: 'mataem',
  كافيه: 'cafe',
  مقهى: 'maqha',
  كوفي: 'coffee',
  صيدلية: 'saydalia',
  صيدليه: 'saydalia',
  مخبز: 'makhbaz',
  حلويات: 'halawiyat',
  متجر: 'matjar',
  سوق: 'souq',
  محل: 'mahal',
  صالون: 'salon',
  عيادة: 'eyada',
  عياده: 'eyada',
  مكتبة: 'maktaba',
  مكتب: 'maktab',
  فندق: 'funduq',
  سوبرماركت: 'supermarket',
  ماركت: 'market',
  بيتزا: 'pizza',
  مشويات: 'mashwiyat',
  عصائر: 'asayer',
  ملابس: 'malabis',
  هواتف: 'hawatif',
  اتصالات: 'itisalat',
  تأجير: 'rent',
  سيارات: 'cars',
  بغداد: 'baghdad',
  نور: 'nur',
  خير: 'khair',
  نجاح: 'najah',
  سلام: 'salam',
  حياة: 'hayat',
  رحمن: 'rahman',
  تنور: 'tannur',
  نادي: 'nadi',
  مركز: 'center',
  شركة: 'company',
  مؤسسة: 'foundation',
};

/* تفكيك الحروف العربية إلى مقابل لاتيني (بديل عند غياب الكلمة بالقاموس أعلاه) */
const SLUG_LETTERS: Record<string, string> = {
  ا: 'a', أ: 'a', إ: 'e', آ: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h',
  خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd',
  ط: 't', ظ: 'th', ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm',
  ن: 'n', ه: 'h', و: 'w', ي: 'y', ة: 'a', ى: 'a', ؤ: 'w', ئ: 'y', ء: '',
};

/**
 * توليد رابط (slug) من الاسم — يدعم العربية والإنجليزية معاً.
 * مثال: «مطعم لالا» ← matam-lala، «صيدلية النور» ← saydalia-nur
 */
export function slugify(input: string): string {
  if (!input) return '';
  const lookup = (w: string) =>
    SLUG_WORDS[w] ?? SLUG_WORDS[w.replace(/ة/g, 'ه')] ?? SLUG_WORDS[w.replace(/ه$/, 'ة')];

  const parts = input
    .trim()
    .split(/\s+/)
    .map((raw) => {
      const clean = raw.replace(/[^\p{L}\p{N}]+/gu, '');
      if (!clean) return '';
      const hit = lookup(clean);
      if (hit) return hit;
      // تجريد «ال» التعريف من بداية الكلمة الطويلة لتحسين القراءة (النور ← nur)
      const stripped = clean.startsWith('ال') && clean.length > 3 ? clean.slice(2) : clean;
      const strippedHit = lookup(stripped);
      if (strippedHit) return strippedHit;
      let out = '';
      for (const ch of stripped) {
        if (SLUG_LETTERS[ch] !== undefined) out += SLUG_LETTERS[ch];
        else if (/[a-z0-9]/i.test(ch)) out += ch.toLowerCase();
        // أي حرف آخر (تشكيل، رموز، لغات أخرى) يُتجاهل
      }
      return out;
    })
    .filter(Boolean);

  return parts
    .join('-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}
