-- The Leap — Lead admin and admin mandates.
--
-- A Lead admin can use every Admin Console section and is the only one who
-- can make someone an admin, choose which sections (their "mandate") they
-- may use, promote them to Lead admin, or remove them. There is always at
-- least one Lead admin, so the console can never be left without one.
--
-- Section names match src/lib/admin-sections.ts.
--
-- profiles is publicly readable but only certain columns are user-writable
-- (0006, 0025), so these new columns can only change through
-- set_admin_access() below.

alter table public.profiles
  add column is_lead_admin boolean not null default false,
  add column admin_sections text[] not null default '{}';

-- Everyone who is an admin today keeps the full access they already have.
update public.profiles set is_lead_admin = true where role = 'admin';

create or replace function public.admin_section_names()
returns text[]
language sql
immutable
as $$
  select array[
    'queue', 'users', 'devotions', 'books', 'churches', 'journeys',
    'opportunities', 'prayer', 'translations', 'reports'
  ]::text[];
$$;

create or replace function public.is_lead_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and role = 'admin' and is_lead_admin and not is_banned
  );
$$;

create or replace function public.has_admin_section(p_section text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and role = 'admin' and not is_banned
      and (is_lead_admin or p_section = any (admin_sections))
  );
$$;

-- Lead admins only: make p_user_id an admin with the given sections (or a
-- Lead admin, who has them all), or remove their admin access.
create or replace function public.set_admin_access(
  p_user_id uuid,
  p_is_admin boolean,
  p_is_lead boolean,
  p_sections text[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sections text[] := coalesce(p_sections, '{}');
  v_is_lead boolean;
begin
  if not is_lead_admin() then
    raise exception 'lead admin access required';
  end if;

  if not (v_sections <@ admin_section_names()) then
    raise exception 'unknown admin section';
  end if;

  -- Serialise changes to the Lead admins so two of them can't demote each
  -- other at the same moment and leave none.
  perform 1 from profiles where role = 'admin' and is_lead_admin for update;

  select role = 'admin' and is_lead_admin into v_is_lead
  from profiles where id = p_user_id;

  if coalesce(v_is_lead, false)
     and not (p_is_admin and p_is_lead)
     and not exists (
       select 1 from profiles
       where role = 'admin' and is_lead_admin and not is_banned
         and id <> p_user_id
     ) then
    raise exception 'there must always be at least one lead admin';
  end if;

  if p_is_admin then
    update profiles
    set role = 'admin',
        is_lead_admin = coalesce(p_is_lead, false),
        admin_sections = case when p_is_lead then '{}'::text[] else v_sections end
    where id = p_user_id and not is_banned;
  else
    update profiles
    set role = 'user', is_lead_admin = false, admin_sections = '{}'
    where id = p_user_id and role = 'admin';
  end if;
end;
$$;

-- Banning now needs the Moderation queue or Users mandate. Only a Lead
-- admin may ban or unban another admin, and a Lead admin can't be banned
-- at all (remove their Lead admin access first), so the console can't be
-- locked out.
create or replace function public.set_user_banned(
  p_user_id uuid,
  p_is_banned boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (has_admin_section('queue') or has_admin_section('users')) then
    raise exception 'admin access required';
  end if;

  if exists (select 1 from profiles where id = p_user_id and role = 'admin') then
    if not is_lead_admin() then
      raise exception 'only a lead admin can ban an admin';
    end if;
    if p_is_banned and exists (
      select 1 from profiles where id = p_user_id and is_lead_admin
    ) then
      raise exception 'a lead admin cannot be banned';
    end if;
  end if;

  update profiles set is_banned = p_is_banned where id = p_user_id;
end;
$$;

-- Adding/removing PD team members now needs the Users mandate.
create or replace function public.set_pd_team_member(
  p_user_id uuid,
  p_is_member boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not has_admin_section('users') then
    raise exception 'admin access required';
  end if;

  update profiles
  set role = case when p_is_member then 'pastor' else 'user' end
  where id = p_user_id and role <> 'admin';
end;
$$;
