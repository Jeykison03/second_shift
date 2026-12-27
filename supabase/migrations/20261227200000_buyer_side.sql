-- Buyer side: private buyers, requests with offers, chat between buyer and seller,
-- deal terms (pickup, payment, testing), auction winners, and privacy fixes.
--
-- Orders and deal terms are only written by the functions below. They check who is calling,
-- lock the rows, reserve stock and leave a line in the chat, which also notifies the other side.

-- ---------------------------------------------------------------------
-- Private buyers: conversations and orders are between companies, so a person without
-- a company gets a hidden "personal" one the first time they contact a seller.
-- ---------------------------------------------------------------------
alter table public.companies add column is_personal boolean not null default false;

create or replace function private.guard_personal_company()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    -- a private buyer may become a company, never the other way round
    new.is_personal := case when tg_op = 'INSERT' then false else old.is_personal and new.is_personal end;
  end if;
  return new;
end $$;
create trigger guard_personal_company before insert or update on public.companies
  for each row execute function private.guard_personal_company();

create or replace function private.shares_conversation(p_company_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    where (c.buyer_company_id = p_company_id and private.is_company_member(c.seller_company_id))
       or (c.seller_company_id = p_company_id and private.is_company_member(c.buyer_company_id)));
$$;

-- Names of private buyers are only visible to the sellers they talk to.
drop policy "companies: public read" on public.companies;
create policy "companies: public read, private buyers hidden"
  on public.companies for select to anon, authenticated
  using (not is_personal or private.is_company_member(id) or private.shares_conversation(id) or private.is_platform_admin());

-- Profiles hold phone numbers: own profile only (admins see all).
-- The other side of an accepted order gets name and phone from order_contact().
drop policy "profiles: signed-in users can read" on public.profiles;
create policy "profiles: own or platform admin read"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.is_platform_admin());

create or replace function private.sync_personal_company()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.companies c set name = left(btrim(new.full_name), 120)
   where c.is_personal and c.created_by = new.id and char_length(btrim(coalesce(new.full_name, ''))) >= 2;
  return new;
end $$;
create trigger sync_personal_company after update of full_name on public.profiles
  for each row execute function private.sync_personal_company();

create or replace function private.buying_company(p_user uuid, p_company_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('buying_company'), hashtext(p_user::text)); -- two tabs must not create two
  select company_id into v_id from public.company_members
   where user_id = p_user and (p_company_id is null or company_id = p_company_id)
   order by created_at limit 1;
  if v_id is null and p_company_id is not null then raise exception 'You are not a member of this company'; end if;
  if v_id is null then
    insert into public.companies (name, is_personal, is_seller, is_buyer, created_by)
    select case when char_length(btrim(coalesce(p.full_name, ''))) >= 2 then left(btrim(p.full_name), 120) else 'Private buyer' end,
           true, false, true, p.id
      from public.profiles p where p.id = p_user
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------
alter table public.conversations
  add column listing_title text,          -- still readable when the listing is deleted
  add column last_message  text;

alter table public.messages
  add column kind text not null default 'text' check (kind in ('text', 'event'));

alter table public.purchase_requests
  add column asking_unit_price_cents  int,                  -- price incl. volume discount when requested
  add column counter_unit_price_cents int check (counter_unit_price_cents > 0),
  add column total_cents              bigint,
  add column is_auction               boolean not null default false;
create unique index purchase_requests_one_open on public.purchase_requests (conversation_id)
  where status in ('pending', 'accepted');
create unique index purchase_requests_one_auction on public.purchase_requests (listing_id) where is_auction;

-- A "pickup" row holds the terms both sides agree on.
alter table public.pickups
  add column place            text check (char_length(place) between 3 and 200),   -- when it isn't a saved pickup location
  add column payment_method   text check (payment_method in ('cash', 'bank_transfer', 'cheque', 'lankaqr', 'invoice')),
  add column inspection       text check (inspection in ('at_pickup', 'before_payment', 'none')),
  add column proposed_by_side text check (proposed_by_side in ('buyer', 'seller'));
create unique index pickups_one_open on public.pickups (purchase_request_id) where status in ('proposed', 'confirmed');

