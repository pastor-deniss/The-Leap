-- The Leap — Ask PD becomes an Admin mandate section.
--
-- Until now every admin was on the PD team and could read and answer every
-- Ask PD request. Now an admin is on the team only when a Lead admin has
-- given them the Ask PD section (Lead admins always have it). Pastors
-- (role 'pastor') stay on the team as before. Banned people never are.

create or replace function public.admin_section_names()
returns text[]
language sql
immutable
as $$
  select array[
    'queue', 'users', 'devotions', 'books', 'churches', 'journeys',
    'opportunities', 'askpd', 'prayer', 'translations', 'reports'
  ]::text[];
$$;

create or replace function public.is_pd_team()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and not is_banned
      and (
        role = 'pastor'
        or (role = 'admin' and (is_lead_admin or 'askpd' = any (admin_sections)))
      )
  );
$$;
