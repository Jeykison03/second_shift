-- Auctions: a seller can sell a listing at a fixed price (default) or by auction.
-- An auction sells the whole listing as one lot. Buyers bid until auction_ends_at;
-- each bid must beat the current highest bid by at least the minimum increment.

alter table public.listings
  add column sale_type                   text not null default 'fixed',
  add column auction_start_cents         int,
  add column auction_min_increment_cents int,
  add column auction_ends_at             timestamptz,
  add column current_bid_cents           int,
  add column bid_count                   int not null default 0;

alter table public.listings
  add constraint listings_sale_type_check check (sale_type in ('fixed', 'auction')),
  add constraint listings_auction_values_check check (
    auction_start_cents is null or auction_start_cents > 0),
  add constraint listings_auction_increment_check check (
    auction_min_increment_cents is null or auction_min_increment_cents > 0),
  -- a live auction needs a starting bid, an increment and an end time
  add constraint listings_auction_check check (
    sale_type = 'fixed'
    or status in ('draft', 'archived', 'removed')
    or (auction_start_cents is not null and auction_min_increment_cents is not null and auction_ends_at is not null));

-- ---------------------------------------------------------------------
-- Bids
-- ---------------------------------------------------------------------
create table public.listing_bids (
  id           uuid primary key default gen_random_uuid(),
  listing_id   uuid not null references public.listings (id) on delete cascade,
  bidder_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount_cents int  not null check (amount_cents > 0),
  created_at   timestamptz not null default now()
);
create index listing_bids_listing_idx on public.listing_bids (listing_id, amount_cents desc);
create index listing_bids_bidder_idx  on public.listing_bids (bidder_id);

alter table public.listing_bids enable row level security;

-- Bidders see their own bids; the selling company sees all bids on its listings.
create policy "listing_bids: bidder or seller reads"
  on public.listing_bids for select to authenticated
  using (
    bidder_id = (select auth.uid())
    or exists (select 1 from public.listings l
               where l.id = listing_id and private.is_company_member(l.company_id))
    or private.is_platform_admin());

-- Signed-in users bid for themselves; amount and timing are checked in place_bid().
create policy "listing_bids: users place own bids"
  on public.listing_bids for insert to authenticated
  with check (bidder_id = (select auth.uid()));
-- No update/delete policies: bids are final.

-- Validates a bid and updates the listing's current bid (row lock prevents races).
create or replace function private.place_bid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l public.listings%rowtype;
  v_min int;
begin
  select * into l from public.listings where id = new.listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if l.sale_type <> 'auction' then raise exception 'This listing is not an auction'; end if;
  if l.status <> 'active' then raise exception 'This auction is not open'; end if;
  if l.auction_ends_at <= now() then raise exception 'This auction has ended'; end if;
  if private.is_company_member(l.company_id) then raise exception 'You cannot bid on your own listing'; end if;

  v_min := case when l.current_bid_cents is null then l.auction_start_cents
                else l.current_bid_cents + l.auction_min_increment_cents end;
  if new.amount_cents < v_min then
    raise exception 'Your bid must be at least % cents', v_min;
  end if;

  new.bidder_id  := auth.uid();
  new.created_at := now();

  update public.listings
     set current_bid_cents = new.amount_cents,
         bid_count = bid_count + 1
   where id = l.id;
  return new;
end $$;

create trigger place_bid
  before insert on public.listing_bids
  for each row execute function private.place_bid();

-- Sellers cannot change bid totals, and cannot change auction terms once bids exist.
create or replace function private.guard_auction()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    new.current_bid_cents := null;
    new.bid_count := 0;
  else
    new.current_bid_cents := old.current_bid_cents;
    new.bid_count := old.bid_count;
    if old.bid_count > 0 then
      new.sale_type := old.sale_type;
      new.auction_start_cents := old.auction_start_cents;
      new.auction_min_increment_cents := old.auction_min_increment_cents;
      new.auction_ends_at := old.auction_ends_at;
    end if;
  end if;
  return new;
end $$;

create trigger guard_auction
  before insert or update on public.listings
  for each row execute function private.guard_auction();

-- Buyers' browse cards also need the auction fields.
create or replace view public.listing_cards with (security_invoker = true) as
select
  l.id,
  l.title,
  l.brand,
  l.model,
  l.condition_grade,
  l.unit_price_cents,
  l.original_price_cents,
  l.currency,
  l.price_includes_vat,
  l.price_negotiable,
  l.quantity_available,
  l.min_order_quantity,
  l.warranty_type,
  l.returns_accepted,
  l.status,
  l.published_at,
  l.search,
  l.specs,
  l.category_id,
  cat.slug  as category_slug,
  cat.name  as category_name,
  co.id     as company_id,
  co.name   as company_name,
  co.city   as company_city,
  (co.verification_status = 'verified') as seller_verified,
  (select p.storage_path from public.listing_photos p
    where p.listing_id = l.id
    order by p.is_cover desc, p.position
    limit 1) as cover_photo_path,
  l.sale_type,
  l.auction_start_cents,
  l.auction_min_increment_cents,
  l.auction_ends_at,
  l.current_bid_cents,
  l.bid_count
from public.listings l
join public.categories cat on cat.id = l.category_id
join public.companies  co  on co.id  = l.company_id;
