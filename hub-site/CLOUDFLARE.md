# نشر منصة واحة على Cloudflare (Workers + OpenNext)

المشروع `hub-site` تطبيق Next.js كامل (صفحات ديناميكية + راوت سيرفر `/api/project`)،
فالنشر الصحيح على Cloudflare هو **Workers عبر OpenNext** — وليس Pages الثابت
(Pages بـ preset `Next.js (Static HTML Export)` يحتاج `output: 'export'` ولا يدعم راوتات السيرفر).

## من لوحة Cloudflare

1. تجاهل/احذف محاولة مشروع **Pages** السابقة (ما راح تنجح مع هذا الكود).
2. **Workers & Pages ← Create application ← Workers** ← اربط مستودع GitHub ‏`Hussein911911/Wahaa`.
3. إعدادات البناء (Build settings):
   - **Production branch:** `main`
   - **Root directory:** `hub-site`
   - **Build command:** `npm run cf:build`
   - **Deploy command:** `npm run cf:deploy`
   - إذا عبّت اللوحة أوامر تلقائياً بصيغة `opennextjs-cloudflare build/deploy` فهذا صحيح أيضاً.
4. **Environment variables** (Production — تُحقن وقت البناء لأنها `NEXT_PUBLIC_`):
   - `NEXT_PUBLIC_SUPABASE_URL=https://iddaitjxambjxifuaqxs.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…` (مفتاح `hub_console_pub` من مرحلة B)
5. دوس **Save and Deploy** وانتظر اكتمال البناء (~دقائق)، ثم افتح رابط `*.workers.dev` الناتج.

## بعد أول نشر ناجح

- أرسل رابط `*.workers.dev` حتى يُضاف إلى Supabase Auth (`uri_allow_list`):
  `https://<worker>.<account>.workers.dev/**` — التسجيل بالإيميل/الباسورد يشتغل مباشرة أصلاً.
- توكن إدارة المشاريع (`SUPABASE_ACCESS_TOKEN`) يُضاف لاحقاً كـ **Secret** بمتغيرات الـ Worker
  (مرحلة F) — لا تضعه بأي متغير يبدي بـ `NEXT_PUBLIC_` ولا بأي ملف كود.

## من الطرفية (بديل)

```bash
cd hub-site
npm install
npm run cf:build     # يبني .open-next (worker + assets)
npm run cf:preview   # معاينة محلية للبناء
npm run cf:deploy    # نشر على Cloudflare (بعد wrangler login)
```

التطوير المحلي يبقى كما هو: `npm run dev` على `http://localhost:3005`.
