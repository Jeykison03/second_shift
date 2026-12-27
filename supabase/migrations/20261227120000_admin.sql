-- Admin side: review verifications, handle reports, suspend users, remove listings.
--
-- Who is an admin is decided ONLY by public.platform_admins. There is no policy that lets
-- the app write to it, so nobody can register as an admin. Add one in the SQL editor:
--   insert into public.platform_admins (user_id)
--   select id from auth.users where email = 'person@example.com';
--
-- Every admin action goes through a function below, which checks the caller and writes
-- to the activity log.

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.user_suspensions (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  reason       text not null check (char_length(reason) between 3 and 500),
  suspended_by uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.user_suspensions enable row level security;

create table public.admin_actions (
  id           uuid primary key default gen_random_uuid(),
  admin_id     uuid references auth.users (id) on delete set null,
  action       text not null,
  target_type  text not null check (target_type in ('user', 'company', 'listing', 'report')),
  target_id    uuid not null,
  target_label text,
  note         text,
  created_at   timestamptz not null default now()
);
create index admin_actions_created_idx on public.admin_actions (created_at desc);
alter table public.admin_actions enable row level security;

alter table public.listings
  add column removed_reason text check (char_length(removed_reason) <= 500);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function private.is_suspended()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_suspensions where user_id = (select auth.uid()));
$$;

create or replace function private.require_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'Only platform admins can do this' using errcode = '42501';
  end if;
end $$;

create or replace function private.log_admin_action(
  p_action text, p_type text, p_id uuid, p_label text, p_note text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_actions (admin_id, action, target_type, target_id, target_label, note)
  values (auth.uid(), p_action, p_type, p_id, p_label, nullif(btrim(p_note), ''));
$$;

revoke execute on function private.log_admin_action(text, text, uuid, text, text) from public, anon, authenticated;
grant execute on function private.is_suspended() to anon, authenticated;

-- ---------------------------------------------------------------------
-- Read access
-- ---------------------------------------------------------------------
revoke all on public.user_suspensions, public.admin_actions from anon, authenticated;
grant select on public.user_suspensions, public.admin_actions to authenticated;

create policy "user_suspensions: own or platform admin read"
  on public.user_suspensions for select to authenticated
  using (user_id = (select auth.uid()) or private.is_platform_admin());

create policy "admin_actions: platform admins read"
  on public.admin_actions for select to authenticated
  using (private.is_platform_admin());

create policy "company_members: platform admins read"
  on public.company_members for select to authenticated
  using (private.is_platform_admin());

-- ---------------------------------------------------------------------
-- Suspended users keep read access but cannot trade, write or change listings.
-- Restrictive policies are combined with AND on top of the existing ones.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'listings', 'listing_bids', 'listing_photos', 'companies', 'conversations', 'messages',
    'purchase_requests', 'reviews', 'reports', 'wanted_requests', 'seller_verifications'
  ] loop
    execute format(
      'create policy %I on public.%I as restrictive for insert to authenticated with check (not (select private.is_suspended()))',
      t || ': not while suspended (insert)', t);
  end loop;
  foreach t in array array['listings', 'companies', 'purchase_requests'] loop
    execute format(
      'create policy %I on public.%I as restrictive for update to authenticated using (not (select private.is_suspended()))',
      t || ': not while suspended (update)', t);
  end loop;
end $$;

create policy "listings: not while suspended (delete)"
  on public.listings as restrictive for delete to authenticated
  using (not (select private.is_suspended()));

-- ---------------------------------------------------------------------
-- A seller cannot bring back a listing that an admin removed.
-- (Admin functions run as the owner, so they pass.)
-- ---------------------------------------------------------------------
create or replace function private.guard_removed_listing()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    new.removed_reason := null;
    if new.status = 'removed' then raise exception 'Only platform admins can remove listings'; end if;
    return new;
  end if;
  new.removed_reason := old.removed_reason;
  if old.status = 'removed' and new.status <> 'removed' then
    raise exception 'This listing was removed by SecondShift and cannot be published again';
  end if;
  if new.status = 'removed' and old.status <> 'removed' then
    raise exception 'Only platform admins can remove listings';
  end if;
  return new;
