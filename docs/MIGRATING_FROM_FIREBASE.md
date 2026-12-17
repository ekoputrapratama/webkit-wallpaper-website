# Moving from Firebase to Supabase and Vercel

This covers both apps that used the Firebase project `mixaline`:

- **webkit-wallpaper-website** (this repo): Firebase Auth (email and password),
  Firestore database `webkit-wallpaper`, Storage and Hosting.
- **webwallpaper-theme-studio**: Firebase Auth (Google, GitHub, email), Firestore
  `projects`, Storage, and publishing into the website's data. It is already on
  Vercel.

Both move to **one** Supabase project, because the studio publishes into the
website's themes. Nothing in Firebase is changed or deleted by any step here;
Firebase keeps running until you switch the domain and choose to retire it.

| Firebase                     | Supabase                                                    |
| ---------------------------- | ----------------------------------------------------------- |
| Auth users                   | Supabase Auth users (same emails)                           |
| `users` collection           | `profiles` table (row created automatically on sign-up)    |
| `wallpapers` collection      | `themes` table (same ids, so `/theme/:id` links still work) |
| `likes` collection           | `likes` table (count kept on `themes.likes` by a trigger)  |
| `wallpapers/*/comments`      | `comments` table                                            |
| Studio `projects` collection | `projects` table                                            |
| Storage `themes/{uid}/…`     | public bucket `themes/{user id}/…`                          |
| Storage `users/{uid}/…`      | public bucket `avatars/{user id}/…`                         |
| Storage `projects/{id}/…`    | private bucket `studio/projects/{id}/…`                     |
| Storage `uploads/{uid}/…`    | private bucket `studio/uploads/{user id}/…` (not copied)    |
| Firestore and Storage rules  | Row-level security policies in `supabase/migrations/`      |
| Firebase Hosting             | Vercel                                                      |

## 1. Create the Supabase project

Create a new project (the Free plan is enough to start). Pick the region
closest to most visitors. Then apply the schema, either with the CLI:

```sh
npx supabase link --project-ref <project-ref>
npx supabase db push
```

or by pasting both files in `supabase/migrations/` into the SQL editor, in
order.

Check **Storage > Settings**: the Free plan caps uploads at 50 MB per file.
Theme zips and studio videos above that need a paid plan or will fail.

## 2. Set up sign-in

In **Authentication > URL Configuration**:

- Site URL: the website's address (for now the Vercel URL, later the real domain).
- Redirect URLs: `https://<website>/reset-password` and
  `https://<theme-studio>/auth/callback` (add the Vercel preview pattern too if you
  want sign-in on previews, for example `https://*-<team>.vercel.app/**`).

In **Authentication > Sign In / Providers**:

- Email: on, with "Confirm email" on (new website accounts confirm by email).
- Google and GitHub: on, for the studio. Each needs an OAuth app whose callback
  URL is `https://<project-ref>.supabase.co/auth/v1/callback`. The Firebase OAuth
  apps can be reused by adding that URL to them.

In **Authentication > Emails > SMTP Settings**, add your own SMTP server. The
built-in sender only sends a handful of emails per hour, which is not enough for
password resets after the move.

## 3. Copy users, data and files

`scripts/migrate-from-firebase` reads from Firebase (it never writes there) and
upserts into Supabase, so it can be run more than once.

```sh
cd scripts/migrate-from-firebase
cp .env.example .env    # fill in; the Firebase key is a service account JSON
npm install
node --env-file=.env migrate.mjs --dry-run   # counts only
node --env-file=.env migrate.mjs             # users, then data, then files
```

Notes:

- **Passwords are not copied.** Supabase cannot check Firebase's password
  hashes. Accounts are created with the same email; email users choose
  "Forgot password?" once on the website or studio. Google and GitHub users just
  sign in again and are linked to their account by email.
- Users without an email address are skipped and listed.
- `uid-map.json` (git-ignored) records which Firebase user became which
  Supabase user, so reruns line up. Old `/author/<firebase uid>` links keep
  working through `profiles.firebase_uid`.
- Run it once now to test, and once more right before switching the domain so
  anything posted in between comes across too.

## 4. Website on Vercel

Create a Vercel project from this repository (framework Vite; `vercel.json`
already sets the build and the client-side route rewrite). Add the
environment variables from `.env.example` for Production and Preview, deploy,
and try it on the `vercel.app` address: browse, sign in after a password
reset, like, comment, upload a theme.

## 5. Theme studio

On the studio's existing Vercel project, add:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` (secret key, server only; never prefix it with `NEXT_PUBLIC_`)

then merge its migration PR and redeploy. The old `FIREBASE_*` and
`NEXT_PUBLIC_FIREBASE_*` variables can be removed once it works.

## 6. Switch the domain

If the website has a custom domain, add it to the website's Vercel project and
point its DNS at Vercel as the dashboard shows, then remove it from Firebase
Hosting. Update the Supabase Site URL and redirect URLs to the real domain.

## 7. Retire Firebase

After a few weeks with nothing reading from Firebase, you can turn off or delete
the Firebase project. Download a Firestore export and the Storage files first if
you want a backup.
