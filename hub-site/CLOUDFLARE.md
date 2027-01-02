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

## إيقاف/استعادة واجهة الزبون (Cloudflare Pages)

لكل زبون يُسجَّل بحقول النشر: `deploy_type` (`pages` افتراضياً)، واسم مشروع
Cloudflare Pages (`deploy_project`)، ورابط الموقع (`deploy_url`). من ملف الزبون
يمكن إيقاف الواجهة (صفحة «موقوف مؤقتاً» مكان النشر + تعطيل النشر التلقائي من Git
حتى لا يعيد الدفع إحياء الموقع) واستعادتها (Rollback لآخر نشر ناجح) — دون لمس
داتابيس الزبون. هذا المسار مدعوم لمشاريع **Pages** حالياً.

يحتاج متغيرات سيرفر على Worker الهب بمكانها الصحيح حصراً:

- **Settings ← Runtime variables and secrets (تبويب Production)** — وليس قسم Build:
  - `CLOUDFLARE_API_TOKEN` — توكن مخصص من Cloudflare (`My Profile ← API Tokens`)
    بصلاحية **Account · Cloudflare Pages · Edit** شاملاً حسابك، ويُخزَّن كنوع
    **Secret**. قيمته تبقى باللوحة فقط — لا تُكتب بأي ملف ريبو ولا تُصوَّر.
  - `CLOUDFLARE_ACCOUNT_ID` — معرّف حسابك كمتغير عادي. وهو أيضاً مُعرَّف بملف
    `wrangler.jsonc` ضمن `vars` (رقم حساب غير سري) مع `"keep_vars": true` حتى لا
    تمسحه نشرُات Wrangler القادمة من Git.
- ممنوع وضع أيٍّ من الاسمين بقسم **Build variables and secrets**: ذاك القسم
  لمتغيرات البناء فقط (`NEXT_PUBLIC_*`)، ووجود `CLOUDFLARE_API_TOKEN` هناك يجعل
  خطوة النشر تستخدم توكن Pages بدل توكن البناء التلقائي فتفشل.

بدونها يرد زر إيقاف الواجهة برسالة تعذّر آمنة (503) ولا يتغيّر شيء، ومؤشر
الجاهزية بلوحة الأتمتة يوضح الحالة. بعد إضافة المتغيرات أعد نشر Worker الهب
حتى يلتقطها (`/api/project` يعرض `cloudflareReady`).

## الإيقاف التلقائي المجدول عند انتهاء الاشتراك

- من لوحة القيادة (بطاقة الأتمتة): فعّل «الإيقاف التلقائي» وحدد فترة السماح بالأيام
  (كم يوماً بعد انتهاء الاشتراك يُنتظر قبل الإيقاف). تاريخ الانتهاء نفسه يُضبط من
  ملف كل زبون (نهاية الفترة الحالية بتبويب تعديل البيانات).
- التهيئة مرة واحدة:
  1. Worker الهب ← Settings ← Runtime variables and secrets (Production): أضف
     كـ Secrets ‏`SUPABASE_SERVICE_ROLE_KEY` (من Supabase Hub ← Settings ← API ←
     service_role) و`HUB_CRON_SECRET` (قيمة عشوائية طويلة تختارها أنت). اضغط Deploy.
  2. GitHub ← الريبو ← Settings ← Secrets and variables ← Actions: أضف Secret
     بنفس الاسم `HUB_CRON_SECRET` وبنفس القيمة.
  3. المجدول `.github/workflows/scheduled-auto-pause.yml` (بجذر الريبو) يشتغل
     يومياً 00:00 UTC (= 03:00 بتوقيت بغداد) ويستدعي `auto_pause_due`: دورة فوترة
     ثم إيقاف واجهات Pages التي انتهى اشتراكها وتجاوزت فترة السماح (+ إيقاف داتابيس
     المشاريع المعزولة إن توفر `SUPABASE_ACCESS_TOKEN`). يمكن تشغيله يدوياً من
     تبويب Actions أو من زر «فحص الإيقاف الآن» بلوحة القيادة.
- كل تشغيل يُسجَّل بسجل الأحداث (`auto_pause_run`) بتفاصيل كاملة: الفاحص، فترة
  السماح، من أُوقف ومن فشل.
- صفحة التوقف المنشورة للزبون نصها: «تم الإيقاف لأغراض الصيانة».

## استكشاف أخطاء بناء Workers Builds

إذا فشل البناء بمرحلة **Initializing** خلال ثوانٍ (نقطة حمراء متكررة) والكود
سليم محلياً، فالمشكلة بالتوكن لا بالبناء. السجل غالباً يكتب:

> `Build failed: Your build is configured with a build token that belongs to a
> user who has left your organization...`

الحل المجرب (2027-01-02):

1. **Settings ← Builds ← API token:** لا تنشئ توكناً يدوياً من صفحة API Tokens،
   بل امسح الحالي واختر **Create new token** من القائمة نفسها — كلودفلير يولّد
   توكناً بصلاحيات البناء الصحيحة تلقائياً.
2. إذا بقي الخطأ نفسه حتى مع التوكن الجديد: **افصل الربط وأعد ربطه**
   (Disconnect ← Connect GitHub) لأن ربط البناء القديم نفسه مربوط بالمستخدم المغادر.
   عند إعادة الربط عبّئ: Repository = `Wahaa`، الفرع `main`،
   Path = `hub-site`، Build = `npm run cf:build`، Deploy = `npm run cf:deploy`،
   وأضف متغيري البناء `NEXT_PUBLIC_SUPABASE_URL` و
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
3. **Deployments ← Retry build** — النجاح يظهر بنقطة خضراء.

ملاحظة: توكن البناء (Workers Builds) مختلف عن `CLOUDFLARE_API_TOKEN` أعلاه —
الأول للنشر فقط، والثاني وقت تشغيل الهب لإيقاف واجهات الزبائن.
