-- =====================================================================
-- SAMI – Répartition des gardes : base de données Supabase
-- À copier-coller en une fois dans Supabase > SQL Editor > New query > Run
-- =====================================================================

-- ---------- Tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  nom text not null default '',
  prenom text not null default '',
  role text not null default 'medecin' check (role in ('medecin', 'admin')),
  actif boolean not null default false,       -- validé par la coordination
  participe boolean not null default true,    -- prend des gardes
  quota int check (quota between 0 and 60),   -- null = valeur de la période
  opt_bloc2 boolean not null default false,   -- accepte 2 créneaux de suite
  opt_bloc3 boolean not null default false,   -- accepte 3 créneaux de suite
  opt_bloc4 boolean not null default false,   -- accepte 4 créneaux de suite
  created_at timestamptz not null default now()
);
-- Nombre maximal de gardes souhaité par le médecin (6 à 12) ; null = nombre standard
alter table public.profiles add column if not exists gardes_souhaitees int
  check (gardes_souhaitees between 0 and 60);

create table if not exists public.periodes (
  id bigint generated always as identity primary key,
  nom text not null,
  debut date not null,
  fin date not null check (fin >= debut),
  quota_defaut int not null default 6 check (quota_defaut between 0 and 60),
  statut text not null default 'saisie' check (statut in ('saisie', 'fermee', 'publiee')),
  feries_extra text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.indisponibilites (
  id bigint generated always as identity primary key,
  periode_id bigint not null references public.periodes(id) on delete cascade,
  medecin_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  creneau text check (creneau in ('08', '12', '16', '20')),  -- null = journée entière
  unique nulls not distinct (periode_id, medecin_id, date, creneau)
);
-- Type de choix : 'indispo' (indisponible) ou 'souhait' (garde souhaitée)
alter table public.indisponibilites add column if not exists type text not null default 'indispo'
  check (type in ('indispo', 'souhait'));

create table if not exists public.affectations (
  id bigint generated always as identity primary key,
  periode_id bigint not null references public.periodes(id) on delete cascade,
  date date not null,
  creneau text not null check (creneau in ('08', '12', '16', '20')),
  medecin_id uuid references public.profiles(id) on delete set null,
  unique (periode_id, date, creneau)
);

create index if not exists indispo_periode_idx on public.indisponibilites (periode_id);
create index if not exists affect_periode_idx on public.affectations (periode_id);

-- ---------- Fonctions utilitaires ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and actif);
$$;

create or replace function public.is_actif() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and actif);
$$;

-- Création automatique du profil à l'inscription
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, nom, prenom)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data ->> 'nom', ''),
          coalesce(new.raw_user_meta_data ->> 'prenom', ''));
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Un médecin ne peut pas modifier lui-même son rôle, sa validation ou son quota
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role;
    new.actif := old.actif;
    new.participe := old.participe;
    new.quota := old.quota;
    new.email := old.email;
  end if;
  return new;
end $$;

drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile before update on public.profiles
  for each row execute function public.protect_profile();

-- ---------- Accès des utilisateurs connectés (filtré ensuite par les règles RLS) ----------
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.periodes,
  public.indisponibilites, public.affectations to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.is_admin(), public.is_actif() to authenticated;

-- ---------- Sécurité (Row Level Security) ----------
alter table public.profiles enable row level security;
alter table public.periodes enable row level security;
alter table public.indisponibilites enable row level security;
alter table public.affectations enable row level security;

-- Profils : visibles par les utilisateurs connectés, modifiables par soi-même ou un admin
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (true);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles for delete to authenticated using (public.is_admin());

-- Périodes : lisibles par tous les connectés, gérées par les admins
drop policy if exists periodes_select on public.periodes;
create policy periodes_select on public.periodes for select to authenticated using (true);
drop policy if exists periodes_admin on public.periodes;
create policy periodes_admin on public.periodes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Indisponibilités : chacun voit les siennes (l'admin voit tout) ;
-- un médecin validé ne peut les modifier que pendant la saisie ouverte
drop policy if exists indispo_select on public.indisponibilites;
create policy indispo_select on public.indisponibilites for select to authenticated
  using (medecin_id = auth.uid() or public.is_admin());
drop policy if exists indispo_insert on public.indisponibilites;
create policy indispo_insert on public.indisponibilites for insert to authenticated
  with check (public.is_admin() or (medecin_id = auth.uid() and public.is_actif() and exists (
    select 1 from public.periodes p where p.id = periode_id and p.statut = 'saisie')));
drop policy if exists indispo_delete on public.indisponibilites;
create policy indispo_delete on public.indisponibilites for delete to authenticated
  using (public.is_admin() or (medecin_id = auth.uid() and exists (
    select 1 from public.periodes p where p.id = periode_id and p.statut = 'saisie')));

-- Planning : visible par tous une fois publié, modifiable par les admins
drop policy if exists affect_select on public.affectations;
create policy affect_select on public.affectations for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.periodes p where p.id = periode_id and p.statut = 'publiee'));
drop policy if exists affect_admin on public.affectations;
create policy affect_admin on public.affectations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- =====================================================================
-- APRÈS avoir créé votre propre compte sur le site, exécutez ceci
-- (en remplaçant l'adresse) pour devenir administrateur :
--
--   update public.profiles set role = 'admin', actif = true
--   where email = 'votre.adresse@exemple.fr';
-- =====================================================================
