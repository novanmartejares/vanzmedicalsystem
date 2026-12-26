# MedCompliance Pro — Setup & Deployment Guide

Production-ready **Medical Examination & Compliance Management Web Application** (Next.js App Router, TypeScript, Tailwind CSS, Supabase Postgres/Auth/Storage/RLS) supporting **APE Lab**, **MER (APE & PEME)**, and **Chest X-Ray** workflows with strict RBAC for **Admin**, **Doctor**, and **Encoder** roles.

---

## 1. Prerequisites
- **Node.js 20+** (verified on Node.js v24 LTS)
- A **Supabase** project (Cloud or local Supabase CLI)

---

## 2. Configure Environment Variables
Copy `.env.local.example` to `.env.local` and fill in your Supabase project keys:

```bash
cp .env.local.example .env.local
```

```env
NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<your_key>
# Fallback supported: NEXT_PUBLIC_SUPABASE_ANON_KEY

# Server-only secret key (NEVER prefix with NEXT_PUBLIC_)
SUPABASE_SECRET_KEY=sb_secret_<your_secret_key>
# Fallback supported: SUPABASE_SERVICE_ROLE_KEY
```

---

## 3. Run Supabase SQL Migrations & Reference Seed
Open the **Supabase Dashboard → SQL Editor** (or use Supabase CLI) and execute these two files **in order**:

1. **`supabase/migrations/001_initial_schema.sql`**
   - Creates enums (`user_role`, `qc_status`, `doctor_role_type`, `mer_exam_type`, `fitness_class`), all 10 tables, indexes, `updated_at` triggers, `handle_new_user()` trigger, `SECURITY DEFINER` role/specialty helper functions, strict Row Level Security (RLS) policies, and Storage buckets (`doctor-signatures` [private], `clinic-assets`, `raw-uploads`).
2. **`supabase/seed.sql`**
   - Seeds clinic defaults (`STO. DOMINGO DIAGNOSTIC AND MEDICAL CLINIC CORP.`), reference signatories (MedTech, Pathologist, Radiologist, Medical Examiners), 53 laboratory `NORMAL VALUE` ranges, `CHEST PA` finding/site codes, and 168 `Diags and Recos` presets extracted from the clinic Excel templates.

---

## 4. Create the Initial Admin Account
Because user signups default safely to `encoder` (preventing client privilege escalation), bootstrap your first **Admin** once in Supabase:

1. In **Supabase Dashboard → Authentication → Users**, click **Add user → Create new user** (e.g., `admin@clinic.com` with a strong password and **Auto Confirm User** checked).
2. Run this SQL snippet in **SQL Editor** to promote that user to `admin`:

```sql
UPDATE public.profiles
SET role = 'admin', full_name = 'Clinic Administrator', is_active = true
WHERE email = 'admin@clinic.com';

UPDATE auth.users
SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
WHERE email = 'admin@clinic.com';
```

---

## 5. Run the Application Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` and sign in with your Admin account. You will automatically land on `/dashboard`.

---

## 6. Onboarding Doctors, Signatures & Encoders
Once signed in as **Admin**:

1. **Upload Doctor Signatures (`/doctors`):**
   - Review the pre-seeded Doctors & MedTechs (or add new ones), verify PRC license numbers, and upload transparent PNG signatures (stored privately in `doctor-signatures` and stamped onto PDFs strictly server-side).
2. **Create Doctor & Encoder Accounts (`/users`):**
   - Click **Create New User Account** to provision `encoder` and `doctor` logins.
   - For `doctor` accounts, select their **Linked Clinical Profile** (e.g., Pathologist/MedTech → APE Lab queue, Radiologist → Chest X-Ray queue, Medical Examiner → MER queue).
3. **Import Excel Workbooks (`/uploads`):**
   - **Step 1:** Upload the Master Compliance Report (`UPDATED- FINAL COMPLIANCE REPORT...xlsx`) to create the active batch (chunked in 150-row batches).
   - **Step 2:** Upload APE Lab, APE/PEME MER, and Chest X-Ray `.xls` files (or encode individually from `/encoder`). Blank slots (`1`–`500`) and Excel `#VALUE!` formulas are automatically ignored, and rows are reconciled against the Compliance roster before committing to `pending_qc`.
4. **Doctor QC & ZIP Release (`/qc` → `/encoder` or `/dashboard`):**
   - Specialty doctors review `pending_qc` records, refine clinical text using seeded presets, and click **Approve QC & Attach Signature** (locking the record from encoder edits) or **Flag for Revision** (returning to the Encoder queue with revision notes).
   - Once APE, MER, and Chest X-Ray are all `qc_approved`, **Admin** or **Encoder** users can download individual `{PATIENT_NAME}.zip` archives or Bulk ZIP exports (every download is recorded in `audit_logs`).
