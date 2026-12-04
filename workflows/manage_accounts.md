# Manage accounts (sign-in)

Since 3 Dec 2026 the dashboard has real accounts (Supabase Auth). First account: Ramona (`test@leadgen.com`,
temporary).

## What exists

- `/login`: email + password. After signing in, back to the page asked for.
- Profile menu (top right): name, email, Test mode / Live, **Profile**, **Sign out**. Not signed in: **Sign in**.
- `/profile`: change your name, sign-in email or password. Every change asks for the current password. Passwords are
  10+ characters with letters and a number.
- Sign-in lasts 14 days (a signed cookie, `lg_session`).

## The lock (AUTH_REQUIRED)

- Off by default: anyone with the link can still use the app, and sign-in only says who you are.
- On when the Vercel env var `AUTH_REQUIRED` = `on` (then redeploy). Every dashboard page asks to sign in, and the API
  answers 401.
- Always open, lock or not (`lib/auth/public-paths.ts`):
  - sign-in
  - sample-site visit / claim calls
  - the SMS form and the RateUp test form
  - Ongage / Stripe / Instantly callbacks
  - `/api/health`
- **Before turning it on:** every team member (Chris, John, Meny, QA) needs an account, or they're locked out.
- Optional: `AUTH_SECRET` (Vercel) signs the cookie. When empty, one is derived from the Supabase service key. Changing
  either signs everyone out.

## Add an account

From `web/`. The password never goes in a file:

```
NEW_USER_PASSWORD='…' npx tsx scripts/add-user.ts --email=name@example.com --name=Name
npx tsx scripts/add-user.ts --email=name@example.com --name=Name --generate   # prints a strong password once
```

`--role=super_admin` records a role on the account (Chris, 4 Dec 2026). Nothing checks roles yet: every account can
do everything.

Accounts so far (4 Dec 2026): Ramona (test@leadgen.com), Meny (meny@test.com), John (john@test.com), Abegail / QA
(abegail@test.com), Chris (chris@leadgen.com, super_admin). Everyone has one now, so the lock can be turned on.

Forgotten password: reset it in Supabase → Authentication → Users, or add a new account.

## Code

- `lib/auth/{session,public-paths}.ts` (pure, tested in `auth.test.ts`)
- `lib/auth/{accounts,current}.ts`
- `middleware.ts`
- `app/api/auth/{login,logout,me}`
- `app/login`, `app/(dashboard)/profile`, `components/{ProfileMenu,ProfileForm}.tsx`
