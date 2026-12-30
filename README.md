# سيستم البصمة

صفحة ويب لتسجيل الحضور والانصراف. الموظف يصوّر الكود اللي في المكان بكاميرا الموبايل، ويأكد ببصمة موبايله.

- `docs/` الصفحات، وبتتنشر من GitHub Pages على hr.thefandom.co. `index.html` للموظف والمدير، و`kiosk.html` لشاشة المكان. ملفات عادية من غير build، وعنوان السيرفر في `config.js`.
- `supabase/functions/api/` السيرفر (Edge Function اسمها `api`، ومن غير verify_jwt لأنها بتتأكد من الدخول بنفسها).
- `supabase/functions/api/calc.ts` حساب التأخير والخروج والغياب.
- `supabase/migrations/` الداتا بيز.
- `prototype/` النموذج الأول ببيانات وهمية.

## عنوان الصفحة
البصمة مربوطة بعنوان الموقع. العنوان متسجل في جدول `private.config`: المفتاح `rp_id` (الدومين) والمفتاح `origins` (العنوان كامل بـ https). لو العنوان اتغير، كل موظف بيسجل موبايله من جديد.

## الاختبارات
`deno run tests/calc_test.ts` للحساب. و`tests/e2e.js` للدورة كاملة، ومحتاج Postgres محلي على بورت 5544 (بعد `tests/stub.sql` والـ migrations) والسيرفر على بورت 8001.
