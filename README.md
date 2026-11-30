# هضبة — @KFUMP26_BOT

البوت شغال على Telegram Serverless (التطبيق `app8822574361`). هذا الريبو نسخة مطابقة للي على السيرفر.

- `tgcloud/` كود البوت (handlers, lib, schema)
- `public/` ملفات الـ Mini App (صفحة الشرح والصور)
- `tgcloud.jsonc` إعدادات المشروع

## الأوامر

```sh
npm install
npx tgcloud login     # مرة وحدة: مفتاح CLI Access من BotFather
npm run status        # وش تغير محلياً مقارنة بالسيرفر
npm run check         # يتأكد إن كل الملفات سليمة
npm run deploy        # فحص ثم نشر التحديث
npm run pull          # سحب آخر نسخة من السيرفر
npm run webhook       # حالة الـ webhook
```

بعد أي تعديل على `tgcloud/schema.js` شغل `npx tgcloud migrate`.
