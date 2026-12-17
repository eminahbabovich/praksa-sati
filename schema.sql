-- Praksa sati: baza za Supabase
-- Pokreni cijeli fajl jednom u Supabase -> SQL Editor -> New query -> Run.

-- Profil svakog korisnika (pravi se sam pri registraciji)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '' check (char_length(full_name) <= 100),
  role text not null default 'student' check (role in ('student', 'mentor')),
  project_name text not null default '' check (char_length(project_name) <= 150),
  repo_url text not null default '' check (repo_url = '' or (repo_url ~ '^https://' and char_length(repo_url) <= 300)),
  created_at timestamptz not null default now()
);

-- Unosi sati
create table public.entries (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  work_date date not null default current_date,
  hours numeric(4,2) not null check (hours > 0 and hours <= 24),
  description text not null default '' check (char_length(description) <= 1000),
  created_at timestamptz not null default now()
);
create index entries_user_date on public.entries (user_id, work_date desc);

-- Kad se neko registruje, napravi mu profil
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 100));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Da li je trenutni korisnik mentor
create or replace function public.is_mentor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'mentor');
$$;

-- Prava pristupa
alter table public.profiles enable row level security;
alter table public.entries enable row level security;

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
-- student smije mijenjati samo ove kolone (ne može sam sebi dati ulogu mentora)
grant update (full_name, project_name, repo_url) on public.profiles to authenticated;

create policy "profil: svoj ili mentor vidi sve" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_mentor());
create policy "profil: mijenja samo svoj" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

revoke all on public.entries from anon, authenticated;
grant select, insert, update, delete on public.entries to authenticated;

create policy "sati: svoji ili mentor vidi sve" on public.entries
  for select to authenticated using (user_id = auth.uid() or public.is_mentor());
create policy "sati: dodaje samo svoje" on public.entries
  for insert to authenticated with check (user_id = auth.uid());
create policy "sati: mijenja samo svoje" on public.entries
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "sati: briše samo svoje" on public.entries
  for delete to authenticated using (user_id = auth.uid());

-- Kad se mentor registruje, pokreni ovo (sa njegovim emailom) da dobije pristup svima:
-- update public.profiles set role = 'mentor' where email = 'mentor@primjer.ba';
