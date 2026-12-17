-- WebKit Wallpaper Themes: initial schema (replaces Firestore + Firebase Storage rules)
--
-- Firestore            -> Postgres
--   users/{uid}        -> public.profiles
--   wallpapers/{id}    -> public.themes        (ids are text so old Firestore ids keep working in /theme/:id)
--   likes/{id}         -> public.likes         (one row per theme + user)
--   wallpapers/{id}/comments -> public.comments
-- Storage paths
--   themes/{uid}/...   -> bucket "themes",  path {uid}/...
--   users/{uid}/...    -> bucket "avatars", path {uid}/...

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null default '' check (char_length(display_name) <= 100),
  bio           text not null default '' check (char_length(bio) <= 1000),
  photo_url     text not null default '',
  -- Set only by the Firebase import script (service role) so old /author/<firebase uid> links still resolve.
  firebase_uid  text unique,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.profiles is
  'Public author profiles. Email is deliberately not stored here: it stays private in auth.users.';

-- Create a profile row automatically when someone signs up.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(left(new.raw_user_meta_data ->> 'display_name', 100), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Themes
-- ---------------------------------------------------------------------------
create table public.themes (
  id             text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 100),
  description    text not null default '' check (char_length(description) <= 1000),
  author         text not null check (char_length(author) between 1 and 100),
  thumbnail_url  text not null default '',
  wallpaper_url  text not null default '',
  type           text not null default 'theme' check (type = 'theme'),
  tags           text[] not null default '{}' check (cardinality(tags) <= 20),
  donation_url   text not null default '',
  donation_label text not null default '',
  downloads      integer not null default 0 check (downloads >= 0),
  likes          integer not null default 0 check (likes >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz
);

create index themes_user_id_created_at_idx on public.themes (user_id, created_at desc);
create index themes_created_at_idx on public.themes (created_at desc);

-- ---------------------------------------------------------------------------
-- Likes
-- ---------------------------------------------------------------------------
create table public.likes (
  theme_id   text not null references public.themes (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (theme_id, user_id)
);

create index likes_user_id_idx on public.likes (user_id);

-- Keep themes.likes in step with the likes table (replaces the Firestore batch + increment).
create function public.sync_theme_like_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.themes set likes = likes + 1 where id = new.theme_id;
  elsif tg_op = 'DELETE' then
    update public.themes set likes = greatest(likes - 1, 0) where id = old.theme_id;
  end if;
  return null;
end;
$$;

create trigger likes_count_sync
  after insert or delete on public.likes
  for each row execute function public.sync_theme_like_count();

-- ---------------------------------------------------------------------------
-- Comments
-- ---------------------------------------------------------------------------
create table public.comments (
  id         text primary key default replace(gen_random_uuid()::text, '-', ''),
  theme_id   text not null references public.themes (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  author     text not null check (char_length(author) between 1 and 100),
  text       text not null check (char_length(text) between 1 and 2000),
  avatar_url text not null default '',
  created_at timestamptz not null default now()
);

create index comments_theme_id_created_at_idx on public.comments (theme_id, created_at);
create index comments_user_id_idx on public.comments (user_id);

-- ---------------------------------------------------------------------------
-- Downloads: anyone (signed in or not) can bump the counter, and nothing else.
-- ---------------------------------------------------------------------------
create function public.increment_theme_downloads(p_theme_id text)
returns integer
language sql
security definer
set search_path = ''
as $$
  update public.themes
     set downloads = downloads + 1
   where id = p_theme_id
  returning downloads;
$$;

revoke all on function public.increment_theme_downloads(text) from public;
grant execute on function public.increment_theme_downloads(text) to anon, authenticated;

-- Trigger-only functions should not be callable through the API.
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.sync_theme_like_count() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Popular authors (replaces reading every user + every theme in the browser)
-- ---------------------------------------------------------------------------
create view public.popular_authors
with (security_invoker = true)
as
select p.id,
       p.display_name,
       p.photo_url,
       p.bio,
       count(t.id)::int as theme_count
  from public.profiles p
  left join public.themes t on t.user_id = p.id
 where p.display_name <> ''
 group by p.id;

-- ---------------------------------------------------------------------------
-- Row Level Security (same intent as firestore.rules)
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.themes   enable row level security;
alter table public.likes    enable row level security;
alter table public.comments enable row level security;

-- profiles: public read, owner insert/update, no delete
create policy "Profiles are public"
  on public.profiles for select
  to anon, authenticated
  using (true);

create policy "Users create their own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Users update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Owners may only change these columns (firebase_uid and timestamps are not theirs to rewrite).
revoke update on public.profiles from anon, authenticated;
grant update (display_name, bio, photo_url, updated_at) on public.profiles to authenticated;

-- themes: public read, owner create/update/delete
create policy "Themes are public"
  on public.themes for select
  to anon, authenticated
  using (true);

create policy "Users create their own themes"
  on public.themes for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and downloads = 0
    and likes = 0
  );

create policy "Owners update their themes"
  on public.themes for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Owners delete their themes"
  on public.themes for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Counters, owner and creation time are only changed by the triggers / functions above.
revoke update on public.themes from anon, authenticated;
grant update (name, description, author, thumbnail_url, wallpaper_url, tags,
              donation_url, donation_label, updated_at) on public.themes to authenticated;

-- likes and comments are never updated.
revoke update on public.likes, public.comments from anon, authenticated;

-- likes: public read, owner insert/delete, no update
create policy "Likes are public"
  on public.likes for select
  to anon, authenticated
  using (true);

create policy "Users like as themselves"
  on public.likes for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users remove their own likes"
  on public.likes for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- comments: public read, owner insert/delete, no update
create policy "Comments are public"
  on public.comments for select
  to anon, authenticated
  using (true);

create policy "Users comment as themselves"
  on public.comments for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own comments"
  on public.comments for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Storage (same intent as storage.rules): public read, write only inside your own folder
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('themes',  'themes',  true, 52428800, null),                                   -- 50 MB (free plan max per file)
  ('avatars', 'avatars', true, 5242880,  array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do nothing;

create policy "Users upload into their own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('themes', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Needed for overwriting (upsert) your own avatar; files stay publicly readable by URL either way.
create policy "Users see files in their own folder"
  on storage.objects for select
  to authenticated
  using (
    bucket_id in ('themes', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users update files in their own folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id in ('themes', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users delete files in their own folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('themes', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
