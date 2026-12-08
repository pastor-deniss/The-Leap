-- The Leap — enforce admin mandates and Lead admin approval in the database.
--
-- 0041/0042 added Admin mandates and change requests, but the app enforced
-- them: row-level security still let any admin touch any admin table. Here
-- the database itself enforces both, so calling the API directly with an
-- admin's own session can't get around them:
--
-- 1. Sections: each admin table's policies check has_admin_section() for
--    its section instead of is_admin().
-- 2. Approval: deleting journeys, devotions, announcements, churches and
--    opportunities needs a Lead admin; triggers stop anyone but a Lead
--    admin from publishing/unpublishing journeys and books, changing a
--    book's price, setting a devotion's publish date, putting an
--    announcement live or editing a live one.
--
-- Rules that only apply to admins skip writes with no signed-in user
-- (auth.uid() is null: service role, dashboard, cascades).
--
-- Also closes an older gap: an author could set their own book's status to
-- anything (e.g. 'published') through the API. Authors may now only save a
-- draft or submit for review, as the author pages do.

-- ── Helper ────────────────────────────────────────────────────────────────
-- True when the change is made by someone signed in who isn't a Lead admin.
create or replace function public.needs_lead_approval()
returns boolean
language sql
stable
set search_path = public
as $$
  select auth.uid() is not null and not is_lead_admin();
$$;

-- ── Moderation queue ──────────────────────────────────────────────────────
drop policy "owner updates own prayer_requests" on prayer_requests;
create policy "owner updates own prayer_requests" on prayer_requests
  for update using (auth.uid() = user_id or has_admin_section('queue'));

drop policy "owner or admin updates posts" on posts;
create policy "owner or admin updates posts" on posts
  for update using (auth.uid() = user_id or has_admin_section('queue'));

drop policy "owner or admin updates comments" on comments;
create policy "owner or admin updates comments" on comments
  for update using (auth.uid() = user_id or has_admin_section('queue'));

drop policy "reporter or admin reads reports" on reports;
create policy "reporter or admin reads reports" on reports
  for select using (auth.uid() = reporter_id or has_admin_section('queue'));

drop policy "admin updates reports" on reports;
create policy "admin updates reports" on reports
  for update using (has_admin_section('queue'));

-- ── Users ─────────────────────────────────────────────────────────────────
drop policy "admins can read profile emails" on public.profile_emails;
create policy "admins can read profile emails" on public.profile_emails
  for select using (has_admin_section('users'));

-- ── Content tables: section for read/insert/update, Lead admin to delete ─
drop policy "admin manages devotions" on devotions;
create policy "admin reads devotions" on devotions
  for select using (has_admin_section('devotions'));
create policy "admin adds devotions" on devotions
  for insert with check (has_admin_section('devotions'));
create policy "admin edits devotions" on devotions
  for update using (has_admin_section('devotions'))
  with check (has_admin_section('devotions'));
create policy "lead admin deletes devotions" on devotions
  for delete using (is_lead_admin());

drop policy "admin manages journeys" on journeys;
create policy "admin reads journeys" on journeys
  for select using (has_admin_section('journeys'));
create policy "admin adds journeys" on journeys
  for insert with check (has_admin_section('journeys'));
create policy "admin edits journeys" on journeys
  for update using (has_admin_section('journeys'))
  with check (has_admin_section('journeys'));
create policy "lead admin deletes journeys" on journeys
  for delete using (is_lead_admin());

drop policy "admin manages journey_days" on journey_days;
create policy "admin reads journey_days" on journey_days
  for select using (has_admin_section('journeys'));
create policy "admin adds journey_days" on journey_days
  for insert with check (has_admin_section('journeys'));
create policy "admin edits journey_days" on journey_days
  for update using (has_admin_section('journeys'))
  with check (has_admin_section('journeys'));
create policy "lead admin deletes journey_days" on journey_days
  for delete using (is_lead_admin());

