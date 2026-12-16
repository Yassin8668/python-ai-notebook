# Python AI Notebook — AI Engineering از صفر

اپ لینوکسی مسیر کامل AI Engineering یاس از صفر: فاز پایتون (۴ ماژول / ۲۸ درس) + ۱۷ بخش roadmap.sh، مجموع ۲۱ ماژول / ۸۱ درس با منبع رایگان برای هر درس و تیک پیشرفت، نوت‌بوک شبیه Jupyter (سلول کد پایتون + سلول نوت مارک‌داون)، ذخیره به فرمت `.ipynb`، پوش با یک دکمه و آپدیت خودکار از GitHub Releases.

## نصب روی Arch

1. ریپو رو کلون کن (نوت‌بوک‌ها و پیشرفتت همین‌جا ذخیره و پوش می‌شن):

   ```bash
   git clone git@github.com:Yassin8668/python-ai-notebook.git ~/python-ai-notebook
   ```

2. از بخش Releases همین ریپو فایل `Python-AI-Notebook-*.AppImage` رو دانلود کن:

   ```bash
   chmod +x Python-AI-Notebook-*.AppImage
   ./Python-AI-Notebook-*.AppImage
   ```

   پیش‌نیاز اجرا: `python3` روی سیستم (برای سلول‌های کد). روی Arch هست.

## آپدیت

اپ موقع باز شدن خودش از GitHub Releases نسخه‌ی جدید رو چک و دانلود می‌کنه؛ دکمه‌ی «بررسی آپدیت» هم دستی چک می‌کنه. آپدیت با بستن و باز کردن اپ نصب می‌شه.

## پوش کردن

دکمه‌ی «⬆ پوش کردن» داخل اپ: `notebooks/` و `progress.json` رو add و commit و push می‌کنه (با گیت و SSH خودت). پیام کامیت اختیاریه.

دستی هم می‌شه:

```bash
cd ~/python-ai-notebook
git add notebooks progress.json
git commit -m "notebook update"
git push
```

## توسعه

```bash
npm install
npm start          # اجرا در حالت توسعه
npm run dist       # ساخت AppImage
npm run publish    # ساخت + انتشار روی GitHub Releases (نیاز به GH_TOKEN)
```

نوت‌بوک‌ها در `notebooks/` با فرمت استاندارد `.ipynb` ذخیره می‌شن و در Jupyter هم باز می‌شن.

made by Ghost
