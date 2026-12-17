-- WebWallpaper Theme Studio (ekoputrapratama/webwallpaper-theme-studio) shares
-- this Supabase project with the website. It publishes into public.themes and
-- the "themes" bucket (see the first migration) and keeps its own editable
-- projects here.

-- Studio projects. Replaces the Firestore "projects" collection.
-- Text files of a project are kept in `files` (name -> content); binary files
-- (images, videos) are in the private "studio" bucket under projects/{id}/.
create table public.projects (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null default 'html' check (type in ('html', 'video')),
  name text not null default '',
  description text not null default '',
  author text not null default '',
  version text not null default '1.0',
  thumbnail text not null default '',
  entry text not null default 'index.html',
  video text,
  published_theme_id text references public.themes (id) on delete set null,
  files jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index projects_user_id_idx on public.projects (user_id);
create index projects_published_theme_id_idx on public.projects (published_theme_id);

-- The studio only touches this table from its server with the secret key,
-- which bypasses row-level security. These policies keep it private if it is
-- ever read with a user's own session.
alter table public.projects enable row level security;
revoke all on public.projects from anon;

create policy "Owners can read their projects"
  on public.projects for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Owners can create their projects"
  on public.projects for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Owners can update their projects"
  on public.projects for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Owners can delete their projects"
  on public.projects for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Private bucket for the studio: projects/{project id}/... (written by the
-- server) and uploads/{user id}/... (raw videos uploaded from the browser
-- before the server converts them). No size limit is set here, so the
-- project's global upload limit applies (50 MB on the Free plan).
insert into storage.buckets (id, name, public)
values ('studio', 'studio', false)
on conflict (id) do nothing;

create policy "Users can upload videos to their own uploads folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'studio'
    and (storage.foldername(name))[1] = 'uploads'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );
