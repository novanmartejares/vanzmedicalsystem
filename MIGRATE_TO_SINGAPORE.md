# Migrating to Singapore Region (`ap-southeast-1` + Vercel `sin1`)

Your current `stodomingo-med` Supabase project runs in **`eu-west-2` (London)** and `vercel.json` is pinned to **`lhr1` (London)** so Vercel ↔ Supabase database calls stay under ~2ms.

For the fastest possible direct browser response from the **Philippines (~35–50ms instead of ~180–220ms)**, follow these 4 steps whenever you are ready to migrate to Singapore:

---

## Step 1 — Create a New Supabase Project in Singapore
1. Open [supabase.com/dashboard](https://supabase.com/dashboard) → **New Project**.
2. Choose **Region: Southeast Asia (Singapore) — `ap-southeast-1`**.
3. Once healthy, open **SQL Editor** and run in order:
   1. [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql)
   2. [`supabase/migrations/002_performance_optimizations.sql`](./supabase/migrations/002_performance_optimizations.sql)
   3. [`supabase/migrations/003_batch_progress_rpc.sql`](./supabase/migrations/003_batch_progress_rpc.sql)
   4. [`supabase/seed.sql`](./supabase/seed.sql)

## Step 2 — Create Your Admin Account & Disable Public Signups
1. Go to **Authentication → Users → Add user → Create new user** (check **Auto Confirm User**).
2. Promote your admin email in **SQL Editor**:
   ```sql
   UPDATE public.profiles SET role = 'admin', is_active = true WHERE email = 'vantejares@gmail.com';
   UPDATE auth.users SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb WHERE email = 'vantejares@gmail.com';
   ```
3. Go to **Authentication → Providers → Email** and turn **OFF** *"Allow new users to sign up"* (all staff accounts are created securely inside `/users`).

## Step 3 — Switch Vercel to Singapore (`sin1`)
1. Edit [`vercel.json`](./vercel.json) and change `"regions": ["lhr1"]` to:
   ```json
   {
     "$schema": "https://openapi.vercel.sh/vercel.json",
     "regions": ["sin1"]
   }
   ```
2. Update your 3 Environment Variables in **Vercel → Project Settings → Environment Variables** (and local `.env.local`) with the new Singapore project's URL, Publishable Key, and Secret Key, then redeploy.

## Step 4 — Update Auth URL Configuration
In your new Singapore Supabase project, open **Authentication → URL Configuration** and set **Site URL** and **Redirect URLs** to your live Vercel domain (`https://<your-app>.vercel.app/**`).
