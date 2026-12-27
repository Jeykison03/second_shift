-- Listing cards show where the buyer picks the device up, not where the company is registered.
-- Only city and district are public. The street stays behind the pickup_locations policy.
create or replace function private.pickup_place(p_location_id uuid)
returns table (city text, district text)
language sql stable security definer set search_path = '' as $$
  select p.city, p.district from public.pickup_locations p where p.id = p_location_id
$$;
revoke execute on function private.pickup_place(uuid) from public;
grant execute on function private.pickup_place(uuid) to anon, authenticated;

create or replace view public.listing_cards with (security_invoker = true) as
select
  l.id, l.title, l.brand, l.model, l.condition_grade, l.unit_price_cents, l.original_price_cents, l.currency,
  l.price_includes_vat, l.price_negotiable, l.quantity_available, l.min_order_quantity, l.warranty_type, l.returns_accepted,
  l.status, l.published_at, l.search, l.specs, l.category_id,
  cat.slug  as category_slug,
  cat.name  as category_name,
  co.id     as company_id,
  co.name   as company_name,
  coalesce(place.city, co.city) as company_city,
  (co.verification_status = 'verified') as seller_verified,
  (select p.storage_path from public.listing_photos p
    where p.listing_id = l.id order by p.is_cover desc, p.position limit 1) as cover_photo_path,
  l.sale_type, l.auction_start_cents, l.auction_min_increment_cents, l.auction_ends_at, l.current_bid_cents, l.bid_count,
  case when l.sale_type = 'auction' then coalesce(l.current_bid_cents, l.auction_start_cents) else l.unit_price_cents end as price_cents,
  l.quantity_total,
  case when place.city is null then co.region else place.district end as company_district,
  (select r.avg_rating from public.company_ratings r where r.company_id = co.id) as seller_rating
from public.listings l
join public.categories cat on cat.id = l.category_id
join public.companies  co  on co.id  = l.company_id
left join lateral private.pickup_place(l.pickup_location_id) place on true;
