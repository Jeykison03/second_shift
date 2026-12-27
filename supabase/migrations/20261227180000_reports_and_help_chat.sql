-- Reports from the seller side, and the help chat: ready-made answers plus messages to the SecondShift team.

-- ---------------------------------------------------------------------
-- Reports: also about someone who can't be picked from a list, or about the website itself
-- ---------------------------------------------------------------------
alter table public.reports add column about text check (char_length(about) between 2 and 200);

alter table public.reports drop constraint reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in
  ('fraud', 'stolen_goods', 'misleading', 'data_not_wiped', 'spam', 'inappropriate', 'no_show', 'abusive', 'bug', 'other'));

alter table public.reports drop constraint reports_target_check;
alter table public.reports add constraint reports_target_check
  check (listing_id is not null or company_id is not null or about is not null or reason = 'bug');

-- ---------------------------------------------------------------------
-- Ready-made answers. Admins edit them on the admin side; the chat finds them by their keywords.
-- ---------------------------------------------------------------------
create table public.help_answers (
  id         uuid primary key default gen_random_uuid(),
  question   text not null check (char_length(question) between 3 and 200),
  keywords   text[] not null default '{}' check (cardinality(keywords) <= 40),
  answer     text not null check (char_length(answer) between 3 and 2000),
  link       text check (link ~ '^/[a-z0-9/-]*$'),   -- page inside the app, e.g. /seller/verification
  position   int not null default 100,                -- lowest numbers are suggested when the chat opens
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on public.help_answers
  for each row execute function private.set_updated_at();
alter table public.help_answers enable row level security;

-- ---------------------------------------------------------------------
-- Chat with the team: one conversation per user
-- ---------------------------------------------------------------------
create table public.support_threads (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  status          text not null default 'waiting' check (status in ('waiting', 'answered', 'closed')),
  last_message    text not null,
  last_message_at timestamptz not null default now(),
  last_reply_at   timestamptz,          -- last message from the team
  user_read_at    timestamptz,          -- when the user last looked at the conversation
  created_at      timestamptz not null default now()
);
create index support_threads_status_idx on public.support_threads (status, last_message_at);

create table public.support_messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.support_threads (user_id) on delete cascade,
  from_admin boolean not null,
  sender_id  uuid references auth.users (id) on delete set null,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index support_messages_thread_idx on public.support_messages (user_id, created_at);

alter table public.support_threads  enable row level security;
alter table public.support_messages enable row level security;

revoke all on public.help_answers, public.support_threads, public.support_messages from anon, authenticated;
grant select on public.help_answers to anon, authenticated;
grant insert, update, delete on public.help_answers to authenticated;
grant select on public.support_threads, public.support_messages to authenticated;

create policy "help_answers: everyone reads active ones"
  on public.help_answers for select to anon, authenticated using (is_active);
create policy "help_answers: platform admins read all"
  on public.help_answers for select to authenticated using (private.is_platform_admin());
create policy "help_answers: platform admins add"
  on public.help_answers for insert to authenticated with check (private.is_platform_admin());
create policy "help_answers: platform admins edit"
  on public.help_answers for update to authenticated
  using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy "help_answers: platform admins delete"
  on public.help_answers for delete to authenticated using (private.is_platform_admin());

create policy "support_threads: own or platform admin read"
  on public.support_threads for select to authenticated
  using (user_id = (select auth.uid()) or private.is_platform_admin());
create policy "support_messages: own or platform admin read"
  on public.support_messages for select to authenticated
  using (user_id = (select auth.uid()) or private.is_platform_admin());

-- Messages are only written through these functions. Suspended users may still write, so they can clear things up.
create or replace function public.send_support_message(p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
begin
  if v_user is null then raise exception 'Sign in to write to our team' using errcode = '42501'; end if;
  if private.is_platform_admin() then raise exception 'Admins answer chats on the admin side'; end if;
  if char_length(v_body) not between 1 and 2000 then raise exception 'Write a message of up to 2000 characters'; end if;
  if (select count(*) from public.support_messages
       where user_id = v_user and not from_admin and created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'Too many messages. Please wait a few minutes.';
  end if;

  insert into public.support_threads (user_id, last_message, user_read_at)
  values (v_user, left(v_body, 200), now())
  on conflict (user_id) do update
    set status = 'waiting', last_message = excluded.last_message, last_message_at = now(), user_read_at = now();
  insert into public.support_messages (user_id, from_admin, sender_id, body) values (v_user, false, v_user, v_body);
end $$;

create or replace function public.mark_support_read()
returns void language sql security definer set search_path = '' as $$
  update public.support_threads set user_read_at = now() where user_id = auth.uid();
$$;

create or replace function public.admin_reply_support(p_user_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  perform private.require_admin();
  if char_length(v_body) not between 1 and 2000 then raise exception 'Write a message of up to 2000 characters'; end if;
  update public.support_threads
     set status = 'answered', last_message = left(v_body, 200), last_message_at = now(), last_reply_at = now()
   where user_id = p_user_id;
  if not found then raise exception 'Conversation not found'; end if;
  insert into public.support_messages (user_id, from_admin, sender_id, body) values (p_user_id, true, auth.uid(), v_body);
end $$;

create or replace function public.admin_close_support(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.support_threads set status = 'closed' where user_id = p_user_id;
  if not found then raise exception 'Conversation not found'; end if;
end $$;

-- ---------------------------------------------------------------------
-- Admin functions that need to know about the above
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
    'open_reports',          (select count(*) from public.reports where status in ('open', 'reviewing')),
    'waiting_chats',         (select count(*) from public.support_threads where status = 'waiting')
  );
end $$;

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
                      (select name from public.companies where id = r.company_id),
                      r.about, 'the website');

  if p_status in ('resolved', 'dismissed') and p_status <> r.status and r.reporter_id is not null then
    insert into public.notifications (user_id, type, title, body)
    values (r.reporter_id, 'report_' || p_status::text, 'We reviewed your report about ' || v_label, nullif(btrim(p_note), ''));
  end if;
  perform private.log_admin_action('report_' || p_status::text, 'report', p_id, v_label, p_note);
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and (p.proname like 'admin\_%' or p.proname in ('send_support_message', 'mark_support_read')) loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- First set of answers (edit them later on the admin side under "Chat answers")
-- ---------------------------------------------------------------------
insert into public.help_answers (position, question, keywords, answer, link) values
(10, 'How do I sell a device?', array['sell', 'selling', 'create listing', 'new listing', 'add listing', 'post ad', 'add product', 'upload product', 'publish'],
  'Sign up as a seller, then press New listing. Add photos, the condition and your price, and confirm that you own the device and removed all data. Buyers see it as soon as you publish.', '/seller/listings/new'),
(20, 'How do I get the verified badge?', array['verify', 'verified', 'verification', 'badge', 'get verified', 'trust'],
  'Open Verification in the seller menu. Fill in your company details and upload an official document. Our team checks it, usually within 1–2 working days. You can keep selling in the meantime.', '/seller/verification'),
(30, 'How do auctions work?', array['auction', 'bid', 'bidding', 'highest bid', 'starting bid'],
  'Choose Auction when you create a listing. You set a starting bid, a minimum increase and an end time between 1 hour and 30 days. Once someone bids, these can''t be changed anymore.', '/seller/listings/new'),
(40, 'How do I report a problem?', array['report', 'complain', 'complaint', 'scam', 'fraud', 'fake', 'cheated', 'abuse', 'stolen'],
  'Open Report a problem in the seller menu. Tell us who or what it is about and what happened. You can see the status and our answer on the same page.', '/seller/reports'),
(50, 'Which documents do I need for verification?', array['document', 'documents', 'certificate', 'br certificate', 'business registration', 'tin', 'vat', 'papers', 'upload document'],
  'One of these is enough: Business Registration (BR) certificate, Certificate of Incorporation, TIN certificate or VAT registration certificate. Make sure the text is readable and the company name matches your profile.', '/seller/verification'),
(60, 'Why was my verification rejected?', array['rejected', 'verification rejected', 'declined', 'refused', 'not approved', 'verification failed'],
  'The reason is shown on your Verification page. Usually the document wasn''t readable or the name or number didn''t match your profile. Correct it and submit again.', '/seller/verification'),
(70, 'How does payment work?', array['pay', 'payment', 'payments', 'paid', 'money', 'card', 'bank transfer', 'cash', 'invoice'],
  'SecondShift doesn''t take payments online. Buyer and seller agree on the payment themselves, for example at pickup or by invoice.', null),
(80, 'How does pickup work?', array['pickup', 'pick up', 'collect', 'delivery', 'deliver', 'shipping', 'address', 'location'],
  'Sellers save their addresses under Pickup locations and choose one for each listing. Buyer and seller agree on the time themselves.', '/seller/pickup-locations'),
(90, 'How do I change, pause or delete a listing?', array['edit', 'edit listing', 'change price', 'update listing', 'pause', 'delete listing', 'remove listing', 'hide'],
  'Go to My listings. Press Edit to change a listing. In the menu next to it you can pause it, so buyers don''t see it, or delete it.', '/seller'),
(100, 'Why was my listing removed?', array['listing removed', 'listing was removed', 'listing disappeared', 'taken down', 'my listing gone'],
  'Our team removes listings that break the rules. Click the listing on your dashboard to read the reason. If you think it''s a mistake, write to our team here in the chat.', '/seller'),
(110, 'How do I remove my data before selling?', array['data', 'wipe', 'erase', 'format', 'factory reset', 'delete data', 'hard drive', 'privacy'],
  'Every device must be wiped before you sell it. Use certified erasure software, the secure erase function of the drive or a factory reset, or take the drive out. You confirm this when you publish.', null),
(120, 'I forgot my password', array['password', 'forgot password', 'reset password', 'cant login', 'cannot sign in', 'login problem'],
  'Press Sign in, then "Forgot password?". We send you an email to set a new one.', '/forgot-password'),
(130, 'I didn''t get the confirmation email', array['confirmation email', 'code', 'email code', 'no email', 'verification code', 'confirm email', 'otp'],
  'Check your spam folder first. If it isn''t there, sign in with your email and password again and we send a new one.', '/login'),
(140, 'How do I buy a device?', array['buy', 'buying', 'purchase', 'order', 'browse', 'shop'],
  'The buying side is still being built and opens soon. You can already sign up as a buyer.', '/register'),
(150, 'Why is my account suspended?', array['suspended', 'account suspended', 'blocked', 'banned', 'locked'],
  'Our team suspends accounts after repeated or serious reports. You see the reason when you sign in. Write to our team here in the chat to clear it up.', null);
