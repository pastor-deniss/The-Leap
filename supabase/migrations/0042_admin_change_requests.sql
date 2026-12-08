-- The Leap — Lead admin approval for significant changes.
--
-- When an admin who isn't a Lead admin deletes, publishes or unpublishes
-- content (including giving a devotion a publish date), changes a book's
-- price, puts an announcement live or edits a live one, the change
-- isn't made: it is saved here as a request, and a Lead admin approves
-- (the change is then made) or declines it from the Approvals tab.
--
-- Kinds match src/lib/admin-approvals.ts.

create table public.admin_change_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'delete_journey', 'publish_journey', 'unpublish_journey',
    'delete_devotion', 'publish_devotion',
    'activate_announcement', 'edit_live_announcement', 'delete_announcement',
    'publish_book', 'unpublish_book', 'book_price',
    'delete_church', 'delete_opportunity'
  )),
  target_id uuid not null,
  -- The item's title when the request was made, so the request still
  -- reads sensibly if the item is renamed or gone.
  target_label text,
  payload jsonb not null default '{}',
  requested_by uuid not null default auth.uid()
    references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- One open request per change: asking again leaves the first one waiting.
create unique index admin_change_requests_one_pending
  on public.admin_change_requests (kind, target_id)
  where status = 'pending';

alter table public.admin_change_requests enable row level security;

create policy "lead admins and requesters read change requests"
  on public.admin_change_requests for select
  using (is_lead_admin() or requested_by = auth.uid());

create policy "admins request changes"
  on public.admin_change_requests for insert
  with check (is_admin() and requested_by = auth.uid() and status = 'pending');

-- Only a Lead admin can change a request (approve or decline it). The
-- requester can't edit it afterwards, so what a Lead admin approves is
-- exactly what they saw.
create policy "lead admins decide change requests"
  on public.admin_change_requests for update
  using (is_lead_admin())
  with check (is_lead_admin());
