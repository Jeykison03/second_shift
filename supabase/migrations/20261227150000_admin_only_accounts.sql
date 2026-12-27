-- An admin account is only an admin: it cannot sell, buy or belong to a company.

alter table public.profiles drop constraint if exists profiles_account_type_check;
alter table public.profiles add constraint profiles_account_type_check
  check (account_type in ('seller', 'buyer', 'admin'));

-- Adding someone to platform_admins turns the account into an admin account.
create or replace function private.sync_admin_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.company_members where user_id = new.user_id) then
      raise exception 'This account belongs to a company. Use a separate account for the admin.';
    end if;
    update public.profiles set account_type = 'admin' where id = new.user_id;
    return new;
  end if;
  update public.profiles set account_type = 'buyer' where id = old.user_id and account_type = 'admin';
  return old;
end $$;

create trigger sync_admin_account
  before insert or delete on public.platform_admins
  for each row execute function private.sync_admin_account();

-- Selling and buying need a company or a bid, so blocking these two is enough.
create or replace function private.block_admin_trading()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := case when tg_table_name = 'company_members' then (to_jsonb(new) ->> 'user_id')::uuid else auth.uid() end;
begin
  if exists (select 1 from public.platform_admins where user_id = v_user) then
    raise exception 'Admin accounts cannot sell or buy. Use a separate account.';
  end if;
  return new;
end $$;

create trigger block_admin_trading
  before insert or update of user_id on public.company_members
  for each row execute function private.block_admin_trading();

create trigger block_admin_trading
  before insert on public.listing_bids
  for each row execute function private.block_admin_trading();