drop policy "admin manages churches" on churches;
create policy "admin adds churches" on churches
  for insert with check (has_admin_section('churches'));
create policy "admin edits churches" on churches
  for update using (has_admin_section('churches'))
  with check (has_admin_section('churches'));
create policy "lead admin deletes churches" on churches
  for delete using (is_lead_admin());

drop policy "admin manages service opportunities" on service_opportunities;
create policy "admin reads service opportunities" on service_opportunities
  for select using (has_admin_section('opportunities'));
create policy "admin adds service opportunities" on service_opportunities
  for insert with check (has_admin_section('opportunities'));
create policy "admin edits service opportunities" on service_opportunities
  for update using (has_admin_section('opportunities'))
  with check (has_admin_section('opportunities'));
create policy "lead admin deletes service opportunities" on service_opportunities
  for delete using (is_lead_admin());

drop policy "admin manages prayer_movements" on prayer_movements;
create policy "admin reads prayer_movements" on prayer_movements
  for select using (has_admin_section('prayer'));
create policy "admin adds prayer_movements" on prayer_movements
  for insert with check (has_admin_section('prayer'));
create policy "admin edits prayer_movements" on prayer_movements
  for update using (has_admin_section('prayer'))
  with check (has_admin_section('prayer'));
create policy "lead admin deletes prayer_movements" on prayer_movements
  for delete using (is_lead_admin());

drop policy "admin manages announcement images" on storage.objects;
create policy "admin manages announcement images" on storage.objects
  for all using (bucket_id = 'announcement-images' and has_admin_section('prayer'))
  with check (bucket_id = 'announcement-images' and has_admin_section('prayer'));

-- ── Books and authors ─────────────────────────────────────────────────────
drop policy "owner or admin reads own books" on books;
create policy "owner or admin reads own books" on books
  for select using (auth.uid() = author_id or has_admin_section('books'));

drop policy "owner or admin updates books" on books;
create policy "owner or admin updates books" on books
  for update using (auth.uid() = author_id or has_admin_section('books'));

drop policy "admin reads all manuscript files" on storage.objects;
create policy "admin reads all manuscript files" on storage.objects
  for select using (bucket_id = 'book-manuscripts' and has_admin_section('books'));

drop policy "admin manages author_applications" on author_applications;
create policy "admin manages author_applications" on author_applications
  for all using (has_admin_section('books'))
  with check (has_admin_section('books'));

