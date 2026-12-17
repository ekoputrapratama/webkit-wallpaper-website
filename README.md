# WebKit Wallpaper Themes

A community hub for uploading, browsing, downloading, and rating themes for [**webkit-wallpaper**](https://github.com/ekoputrapratama/webkit_wallpaper) and [**webwallpaper-kde**](https://github.com/ekoputrapratama/webwallpaper-kde). Users submit a theme package (a `.zip` containing an `index.html` plus assets), and everyone else can browse, search, download, like, and comment on them — all in one place.

## Features

- **Community theme gallery** — browse all submitted themes with search by name, tag, or author
- **Tag filtering** — click any tag to filter the gallery by it
- **Sorting** — newest, most downloaded, and most liked
- **Theme submission** — upload a thumbnail preview and a `.zip` package with a name, description, and tags
- **Edit / delete your own themes** — manage them from your profile
- **Likes & comments** — interact with themes, with per-user duplicate-like protection
- **Download counter** — every download is tracked and shown on the theme page
- **Author profiles** — dedicated pages for each contributor with their bio and themes
- **Donations** — creators can attach a Ko-fi / Buy Me a Coffee / PayPal link to their themes
- **Secure accounts** — email/password authentication; users can only edit their own content (enforced by Firestore security rules)

## Tech Stack

| Layer    | Technology                                          |
| -------- | --------------------------------------------------- |
| Frontend | React 18 + Vite                                     |
| Backend  | Supabase (Auth, Postgres, Storage)                  |
| Hosting  | Vercel                                              |
| Testing  | Vitest + React Testing Library                      |
| CI       | GitHub Actions (tests); Vercel deploys from GitHub  |

The same Supabase project also serves
[WebWallpaper Theme Studio](https://github.com/ekoputrapratama/webwallpaper-theme-studio),
which publishes themes into it.

## Getting Started

### Prerequisites

- Node.js 22.12+ (Node 24 recommended; required by Vitest 5)
- A Supabase project with the migrations in `supabase/migrations/` applied

### 1. Install dependencies

```sh
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in the values from the Supabase
dashboard (Project Settings > API Keys):

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_GOOGLE_ANALYTICS_ID=G-XXXXXXXXXX
```

`VITE_GOOGLE_ANALYTICS_ID` is optional — Google Analytics (gtag.js) is loaded only when it's set.

### 3. Run the dev server

```sh
npm run dev
```

## Building

```sh
npm run build
# serve the production build
npm run preview
```

## Testing

Tests live in the `tests/` folder and cover login, registration, theme submission/updating, and the like/download logic (Supabase is mocked).

```sh
npm test        # run once
npm run test:watch   # watch mode
```

## Database and storage

`supabase/migrations/` holds the whole schema: tables, row-level security
policies, the like counter trigger, the download counter function and the
storage buckets. Apply it with the Supabase CLI (`supabase link` then
`supabase db push`) or paste the files, in order, into the SQL editor.

What the policies allow:

- Themes, profiles, likes and comments are publicly readable
- Only a theme's owner can edit or delete it; nobody can set its download or like counts directly
- Anyone can add one download through `increment_theme_downloads`
- Users can only change their own profile, likes and comments
- Files go to the public `themes` and `avatars` buckets, each user only into their own folder

## Deploying

The site is hosted on Vercel. With the repository connected to a Vercel
project, every push to `main` deploys to production and other branches get
preview URLs. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and,
optionally, `VITE_GOOGLE_ANALYTICS_ID` in the Vercel project settings.
`vercel.json` sends every route to `index.html` so client-side routes work.

Moving an existing Firebase install over is described in
[docs/MIGRATING_FROM_FIREBASE.md](docs/MIGRATING_FROM_FIREBASE.md).

## Creating a Theme

Create and design a theme visually with [**WebWallpaper Theme Studio**](https://webwallpaper-theme-studio.vercel.app), then submit the resulting package here. Export your theme as a `.zip` containing an `index.html` plus assets and upload it on the submission page.

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feat/my-feature`)
3. Commit your changes (`git commit -m 'Add my feature'`)
4. Push to the branch (`git push origin feat/my-feature`)
5. Open a pull request

## License

[MIT](LICENSE)