end $$;

create trigger guard_removed_listing
  before insert or update on public.listings
  for each row execute function private.guard_removed_listing();

-- ---------------------------------------------------------------------
-- Overview numbers
-- ---------------------------------------------------------------------
create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'users',                 (select count(*) from public.profiles),
    'sellers',               (select count(*) from public.profiles where account_type = 'seller'),
    'buyers',                (select count(*) from public.profiles where account_type = 'buyer'),
    'new_users',             (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'suspended',             (select count(*) from public.user_suspensions),
    'companies',             (select count(*) from public.companies),
    'verified_companies',    (select count(*) from public.companies where verification_status = 'verified'),
    'pending_verifications', (select count(*) from public.seller_verifications where status = 'pending'),
    'active_listings',       (select count(*) from public.listings where status = 'active'),
    'active_auctions',       (select count(*) from public.listings
                               where status = 'active' and sale_type = 'auction' and auction_ends_at > now()),
    'removed_listings',      (select count(*) from public.listings where status = 'removed'),
    'open_reports',          (select count(*) from public.reports where status in ('open', 'reviewing'))
  );
end $$;

-- ---------------------------------------------------------------------
-- Users (emails live in auth.users, which the app cannot read directly)
-- ---------------------------------------------------------------------
create or replace function public.admin_list_users(
  p_search text default '', p_filter text default 'all', p_limit int default 20, p_offset int default 0)
returns table (
  id uuid, full_name text, email text, phone text, account_type text, created_at timestamptz,
  last_sign_in_at timestamptz, email_confirmed boolean, is_admin boolean,
  suspended_at timestamptz, suspended_reason text, companies jsonb, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text := lower(btrim(coalesce(p_search, '')));
begin
  perform private.require_admin();
  return query
  select p.id, p.full_name, u.email::text, p.phone, p.account_type, p.created_at,
         u.last_sign_in_at, u.email_confirmed_at is not null, a.user_id is not null,
         s.created_at, s.reason,
         coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', m.role,
                                                       'verification_status', c.verification_status) order by c.name)
                     from public.company_members m join public.companies c on c.id = m.company_id
                    where m.user_id = p.id), '[]'::jsonb),
         count(*) over ()
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.platform_admins a on a.user_id = p.id
    left join public.user_suspensions s on s.user_id = p.id
   where (v_q = ''
          or position(v_q in lower(coalesce(p.full_name, ''))) > 0
          or position(v_q in lower(coalesce(u.email, ''))) > 0
          or exists (select 1 from public.company_members m join public.companies c on c.id = m.company_id
                      where m.user_id = p.id and position(v_q in lower(c.name)) > 0))
     and case p_filter
           when 'seller'    then p.account_type = 'seller'
           when 'buyer'     then p.account_type = 'buyer'
           when 'suspended' then s.user_id is not null
           when 'admin'     then a.user_id is not null
           else true end
   order by p.created_at desc, p.id
   limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;