create or replace function public.set_user_author(
  p_user_id uuid,
  p_is_author boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not has_admin_section('books') then
    raise exception 'admin access required';
  end if;

  update profiles set is_author = p_is_author where id = p_user_id;
end;
$$;

-- ── Reports ───────────────────────────────────────────────────────────────
-- Same functions as 0028 and 0033, now needing the Reports mandate.
create or replace function public.admin_engagement_report(
  p_start timestamptz,
  p_end timestamptz
)
returns table (
  new_signups bigint,
  active_users bigint,
  sessions_completed bigint,
  journeys_started bigint,
  journeys_completed bigint,
  commitments_created bigint,
  commitments_completed bigint,
  prayer_requests_count bigint,
  posts_count bigint,
  comments_count bigint,
  companion_messages_count bigint,
  gospel_prayers_count bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not has_admin_section('reports') then
    raise exception 'admin access required';
  end if;

  return query
  select
    (select count(*) from profiles pr
      where pr.created_at >= p_start and pr.created_at < p_end),
    (select count(distinct user_id) from (
      select user_id from session_completions
        where completed_at >= p_start and completed_at < p_end
      union
      select user_id from commitments
        where created_at >= p_start and created_at < p_end
      union
      select user_id from prayer_requests
        where created_at >= p_start and created_at < p_end
      union
      select user_id from posts
        where created_at >= p_start and created_at < p_end
      union
      select user_id from comments
        where created_at >= p_start and created_at < p_end
      union
      select user_id from companion_messages
        where created_at >= p_start and created_at < p_end
    ) as active_user_ids),
    (select count(*) from session_completions sc
      where sc.completed_at >= p_start and sc.completed_at < p_end),
    (select count(*) from journey_progress jp
      where jp.started_at >= p_start and jp.started_at < p_end),
    (select count(*) from journey_progress jp
      where jp.completed_at >= p_start and jp.completed_at < p_end),
    (select count(*) from commitments c
      where c.created_at >= p_start and c.created_at < p_end),
    (select count(*) from commitments c
      where c.completed_at >= p_start and c.completed_at < p_end),
    (select count(*) from prayer_requests pr
      where pr.created_at >= p_start and pr.created_at < p_end),
    (select count(*) from posts po
      where po.created_at >= p_start and po.created_at < p_end),
    (select count(*) from comments co
      where co.created_at >= p_start and co.created_at < p_end),
    (select count(*) from companion_messages cm
      where cm.created_at >= p_start and cm.created_at < p_end),
    (select count(*) from profiles gp
      where gp.gospel_prayer_at >= p_start and gp.gospel_prayer_at < p_end);
end;
$$;
create or replace function public.admin_usage_report(
  p_start timestamptz,
  p_end timestamptz
)
returns table (
  total_users bigint,
  users_in_period bigint,
  regular_users bigint,
  devotion_readers bigint,
  reminder_subscribers bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  -- p_end is exclusive; the window's last day is the period's last day, or
  -- today while the period is still running.
  v_last_day date := least(p_end - interval '1 microsecond', now())::date;
  v_window_start date := v_last_day - 29;
  v_window_end date := v_last_day + 1;
begin
  if not has_admin_section('reports') then
    raise exception 'admin access required';
  end if;

  return query
  with activity_days as (
    select user_id, visited_on as day from app_visits
    union
    select user_id, read_at::date from devotion_reads
    union
    select user_id, read_date from devotion_archive_reads
    union
    select user_id, completed_at::date from session_completions
    union
    select user_id, created_at::date from commitments
    union
    select user_id, created_at::date from prayer_requests
    union
    select user_id, created_at::date from posts
    union
    select user_id, created_at::date from comments
    union
    select user_id, created_at::date from companion_messages
  )
  select
    (select count(*) from profiles pr where pr.created_at < p_end),
    (select count(distinct ad.user_id) from activity_days ad
      where ad.day >= p_start::date and ad.day <= v_last_day),
    (select count(*) from (
      select ad.user_id from activity_days ad
        where ad.day >= v_window_start and ad.day < v_window_end
        group by ad.user_id
        having count(distinct ad.day) >= 8
    ) as regulars),
    (select count(distinct dr.user_id) from devotion_reads dr
      where dr.read_at >= p_start and dr.read_at < p_end),
    (select count(distinct ps.user_id) from push_subscriptions ps);
end;
$$;

-- ── Translations ──────────────────────────────────────────────────────────
-- Saving a journey, devotion or announcement translates it in the
-- background with the saving admin's session, so the content's own section
-- may write its translations too.
drop policy "admin manages journey translations" on public.journey_localizations;
create policy "admin manages journey translations" on public.journey_localizations
  for all using (has_admin_section('translations') or has_admin_section('journeys'))
  with check (has_admin_section('translations') or has_admin_section('journeys'));

drop policy "admin manages journey day translations" on public.journey_day_localizations;
create policy "admin manages journey day translations" on public.journey_day_localizations
  for all using (has_admin_section('translations') or has_admin_section('journeys'))
  with check (has_admin_section('translations') or has_admin_section('journeys'));

drop policy "admin manages devotion translations" on public.devotion_localizations;
create policy "admin manages devotion translations" on public.devotion_localizations
  for all using (has_admin_section('translations') or has_admin_section('devotions'))
  with check (has_admin_section('translations') or has_admin_section('devotions'));

drop policy "admin manages announcement translations" on public.announcement_localizations;
create policy "admin manages announcement translations" on public.announcement_localizations
  for all using (has_admin_section('translations') or has_admin_section('prayer'))
  with check (has_admin_section('translations') or has_admin_section('prayer'));

drop policy "admin reads localization events" on public.localization_events;
create policy "admin reads localization events" on public.localization_events
  for select using (has_admin_section('translations'));

-- Automatic translation (run when content is saved) reads the glossary;
-- only the Translations section edits it.
drop policy "admin manages glossary" on public.glossary_terms;
create policy "admin reads glossary" on public.glossary_terms
  for select using (has_admin_section('translations') or has_admin_section('journeys')
                    or has_admin_section('devotions') or has_admin_section('prayer'));
create policy "admin adds glossary terms" on public.glossary_terms
  for insert with check (has_admin_section('translations'));
create policy "admin edits glossary terms" on public.glossary_terms
  for update using (has_admin_section('translations'))
  with check (has_admin_section('translations'));
create policy "admin deletes glossary terms" on public.glossary_terms
  for delete using (has_admin_section('translations'));

-- ── Approval rules (triggers) ─────────────────────────────────────────────
create or replace function public.guard_journey_publishing()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if needs_lead_approval() and (
    (tg_op = 'INSERT' and new.status <> 'draft')
    or (tg_op = 'UPDATE' and new.status is distinct from old.status)
  ) then
    raise exception 'publishing or unpublishing a journey needs lead admin approval';
  end if;
  return new;
end;
$$;

create trigger journeys_guard_publishing
  before insert or update on public.journeys
  for each row execute function public.guard_journey_publishing();

create or replace function public.guard_devotion_publishing()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if needs_lead_approval() and new.publish_date is not null and (
    tg_op = 'INSERT' or new.publish_date is distinct from old.publish_date
  ) then
    raise exception 'setting a devotion publish date needs lead admin approval';
  end if;
  return new;
end;
$$;

create trigger devotions_guard_publishing
  before insert or update on public.devotions
  for each row execute function public.guard_devotion_publishing();

-- Announcements: going live, and any edit while live, need a Lead admin.
-- Taking a live one down (archiving, nothing else changed) doesn't.
create or replace function public.guard_announcement_publishing()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not needs_lead_approval() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'active' then
      raise exception 'putting an announcement live needs lead admin approval';
    end if;
    return new;
  end if;

  if new.status = 'active' and old.status is distinct from 'active' then
    raise exception 'putting an announcement live needs lead admin approval';
  end if;

  if old.status = 'active' and not (
    new.status = 'archived'
    and (to_jsonb(new) - 'status' - 'content_version')
        = (to_jsonb(old) - 'status' - 'content_version')
  ) then
    raise exception 'editing a live announcement needs lead admin approval';
  end if;

  return new;
end;
$$;

create trigger prayer_movements_guard_publishing
  before insert or update on public.prayer_movements
  for each row execute function public.guard_announcement_publishing();

-- Books: authors may only save a draft or submit for review. Admins
-- reviewing books (approve, reject, ask for changes) need the Books
-- mandate; publishing, unpublishing or repricing someone else's book needs
-- a Lead admin.
create or replace function public.guard_book_changes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null or is_lead_admin() then
    return new;
  end if;

  if has_admin_section('books') and (tg_op = 'UPDATE' and auth.uid() <> old.author_id) then
    if new.status is distinct from old.status
       and (new.status in ('published', 'unpublished') or old.status = 'published') then
      raise exception 'publishing or unpublishing a book needs lead admin approval';
    end if;
    if new.price_cents is distinct from old.price_cents then
      raise exception 'changing a book price needs lead admin approval';
    end if;
    return new;
  end if;

  -- The author (or anyone else the row policies let through).
  if (tg_op = 'INSERT' or new.status is distinct from old.status)
     and new.status not in ('draft', 'pending_review') then
    raise exception 'authors can only save a draft or submit for review';
  end if;

  return new;
end;
$$;

create trigger books_guard_changes
  before insert or update on public.books
  for each row execute function public.guard_book_changes();