-- ---------------------------------------------------------------------
-- Only the functions below write orders, terms and conversations.
-- ---------------------------------------------------------------------
drop trigger handle_purchase_request on public.purchase_requests;
drop trigger handle_pickup on public.pickups;
drop function private.handle_purchase_request();
drop function private.handle_pickup();
revoke insert, update, delete on public.purchase_requests, public.pickups, public.conversations from anon, authenticated;

drop policy "messages: participants send as themselves" on public.messages;
create policy "messages: participants send as themselves"
  on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and read_at is null and kind = 'text'
              and char_length(btrim(body)) > 0
              and private.is_conversation_participant(conversation_id));

-- People who talk about a listing can still open it after it was paused.
create or replace function private.has_conversation_about(p_listing_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
                 where c.listing_id = p_listing_id and private.is_company_member(c.buyer_company_id));
$$;
create policy "listings: buyers in a conversation read"
  on public.listings for select to authenticated using (private.has_conversation_about(id));

create or replace function private.can_view_listing(p_listing_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.listings l
    where l.id = p_listing_id
      and (l.status in ('active', 'reserved', 'sold')
           or private.is_company_member(l.company_id)
           or private.has_conversation_about(l.id)
           or private.is_platform_admin()));
$$;

-- Deleting a listing would delete its orders and their reviews.
create or replace function private.keep_ordered_listing()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.purchase_requests where listing_id = old.id and status in ('accepted', 'completed')) then
    raise exception 'This listing has orders, so it can''t be deleted. Pause it instead.';
  end if;
  return old;
end $$;
create trigger keep_ordered_listing before delete on public.listings
  for each row when (pg_trigger_depth() = 0) execute function private.keep_ordered_listing();