-- Suspend: the user can no longer trade, and live listings of companies they own are paused.
create or replace function public.admin_suspend_user(p_user_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform private.require_admin();
  if exists (select 1 from public.platform_admins where user_id = p_user_id) then
    raise exception 'Admins cannot be suspended';
  end if;
  select full_name into v_name from public.profiles where id = p_user_id;
  if not found then raise exception 'User not found'; end if;

  insert into public.user_suspensions (user_id, reason, suspended_by)
  values (p_user_id, btrim(p_reason), auth.uid())
  on conflict (user_id) do update set reason = excluded.reason, suspended_by = excluded.suspended_by;

  update public.listings l set status = 'archived'
   where l.status = 'active'
     and exists (select 1 from public.company_members m
                  where m.company_id = l.company_id and m.user_id = p_user_id and m.role = 'owner');

  perform private.log_admin_action('user_suspended', 'user', p_user_id, v_name, p_reason);
end $$;

create or replace function public.admin_reactivate_user(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.user_suspensions where user_id = p_user_id;
  if not found then raise exception 'This user is not suspended'; end if;
  perform private.log_admin_action('user_reactivated', 'user', p_user_id,
    (select full_name from public.profiles where id = p_user_id));
end $$;

-- ---------------------------------------------------------------------
-- Verifications (the existing trigger updates the badge and notifies the company)
-- ---------------------------------------------------------------------
create or replace function public.admin_review_verification(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.seller_verifications%rowtype;
begin
  perform private.require_admin();
  select * into v from public.seller_verifications where id = p_id for update;
  if not found then raise exception 'Verification not found'; end if;
  if v.status <> 'pending' then raise exception 'This verification was already reviewed'; end if;
  if p_approve is null then raise exception 'Choose approve or reject'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then
    raise exception 'Tell the company why it was rejected';
  end if;

  update public.seller_verifications
     set status = case when p_approve then 'verified' else 'rejected' end::public.verification_status,
         reviewer_notes = nullif(btrim(p_note), '')
   where id = p_id;

  perform private.log_admin_action(
    case when p_approve then 'verification_approved' else 'verification_rejected' end,
    'company', v.company_id, (select name from public.companies where id = v.company_id), p_note);
end $$;

-- Take the verified badge away again.
create or replace function public.admin_revoke_verification(p_company_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  select name into v_name from public.companies
   where id = p_company_id and verification_status = 'verified' for update;
  if not found then raise exception 'This company is not verified'; end if;

  update public.seller_verifications set status = 'rejected', reviewer_notes = btrim(p_reason),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = (select id from public.seller_verifications
                where company_id = p_company_id and status = 'verified'
                order by created_at desc limit 1);
  update public.companies set verification_status = 'rejected', verified_at = null where id = p_company_id;

  perform private.log_admin_action('verification_revoked', 'company', p_company_id, v_name, p_reason);
end $$;

-- ---------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------
create or replace function public.admin_remove_listing(p_listing_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.listings%rowtype;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  select * into l from public.listings where id = p_listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if l.status = 'removed' then raise exception 'This listing is already removed'; end if;

  update public.listings set status = 'removed', removed_reason = btrim(p_reason) where id = p_listing_id;
  perform private.notify_company(l.company_id, 'listing_removed', 'Your listing was removed: ' || l.title,
    btrim(p_reason), '/seller');
  perform private.log_admin_action('listing_removed', 'listing', p_listing_id, l.title, p_reason);
end $$;

-- Restored listings come back paused, so the seller decides when to publish again.
create or replace function public.admin_restore_listing(p_listing_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.listings%rowtype;
begin
  perform private.require_admin();
  select * into l from public.listings where id = p_listing_id and status = 'removed' for update;
  if not found then raise exception 'This listing is not removed'; end if;

  update public.listings set status = 'archived', removed_reason = null where id = p_listing_id;
  perform private.notify_company(l.company_id, 'listing_restored', 'Your listing was restored: ' || l.title,
    'It is paused. You can publish it again from your dashboard.', '/seller');
  perform private.log_admin_action('listing_restored', 'listing', p_listing_id, l.title);
end $$;

-- ---------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------
create or replace function public.admin_update_report(p_id uuid, p_status public.report_status, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reports%rowtype;
  v_label text;
begin
  perform private.require_admin();
  select * into r from public.reports where id = p_id for update;
  if not found then raise exception 'Report not found'; end if;

  update public.reports
     set status = p_status,
         admin_notes = nullif(btrim(p_note), ''),
         resolved_at = case when p_status in ('resolved', 'dismissed') then now() end
   where id = p_id;

  v_label := coalesce((select title from public.listings where id = r.listing_id),
                      (select name from public.companies where id = r.company_id));

  if p_status in ('resolved', 'dismissed') and p_status <> r.status and r.reporter_id is not null then
    insert into public.notifications (user_id, type, title, body)
    values (r.reporter_id, 'report_' || p_status::text, 'We reviewed your report about ' || v_label, nullif(btrim(p_note), ''));
  end if;
  perform private.log_admin_action('report_' || p_status::text, 'report', p_id, v_label, p_note);
end $$;

-- ---------------------------------------------------------------------
-- Only signed-in users may call these; each one then checks for an admin.
-- ---------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'admin\_%' loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
