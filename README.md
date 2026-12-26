# Vanz Medical System (`vanzmedicalsystem`)

Production-ready **Medical Examination & Compliance Management Web Application** built with **Next.js (App Router, TypeScript, Tailwind CSS)** and **Supabase (Postgres, Auth, Storage, Row Level Security)**.

Designed for **APE Laboratory Results**, **MER (Annual Physical Exam & Pre-Employment Medical Exam)**, and **Chest X-Ray** clinic operations with strict Role-Based Access Control (RBAC) for **Admin**, **Doctor**, and **Encoder** accounts.

---

## Key Features
- **Master Compliance & Bulk Excel Importer (`/uploads`):**
  - Parses legacy `.xls` (BIFF8) and `.xlsx` workbooks (`COMPLIANCE`, `ANNUAL UPDATED FORMAT`, `DOC CAROLINO FORMAT`, `APE MER`, `UPDATED PEME MER 2025`), safely ignoring blank numbered slots (`1`–`500`) and Excel formula errors (`#VALUE!`).
  - Interactive **Match Reconciliation Preview** matches uploaded lab/MER/X-Ray rows to Compliance patients by HMO No., Employee/ID No., or normalized name before committing in 150-row chunks.
- **Role-Based Workspaces & Strict RLS Security:**
  - **Admin (`/dashboard`, `/doctors`, `/users`, `/settings`):** Full KPI tracking, user & role provisioning, Doctor/MedTech signatory management, private digital signature PNG uploads, clinic letterhead & lookup presets, audit logs, and ZIP exports.
  - **Encoder (`/encoder`, `/uploads`):** Upload spreadsheets, encode/edit exams while `pending_qc` or `flagged`, resolve the highlighted **Flagged by Doctors** revision queue, and download single/bulk ZIPs **only** once APE, MER, and Chest X-Ray are all `qc_approved`.
  - **Doctor (`/qc`):** Specialty-scoped review queue (`pathologist`/`medtech` → APE Lab, `radiologist` → Chest X-Ray, `medical_examiner` → APE/PEME MER), preset pickers (`CHEST PA`, `Diags and Recos`, `NORMAL VALUE`), **Approve QC & Attach Signature** (locks record from encoder edits), or **Flag for Revision** with mandatory notes.
- **Pure Node.js PDF & ZIP Release Engine (`/api/exports/**`):**
  - Generates print-ready A4 PDFs (`APE_Lab_Result.pdf`, `MER_Report.pdf`, `XRay_Report.pdf`) stamped server-side with clinic headers, PRC licenses, and private digital signatures, bundled into `{PATIENT_NAME}.zip` or bulk ZIP archives with `RELEASE_MANIFEST.csv` and automatic audit logging.

---

## Tech Stack
- **Frontend & Server:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4)
- **Database, Auth & Storage:** Supabase (`@supabase/supabase-js`, `@supabase/ssr`, Postgres RLS)
- **Excel Parsing:** SheetJS (`xlsx`)
- **PDF & ZIP Generation:** `pdf-lib` + `jszip` (pure Node.js runtime, no Chromium/Puppeteer required)

---

## 1. Supabase Setup
In your **Supabase Dashboard → SQL Editor**, run these two files in order:
1. [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql) — creates all tables, enums, `handle_new_user()` trigger, `SECURITY DEFINER` role/specialty helpers, strict RLS policies, and Storage buckets (`doctor-signatures`, `clinic-assets`, `raw-uploads`).
2. [`supabase/seed.sql`](./supabase/seed.sql) — seeds clinic defaults, reference signatories, 53 lab normal values, Chest PA presets, and 168 Diagnosis/Recommendation presets.

### Bootstrap Your First Admin User
1. Go to **Supabase Dashboard → Authentication → Users → Add user → Create new user** (check **Auto Confirm User**).
2. Run in **SQL Editor** (replace `admin@clinic.com` with your email):
```sql
UPDATE public.profiles
SET role = 'admin', full_name = 'Clinic Administrator', is_active = true
WHERE email = 'admin@clinic.com';

UPDATE auth.users
SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
WHERE email = 'admin@clinic.com';
```

---

## 2. Local Development

1. Copy `.env.local.example` to `.env.local` and fill in your Supabase credentials (**Project Settings → API**):
```env
NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-publishable-or-anon-key>
SUPABASE_SECRET_KEY=<your-secret-or-service-role-key>
```
> **Security Note:** Never commit `.env.local` or expose `SUPABASE_SECRET_KEY` with a `NEXT_PUBLIC_` prefix.

2. Install dependencies and start the dev server:
```bash
npm install
npm run dev
```
3. Open [http://localhost:3000](http://localhost:3000) and sign in with your Admin account.

---

## 3. Easy Production Deployment (Vercel)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnovanmartejares%2Fvanzmedicalsystem&env=NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,SUPABASE_SECRET_KEY&envDescription=Supabase%20project%20URL%2C%20publishable%20key%2C%20and%20server-only%20secret%20key)

Or deploy manually:
1. Go to [vercel.com/new](https://vercel.com/new) and import **`novanmartejares/vanzmedicalsystem`**.
2. Keep the default **Next.js** framework preset (`npm run build`).
3. Add these **Environment Variables** in Vercel Project Settings:
   - `NEXT_PUBLIC_SUPABASE_URL` → your Supabase Project URL
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` → your Supabase Publishable (or Anon) Key
   - `SUPABASE_SECRET_KEY` → your Supabase Secret (or Service Role) Key *(Server-only)*
4. Click **Deploy**.
5. After deployment, open **Supabase Dashboard → Authentication → URL Configuration** and set:
   - **Site URL:** `https://<your-vercel-domain>.vercel.app`
   - **Redirect URLs:** `https://<your-vercel-domain>.vercel.app/**`

---

## 4. Clinic Workflow After Launch
1. **Upload Doctor Signatures (`/doctors`):** Upload transparent PNG signatures and verify PRC numbers for your MedTech, Pathologist, Radiologist, and Medical Examiner profiles.
2. **Provision Staff (`/users`):** Create **Encoder** and **Doctor** login accounts and link each Doctor account to their clinical profile.
3. **Import Master Compliance Report (`/uploads`):** Upload your `.xlsx` Compliance Report to create the active patient batch.
4. **Encode / Upload Exams (`/uploads` or `/encoder`):** Upload APE Lab, MER, and X-Ray workbooks or encode records individually.
5. **Doctor QC (`/qc`):** Specialty doctors review `Pending QC` items and either **Approve QC** or **Flag for Revision**.
6. **Release Certified ZIPs (`/encoder` or `/dashboard`):** Download single or bulk patient `.zip` reports once all three exams are `QC Approved`.

For detailed onboarding notes, see [`SETUP.md`](./SETUP.md).