-- ---------------------------------------------------------------------
-- Notifications: one unread entry per topic instead of one per message
-- ---------------------------------------------------------------------
create or replace function private.push(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set title = p_title, body = p_body, created_at = now()
   where user_id = p_user and type = p_type and link = p_link and read_at is null;
  if not found then
    insert into public.notifications (user_id, type, title, body, link) values (p_user, p_type, p_title, p_body, p_link);
  end if;
end $$;

create or replace function private.on_new_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c        public.conversations%rowtype;
  v_buyer  boolean;
  v_from   text;
  m        record;
begin
  update public.conversations
     set last_message_at = new.created_at, last_message = left(coalesce(new.body, 'Sent an attachment'), 200)
   where id = new.conversation_id returning * into c;
  v_buyer := exists (select 1 from public.company_members where company_id = c.buyer_company_id and user_id = new.sender_id);
  select name into v_from from public.companies where id = case when v_buyer then c.buyer_company_id else c.seller_company_id end;

  for m in select user_id from public.company_members
            where company_id = case when v_buyer then c.seller_company_id else c.buyer_company_id end loop
    perform private.push(m.user_id,
      case when new.kind = 'event' then 'order_update' else 'new_message' end,
      case when new.kind = 'event' then coalesce(c.listing_title, 'Your order') else 'New message from ' || v_from end,
      left(coalesce(new.body, 'Sent an attachment'), 140),
      case when v_buyer then '/seller' else '/buyer' end || '/messages/' || c.id);
  end loop;
  return new;
end $$;

create or replace function private.on_new_bid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l public.listings%rowtype;
  v_previous uuid;
  m record;
begin
  select * into l from public.listings where id = new.listing_id;
  select bidder_id into v_previous from public.listing_bids
   where listing_id = new.listing_id and id <> new.id order by amount_cents desc limit 1;
  if v_previous is distinct from new.bidder_id and v_previous is not null then
    perform private.push(v_previous, 'outbid', 'You were outbid', l.title || ' is now at ' || private.rupees(new.amount_cents),
      '/buyer/orders?tab=bids&item=' || l.id);
  end if;
  for m in select user_id from public.company_members where company_id = l.company_id loop
    perform private.push(m.user_id, 'new_bid', 'New bid of ' || private.rupees(new.amount_cents), l.title, '/seller?view=' || l.id);
  end loop;
  return new;
end $$;
create trigger on_new_bid after insert on public.listing_bids
  for each row execute function private.on_new_bid();

create or replace function private.on_new_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.purchase_requests%rowtype;
  m record;
begin
  select * into r from public.purchase_requests where id = new.purchase_request_id;
  for m in select user_id from public.company_members where company_id = new.reviewed_company_id loop
    perform private.push(m.user_id, 'new_review', 'You got a ' || new.rating || '-star review', new.comment,
      case when new.reviewed_company_id = r.seller_company_id then '/seller' else '/buyer' end || '/messages/' || r.conversation_id);
  end loop;
  return new;
end $$;
create trigger on_new_review after insert on public.reviews
  for each row execute function private.on_new_review();

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function private.rupees(p_cents bigint)
returns text language sql immutable set search_path = '' as $$
  select 'Rs. ' || case when p_cents % 100 = 0 then to_char(p_cents / 100, 'FM999,999,999,990')
                        else to_char(p_cents / 100.0, 'FM999,999,999,990.00') end;
$$;

create or replace function private.require_trader()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to do this' using errcode = '42501'; end if;
  if private.is_platform_admin() then raise exception 'Admin accounts cannot sell or buy. Use a separate account.'; end if;
  if private.is_suspended() then raise exception 'Your account is suspended'; end if;
  return v_user;
end $$;

create or replace function private.say(p_conversation uuid, p_kind text, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into public.messages (conversation_id, sender_id, kind, body, created_at)
  values (p_conversation, auth.uid(), p_kind, p_body, clock_timestamp());
$$;

create or replace function private.open_conversation(p_listing_id uuid, p_buyer_company uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from public.conversations where listing_id = p_listing_id and buyer_company_id = p_buyer_company;
  if v_id is null then
    insert into public.conversations (listing_id, buyer_company_id, seller_company_id, listing_title)
    select l.id, p_buyer_company, l.company_id, l.title from public.listings l where l.id = p_listing_id
    on conflict (listing_id, buyer_company_id) do update set listing_title = excluded.listing_title
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- Loads and locks an order and tells which side the caller is on.
create or replace function private.lock_order(p_id uuid, out o public.purchase_requests, out side text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_trader();
  select * into o from public.purchase_requests where id = p_id for update;
  side := case when o.id is null then null
               when private.is_company_member(o.buyer_company_id) then 'buyer'
               when private.is_company_member(o.seller_company_id) then 'seller' end;
  if side is null then raise exception 'Order not found' using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------------
-- What the app calls
-- ---------------------------------------------------------------------
create or replace function public.contact_seller(p_listing_id uuid, p_body text, p_company_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_trader();
  v_seller uuid;
  v_conv uuid;
begin
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 5000 then raise exception 'Write a message first'; end if;
  select company_id into v_seller from public.listings where id = p_listing_id and status in ('active', 'reserved');
  if v_seller is null then raise exception 'This listing is no longer available'; end if;
  if private.is_company_member(v_seller) then raise exception 'This is your own listing'; end if;
  v_conv := private.open_conversation(p_listing_id, private.buying_company(v_user, p_company_id));
  perform private.say(v_conv, 'text', btrim(p_body));
  return v_conv;
end $$;

-- Ask to buy. p_offer_cents: price per unit, only when the seller is open to offers. Returns the conversation.
create or replace function public.request_to_buy(
  p_listing_id uuid, p_quantity int, p_offer_cents int default null, p_message text default null, p_company_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_trader();
  l public.listings%rowtype;
  v_company uuid;
  v_conv uuid;
  v_unit int;
begin
  select * into l from public.listings where id = p_listing_id for update;
  if l.id is null or l.status <> 'active' then raise exception 'This listing is no longer available'; end if;
  if l.sale_type = 'auction' then raise exception 'This is an auction. Place a bid instead.'; end if;
  if private.is_company_member(l.company_id) then raise exception 'This is your own listing'; end if;
  if p_quantity is null or p_quantity < least(l.min_order_quantity, l.quantity_available) or p_quantity < 1 then
    raise exception 'The minimum order is % units', l.min_order_quantity; end if;
  if p_quantity > l.quantity_available then raise exception 'Only % available', l.quantity_available; end if;
  if p_offer_cents is not null and not l.price_negotiable then raise exception 'This seller has a fixed price'; end if;
  if p_offer_cents is not null and p_offer_cents <= 0 then raise exception 'Enter a valid offer'; end if;
  if char_length(coalesce(p_message, '')) > 2000 then raise exception 'Your message is too long'; end if;

  v_unit := coalesce((select unit_price_cents from public.listing_price_tiers
                       where listing_id = l.id and min_quantity <= p_quantity order by min_quantity desc limit 1), l.unit_price_cents);
  v_company := private.buying_company(v_user, p_company_id);
  v_conv := private.open_conversation(l.id, v_company);
  if exists (select 1 from public.purchase_requests where conversation_id = v_conv and status in ('pending', 'accepted')) then
    raise exception 'You already have an open request for this listing'; end if;

  insert into public.purchase_requests (listing_id, conversation_id, buyer_company_id, seller_company_id, requested_by,
      quantity, asking_unit_price_cents, offered_unit_price_cents, message, total_cents)
  values (l.id, v_conv, v_company, l.company_id, v_user, p_quantity, v_unit, p_offer_cents,
      nullif(btrim(p_message), ''), coalesce(p_offer_cents, v_unit)::bigint * p_quantity);
  perform private.say(v_conv, 'event', format('%s: %s × %s = %s', case when p_offer_cents is null then 'Request to buy' else 'Offer' end,
      p_quantity, private.rupees(coalesce(p_offer_cents, v_unit)), private.rupees(coalesce(p_offer_cents, v_unit)::bigint * p_quantity)));
  if nullif(btrim(p_message), '') is not null then perform private.say(v_conv, 'text', btrim(p_message)); end if;
  return v_conv;
end $$;

-- p_action: accept | decline | counter | cancel | complete
create or replace function public.order_action(p_id uuid, p_action text, p_unit_cents int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.purchase_requests%rowtype;
  l public.listings%rowtype;
  v record;
  v_side text;
  v_text text;
begin
  select * into v from private.lock_order(p_id);
  o := v.o;
  v_side := v.side;
  select * into l from public.listings where id = o.listing_id for update;

  if p_action = 'accept' and o.status = 'pending'
     and ((v_side = 'seller' and o.counter_unit_price_cents is null) or (v_side = 'buyer' and o.counter_unit_price_cents is not null)) then
    if l.status <> 'active' then raise exception 'This listing is no longer available'; end if;
    if l.quantity_available < o.quantity then raise exception 'Only % still available', l.quantity_available; end if;
    update public.listings set quantity_available = quantity_available - o.quantity,
           status = case when quantity_available = o.quantity then 'reserved'::public.listing_status else status end
     where id = l.id;
    update public.purchase_requests set status = 'accepted', responded_at = now() where id = o.id;
    v_text := format('Accepted: %s %s, %s in total', o.quantity, case when o.quantity = 1 then 'unit' else 'units' end, private.rupees(o.total_cents));

  elsif p_action = 'counter' and o.status = 'pending' and v_side = 'seller' then
    if p_unit_cents is null or p_unit_cents <= 0 then raise exception 'Enter a valid price'; end if;
    update public.purchase_requests set counter_unit_price_cents = p_unit_cents, total_cents = p_unit_cents::bigint * quantity where id = o.id;
    v_text := format('Counter-offer: %s × %s = %s', o.quantity, private.rupees(p_unit_cents), private.rupees(p_unit_cents::bigint * o.quantity));

  elsif p_action = 'decline' and o.status = 'pending' and v_side = 'seller' then
    update public.purchase_requests set status = 'declined', responded_at = now() where id = o.id;
    v_text := 'Request declined';

  elsif p_action = 'cancel' and ((o.status = 'pending' and v_side = 'buyer') or o.status = 'accepted') then
    if o.status = 'accepted' then
      -- give the units back; a cancelled auction is paused so the seller can list it again
      update public.listings set quantity_available = least(quantity_total, quantity_available + o.quantity),
             status = case when status <> 'reserved' then status
                           when o.is_auction then 'archived'::public.listing_status else 'active' end
       where id = l.id;
      update public.pickups set status = 'cancelled' where purchase_request_id = o.id and status in ('proposed', 'confirmed');
    end if;
    update public.purchase_requests set status = 'cancelled' where id = o.id;
    v_text := case when o.status = 'pending' then 'Request withdrawn' else 'Order cancelled' end;

  elsif p_action = 'complete' and o.status = 'accepted' then
    update public.purchase_requests set status = 'completed', completed_at = now() where id = o.id;
    update public.pickups set status = 'completed', completed_at = now() where purchase_request_id = o.id and status in ('proposed', 'confirmed');
    update public.listings set status = 'sold'
     where id = l.id and status = 'reserved' and quantity_available = 0
       and not exists (select 1 from public.purchase_requests where listing_id = l.id and status = 'accepted');
    v_text := 'Order completed. You can now rate each other.';
  else
    raise exception 'This order has changed. Reload the page.';
  end if;
  perform private.say(o.conversation_id, 'event', v_text);
end $$;

-- Propose where, when, how to pay and how to test. A new proposal replaces the last one.
create or replace function public.propose_terms(
  p_id uuid, p_when timestamptz, p_payment text, p_inspection text,
  p_location_id uuid default null, p_place text default null, p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v record;
  o public.purchase_requests%rowtype;
  v_place text := nullif(btrim(p_place), '');
begin
  select * into v from private.lock_order(p_id);
  o := v.o;
  if o.status <> 'accepted' then raise exception 'The order has to be accepted first'; end if;
  if p_when is null or p_when < now() or p_when > now() + interval '180 days' then raise exception 'Choose a date and time in the future'; end if;
  if p_payment is null or p_inspection is null then raise exception 'Choose how to pay and test'; end if;
  if (p_location_id is null) = (v_place is null) then raise exception 'Choose where to meet'; end if;
  if p_location_id is not null and not exists (select 1 from public.pickup_locations where id = p_location_id and company_id = o.seller_company_id) then
    raise exception 'Choose one of the seller''s pickup locations'; end if;

  update public.pickups set status = 'cancelled' where purchase_request_id = p_id and status in ('proposed', 'confirmed');
  insert into public.pickups (purchase_request_id, pickup_location_id, place, scheduled_for, payment_method, inspection, notes, proposed_by, proposed_by_side)
  values (p_id, p_location_id, v_place, p_when, p_payment, p_inspection, nullif(btrim(p_notes), ''), auth.uid(), v.side);
  perform private.say(o.conversation_id, 'event', 'Suggested pickup and payment. Please check and confirm.');
end $$;

create or replace function public.confirm_terms(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v record;
  o public.purchase_requests%rowtype;
  t public.pickups%rowtype;
begin
  select * into t from public.pickups where id = p_id;
  if not found then raise exception 'This suggestion has changed. Reload the page.'; end if;
  select * into v from private.lock_order(t.purchase_request_id);
  o := v.o;
  select * into t from public.pickups where id = p_id for update;
  if o.status <> 'accepted' or t.status <> 'proposed' then raise exception 'This suggestion has changed. Reload the page.'; end if;
  if t.proposed_by_side = v.side then raise exception 'The other side has to confirm your suggestion'; end if;
  update public.pickups set status = 'confirmed', confirmed_at = now() where id = p_id;
  perform private.say(o.conversation_id, 'event', 'Pickup and payment confirmed');
end $$;

-- Name and phone of the other side, once an order is accepted.
create or replace function public.order_contact(p_id uuid)
returns table (name text, phone text) language plpgsql security definer set search_path = '' as $$
declare
  v record;
  o public.purchase_requests%rowtype;
begin
  select * into v from private.lock_order(p_id);
  o := v.o;
  if o.status not in ('accepted', 'completed') then return; end if;
  if v.side = 'seller' then
    return query select p.full_name, coalesce(p.phone, c.contact_phone)
      from public.companies c left join public.profiles p on p.id = o.requested_by where c.id = o.buyer_company_id;
  else
    return query select coalesce(c.contact_person, p.full_name), coalesce(c.contact_phone, p.phone)
      from public.companies c left join public.listings l on l.id = o.listing_id left join public.profiles p on p.id = l.created_by
      where c.id = o.seller_company_id;
  end if;
end $$;

-- Turns ended auctions into orders. Called when the winner or the seller opens the app.
create or replace function public.settle_auctions()
returns int language plpgsql security definer set search_path = '' as $$
declare
  l public.listings%rowtype;
  b public.listing_bids%rowtype;
  v_user uuid := auth.uid();
  v_company uuid;
  v_conv uuid;
  n int := 0;
begin
  if v_user is null or private.is_suspended() then return 0; end if;
  for l in
    select * from public.listings x
     where x.sale_type = 'auction' and x.status = 'active' and x.auction_ends_at <= now() and x.bid_count > 0
       and (private.is_company_member(x.company_id)
            or exists (select 1 from public.listing_bids y where y.listing_id = x.id and y.bidder_id = v_user and y.amount_cents = x.current_bid_cents))
       and not exists (select 1 from public.purchase_requests r where r.listing_id = x.id and r.is_auction)
     for update skip locked
  loop
    select * into b from public.listing_bids where listing_id = l.id order by amount_cents desc limit 1;
    v_company := private.buying_company(b.bidder_id);
    v_conv := private.open_conversation(l.id, v_company);
    insert into public.purchase_requests (listing_id, conversation_id, buyer_company_id, seller_company_id, requested_by,
        quantity, total_cents, is_auction, status, responded_at)
    values (l.id, v_conv, v_company, l.company_id, b.bidder_id, greatest(1, l.quantity_available), b.amount_cents, true, 'accepted', now());
    update public.listings set quantity_available = 0, status = 'reserved' where id = l.id;
    perform private.say(v_conv, 'event', 'The auction ended. Winning bid: ' || private.rupees(b.amount_cents) || '. Now agree on pickup and payment.');
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'contact_seller(uuid, text, uuid)', 'request_to_buy(uuid, int, int, text, uuid)', 'order_action(uuid, text, int)',
    'propose_terms(uuid, timestamptz, text, text, uuid, text, text)', 'confirm_terms(uuid)', 'order_contact(uuid)', 'settle_auctions()'
  ] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Browse cards: one price to sort by, the district and the seller's rating
-- ---------------------------------------------------------------------
create or replace view public.listing_cards with (security_invoker = true) as
select
  l.id, l.title, l.brand, l.model, l.condition_grade, l.unit_price_cents, l.original_price_cents, l.currency,
  l.price_includes_vat, l.price_negotiable, l.quantity_available, l.min_order_quantity, l.warranty_type, l.returns_accepted,
  l.status, l.published_at, l.search, l.specs, l.category_id,
  cat.slug  as category_slug,
  cat.name  as category_name,
  co.id     as company_id,
  co.name   as company_name,
  co.city   as company_city,
  (co.verification_status = 'verified') as seller_verified,
  (select p.storage_path from public.listing_photos p
    where p.listing_id = l.id order by p.is_cover desc, p.position limit 1) as cover_photo_path,
  l.sale_type, l.auction_start_cents, l.auction_min_increment_cents, l.auction_ends_at, l.current_bid_cents, l.bid_count,
  case when l.sale_type = 'auction' then coalesce(l.current_bid_cents, l.auction_start_cents) else l.unit_price_cents end as price_cents,
  l.quantity_total,
  co.region as company_district,
  (select r.avg_rating from public.company_ratings r where r.company_id = co.id) as seller_rating
from public.listings l
join public.categories cat on cat.id = l.category_id
join public.companies  co  on co.id  = l.company_id;

-- Private buyers are people, not companies, in the admin numbers.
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
    'companies',             (select count(*) from public.companies where not is_personal),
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

-- ---------------------------------------------------------------------
-- Help chat: answers for sellers, buyers or both
-- ---------------------------------------------------------------------
alter table public.help_answers
  add column audience text not null default 'all' check (audience in ('all', 'seller', 'buyer'));

update public.help_answers set audience = 'seller' where question in (
  'How do I get the verified badge?', 'How do auctions work?', 'How do I report a problem?', 'Which documents do I need for verification?',
  'Why was my verification rejected?', 'How does payment work?', 'How does pickup work?', 'How do I change, pause or delete a listing?',
  'Why was my listing removed?', 'How do I remove my data before selling?');
delete from public.help_answers where question = 'How do I buy a device?' and answer like 'The buying side is still being built%';

insert into public.help_answers (audience, position, question, keywords, answer, link) values
('buyer', 5, 'How do I buy a device?', array['buy', 'buying', 'purchase', 'order', 'request', 'request to buy', 'get a laptop'],
  'Open a listing and press Request to buy. The seller accepts, declines or suggests another price. After that you agree on pickup, payment and testing in the chat.', '/buyer'),
('buyer', 6, 'Can I negotiate the price?', array['negotiate', 'offer', 'make an offer', 'discount', 'cheaper', 'lower price', 'bargain', 'counter offer'],
  'Yes, if the listing says "Open to offers". Press Request to buy and enter your price per unit. The seller can accept it or send a counter-offer.', '/buyer'),
('buyer', 7, 'How do I bid in an auction?', array['auction', 'bid', 'bidding', 'outbid', 'highest bid', 'place a bid'],
  'Open an auction and enter your bid. Bids are binding and can''t be taken back. We notify you when someone outbids you. Your bids are under Orders.', '/buyer/orders'),
('buyer', 8, 'How do payment and pickup work?', array['pay', 'payment', 'pickup', 'pick up', 'collect', 'cash', 'bank transfer', 'cheque', 'lankaqr', 'delivery', 'shipping', 'address'],
  'You pay the seller directly, not through SecondShift. When your request is accepted, you agree on the place, the time and how to pay in the chat. Don''t pay before you have seen the device.', '/buyer/orders'),
('buyer', 30, 'What happens when I win an auction?', array['win', 'won', 'winner', 'won auction', 'auction ended', 'after auction'],
  'It becomes an order as soon as you or the seller opens SecondShift. You find it under Orders, where you agree on pickup and payment with the seller.', '/buyer/orders'),
('buyer', 40, 'How do I contact a seller?', array['contact', 'contact seller', 'message', 'write', 'chat', 'ask seller', 'call', 'phone number'],
  'Open a listing and press Ask a question. All your chats are under Messages. You see the seller''s phone number once your request is accepted.', '/buyer/messages'),
('buyer', 50, 'Can I test the device before I pay?', array['test', 'testing', 'check device', 'inspect', 'try', 'working', 'before paying'],
  'Yes. When you agree on the pickup, choose Test it at pickup. Turn the device on, check the screen, keyboard, battery and ports, and pay when everything is fine.', null),
('buyer', 60, 'What if the device is faulty?', array['faulty', 'broken', 'defect', 'return', 'refund', 'warranty', 'not working', 'money back'],
  'Look at Warranty & returns in the listing, then write to the seller in your chat. If they don''t help or the listing was wrong, report it to us.', '/buyer/reports'),
('buyer', 70, 'What does "Verified seller" mean?', array['verified', 'verified seller', 'trust', 'safe', 'badge', 'scam', 'secure'],
  'Our team checked the official documents of this company. You can also look at the ratings other buyers left.', null),
('buyer', 80, 'How do I report a seller or listing?', array['report', 'complain', 'complaint', 'fraud', 'fake', 'cheated', 'stolen', 'scam'],
  'Open the listing and press Report listing, or open Report a problem in your account menu. You can see the status and our answer there.', '/buyer/reports'),
('buyer', 90, 'Where are my saved devices?', array['saved', 'favourite', 'favorite', 'favorites', 'heart', 'wishlist', 'watchlist'],
  'Press the heart on a listing to save it. You find it again under Saved.', '/buyer/saved'),
('buyer', 100, 'How do I change my details?', array['change name', 'change phone', 'profile', 'settings', 'account', 'change password', 'edit profile'],
  'Open Settings in your account menu. You can change your name, phone number and password there, and add a company.', '/buyer/settings'),
('seller', 25, 'How do I answer a buyer?', array['buyer', 'request', 'requests', 'accept', 'decline', 'counter offer', 'offer', 'message buyer', 'reply'],
  'Open Orders & messages in the seller menu. There you accept, decline or make a counter-offer, chat with the buyer, and agree on pickup, payment and testing.', '/seller/messages');
