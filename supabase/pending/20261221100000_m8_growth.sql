-- M8: free growth tools for client websites (all ₹0, no Edge Function needed).
--   Visitor analytics (cookie-free), online booking, forms + inbox, reviews, table reservations,
--   events + RSVP, loyalty points, a customer timeline (CRM) and the owner dashboard summary.
-- Public functions are called by client websites with the anon key through PostgREST. Each one
-- looks the site up by its public key, checks the browser's Origin against the site's allowed
-- origins, checks the module is switched on, and rate-limits by a hashed IP. Nothing stores raw IPs.

-- ── Modules & presets ───────────────────────────────────────────────────────
insert into public.modules (key, name, description, category, requires, external_dependency, dependency_note, sort) values
  ('analytics', 'Visitor analytics', 'Cookie-free page views, visitors and referrers for the website.', 'website', '{}', false, null, 45),
  ('reviews', 'Reviews', 'Collect reviews on the website, approve them and show the best ones.', 'website', '{}', false, null, 55),
  ('loyalty', 'Loyalty points', 'Customers earn points on completed orders and redeem them as a discount.', 'operations', '{orders}', false, null, 125),
  ('reservations', 'Table reservations', 'Guests request a table online; staff confirm.', 'operations', '{restaurant}', false, null, 135),
  ('events', 'Events & RSVP', 'Publish events, take RSVPs and check guests in with a code.', 'operations', '{}', false, null, 175)
on conflict (key) do update set name = excluded.name, description = excluded.description, category = excluded.category, requires = excluded.requires, sort = excluded.sort;
update public.modules set name = 'Forms & inbox', description = 'Enquiry, admission or catering forms on the website, with an inbox in the portal.' where key = 'enquiries';
update public.modules set name = 'Online booking', description = 'Customers pick a service and a free slot on the website; staff confirm.', requires = '{appointments}' where key = 'booking_requests';

-- Presets no longer include website editing (CMS/blog are no longer offered to clients).
update public.module_presets set modules = '{change_requests,analytics,enquiries,reviews,orders,pos,restaurant,kitchen_display,inventory,reservations,loyalty}' where key = 'restaurant';
update public.module_presets set modules = '{change_requests,analytics,enquiries,reviews,ecommerce,inventory,orders,retail,loyalty}' where key = 'clothing';
update public.module_presets set modules = '{change_requests,analytics,enquiries,reviews,appointments,booking_requests,ai_assistant,loyalty}' where key = 'salon';
update public.module_presets set modules = '{change_requests,analytics,enquiries,reviews,appointments,booking_requests,events}' where key = 'tutor';
update public.module_presets set modules = '{change_requests,analytics,enquiries,reviews,registrations,schedules,events}' where key = 'sports_academy';
update public.module_presets set modules = '{change_requests,analytics,enquiries,reviews}' where key = 'website_only';

-- ── Public-call helpers ─────────────────────────────────────────────────────
create or replace function private.req_header(name text)
returns text language sql stable set search_path = '' as $$
  select nullif(current_setting('request.headers', true), '')::json ->> name;
$$;

-- Daily-salted hash of the caller's IP + user agent (no raw IP is ever stored).
create or replace function private.caller_hash(salt text default '')
returns text language sql stable set search_path = '' as $$
  select encode(extensions.digest(
    coalesce(private.req_header('cf-connecting-ip'), private.req_header('x-real-ip'), split_part(coalesce(private.req_header('x-forwarded-for'), ''), ',', 1), 'unknown')
    || '|' || coalesce(private.req_header('user-agent'), '') || '|' || current_date::text || '|' || salt, 'sha256'), 'hex');
$$;

-- The site behind a public key, if the request comes from one of its allowed origins and the module is on.
create or replace function private.public_site(p_key text, p_module text)
returns public.sites language plpgsql stable security definer set search_path = '' as $$
declare s public.sites; v_origin text; v_allowed text[];
begin
  select * into s from public.sites where public_key = p_key;
  if s.id is null then raise exception 'Unknown website' using errcode = '22023'; end if;
  v_origin := lower(rtrim(private.req_header('origin'), '/'));
  v_allowed := case when cardinality(s.allowed_origins) > 0 then s.allowed_origins
                    when s.url is not null then array[regexp_replace(s.url, '^(https?://[^/]+).*$', '\1')] else '{}' end;
  if v_origin is null or not (v_origin = any (array(select lower(rtrim(o, '/')) from unnest(v_allowed) o))) then
    raise exception 'This website is not allowed to use this feature' using errcode = '42501';
  end if;
  if not private.module_on(s.business_id, p_module) then raise exception 'This feature is switched off' using errcode = '22023'; end if;
  return s;
end;
$$;

-- Rate limit: raises after p_max hits per p_ttl seconds for this caller + bucket.
create or replace function private.public_limit(p_bucket text, p_max int, p_ttl int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.svc_ai_hit('pub:' || p_bucket || ':' || private.caller_hash(), p_ttl) > p_max then
    raise exception 'Too many requests. Please try again later.' using errcode = '53400';
  end if;
end;
$$;

create or replace function private.clean_text(v text, max_len int)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(trim(regexp_replace(coalesce(v, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g')), max_len), '');
$$;

create or replace function private.clean_phone(v text)
returns text language sql immutable set search_path = '' as $$
  select case when length(d) = 10 then '+91' || d when length(d) between 11 and 15 then '+' || d else null end
  from (select regexp_replace(coalesce(v, ''), '\D', '', 'g') d) x;
$$;

-- Adds or updates a CRM customer from a website action (booking, form, RSVP, reservation).
create or replace function private.touch_customer(p_business uuid, p_name text, p_phone text, p_email text, p_source text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_phone text := private.clean_phone(p_phone); v_email text := lower(private.clean_text(p_email, 200));
begin
  if v_phone is null and v_email is null then return null; end if;
  if v_phone is not null then
    insert into public.customers (business_id, name, phone, email, source, last_seen_at)
    values (p_business, private.clean_text(p_name, 120), v_phone, v_email, p_source, now())
    on conflict (business_id, phone) do update set
      name = coalesce(public.customers.name, excluded.name), email = coalesce(public.customers.email, excluded.email), last_seen_at = now()
    returning id into v_id;
  else
    select id into v_id from public.customers where business_id = p_business and lower(email) = v_email limit 1;
    if v_id is null then
      insert into public.customers (business_id, name, email, source, last_seen_at) values (p_business, private.clean_text(p_name, 120), v_email, p_source, now()) returning id into v_id;
    else
      update public.customers set last_seen_at = now() where id = v_id;
    end if;
  end if;
  return v_id;
end;
$$;

-- ── CRM additions ───────────────────────────────────────────────────────────
-- The customer list (CRM) belongs to any business that collects customers: orders, bookings,
-- forms, reservations or events — not only shops with the orders module.
create or replace function private.can_crm(biz uuid, perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (private.has_perm(biz, perm) and exists (
    select 1 from public.business_modules bm where bm.business_id = biz and bm.enabled
      and bm.module_key in ('orders', 'appointments', 'booking_requests', 'enquiries', 'reservations', 'events', 'loyalty')));
$$;
drop policy customers_select on public.customers;
drop policy customers_write on public.customers;
drop policy customers_insert on public.customers;
create policy customers_select on public.customers for select to authenticated using ((select private.can_crm(business_id, 'customers.view')));
create policy customers_write on public.customers for update to authenticated using ((select private.can_crm(business_id, 'customers.view'))) with check ((select private.can_crm(business_id, 'customers.view')));
create policy customers_insert on public.customers for insert to authenticated with check ((select private.can_crm(business_id, 'customers.view')));
alter table public.customers
  add column tags text[] not null default '{}',
  add column source text check (source in ('pos', 'online', 'booking', 'form', 'reservation', 'event', 'review', 'import', 'manual')),
  add column points int not null default 0,
  add column last_seen_at timestamptz;

-- ── Visitor analytics ───────────────────────────────────────────────────────
create table public.site_stats_daily (
  site_id uuid not null references public.sites (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  day date not null,
  views int not null default 0,
  visitors int not null default 0,
  mobile int not null default 0,
  primary key (site_id, day)
);
create table public.site_stats_pages (
  site_id uuid not null references public.sites (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  day date not null,
  path text not null,
  views int not null default 0,
  primary key (site_id, day, path)
);
create table public.site_stats_sources (
  site_id uuid not null references public.sites (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  day date not null,
  source text not null,
  visits int not null default 0,
  primary key (site_id, day, source)
);
create table private.site_visitors_seen (hash text primary key, day date not null);

create or replace function public.track_view(p_key text, p_path text, p_referrer text default null, p_mobile boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.sites; v_path text; v_src text; v_rows int; v_new boolean; v_hash text; v_ref_host text;
begin
  begin
    s := private.public_site(p_key, 'analytics');
  exception when others then return; -- analytics never breaks the host page
  end;
  perform private.public_limit('view', 300, 3600);
  v_path := left(split_part(split_part(coalesce(p_path, '/'), '?', 1), '#', 1), 200);
  if v_path !~ '^/' then v_path := '/'; end if;
  v_ref_host := lower(substring(coalesce(p_referrer, '') from '^https?://(?:www\.)?([^/:]+)'));
  v_src := case
    when v_ref_host is null or v_ref_host = '' then 'Direct'
    when s.url is not null and v_ref_host = lower(substring(s.url from '^https?://(?:www\.)?([^/:]+)')) then null
    when v_ref_host ~ '(^|\.)google\.' then 'Google' when v_ref_host ~ '(^|\.)bing\.com$' then 'Bing'
    when v_ref_host ~ '(instagram\.com|l\.instagram\.com)$' then 'Instagram' when v_ref_host ~ '(facebook\.com|fb\.me|m\.facebook\.com)$' then 'Facebook'
    when v_ref_host ~ '(wa\.me|whatsapp\.com)$' then 'WhatsApp' when v_ref_host ~ '(linkedin\.com|lnkd\.in)$' then 'LinkedIn'
    when v_ref_host ~ '(t\.co|x\.com|twitter\.com)$' then 'X / Twitter' when v_ref_host ~ 'youtube\.com$|youtu\.be$' then 'YouTube'
    else left(v_ref_host, 80) end;
  v_hash := private.caller_hash(s.id::text);
  insert into private.site_visitors_seen (hash, day) values (v_hash, current_date) on conflict do nothing;
  get diagnostics v_rows = row_count;
  v_new := v_rows > 0;
  insert into public.site_stats_daily as d (site_id, business_id, day, views, visitors, mobile)
  values (s.id, s.business_id, current_date, 1, v_new::int, (coalesce(p_mobile, false) and v_new)::int)
  on conflict (site_id, day) do update set views = d.views + 1, visitors = d.visitors + excluded.visitors, mobile = d.mobile + excluded.mobile;
  insert into public.site_stats_pages as p (site_id, business_id, day, path, views) values (s.id, s.business_id, current_date, v_path, 1)
  on conflict (site_id, day, path) do update set views = p.views + 1;
  if v_src is not null and v_new then
    insert into public.site_stats_sources as x (site_id, business_id, day, source, visits) values (s.id, s.business_id, current_date, v_src, 1)
    on conflict (site_id, day, source) do update set visits = x.visits + 1;
  end if;
  if random() < 0.01 then delete from private.site_visitors_seen where day < current_date - 1; end if;
end;
$$;

-- Owner-only summary (plus the administrator). Analytics are the business owner's, not the staff's.
create or replace function public.analytics_summary(p_business uuid, p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from date := current_date - (least(greatest(coalesce(p_days, 30), 1), 365) - 1);
begin
  if not (private.is_admin() or coalesce(private.member_role(p_business)::text, '') = 'owner') then
    raise exception 'Only the business owner can see analytics' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'from', v_from, 'to', current_date,
    'totals', (select jsonb_build_object('views', coalesce(sum(views), 0), 'visitors', coalesce(sum(visitors), 0), 'mobile', coalesce(sum(mobile), 0))
               from public.site_stats_daily where business_id = p_business and day >= v_from),
    'previous', (select jsonb_build_object('views', coalesce(sum(views), 0), 'visitors', coalesce(sum(visitors), 0))
               from public.site_stats_daily where business_id = p_business and day >= v_from - (current_date - v_from + 1) and day < v_from),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'views', coalesce(d.views, 0), 'visitors', coalesce(d.visitors, 0)) order by g.day), '[]')
              from generate_series(v_from, current_date, interval '1 day') g(day)
              left join (select day, sum(views) views, sum(visitors) visitors from public.site_stats_daily where business_id = p_business group by day) d on d.day = g.day::date),
    'pages', (select coalesce(jsonb_agg(jsonb_build_object('path', path, 'views', v) order by v desc), '[]') from (
              select path, sum(views) v from public.site_stats_pages where business_id = p_business and day >= v_from group by path order by v desc limit 10) t),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', source, 'visits', v) order by v desc), '[]') from (
              select source, sum(visits) v from public.site_stats_sources where business_id = p_business and day >= v_from group by source order by v desc limit 10) t));
end;
$$;

-- ── Booking & reservation settings ──────────────────────────────────────────
create table public.booking_settings (
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null check (kind in ('booking', 'reservation')),
  open_time time not null default '10:00',
  close_time time not null default '19:00',
  days int[] not null default '{1,2,3,4,5,6}' check (days <@ '{0,1,2,3,4,5,6}'),
  slot_minutes int not null default 30 check (slot_minutes between 10 and 240),
  capacity int not null default 1 check (capacity between 1 and 200),
  max_party int not null default 10 check (max_party between 1 and 50),
  min_notice_minutes int not null default 120 check (min_notice_minutes between 0 and 10080),
  max_days_ahead int not null default 30 check (max_days_ahead between 1 and 180),
  note text check (length(note) <= 500),
  updated_at timestamptz not null default now(),
  primary key (business_id, kind),
  check (close_time > open_time)
);

-- Free start times on a day (Asia/Kolkata). p_minutes = length of the booking.
create or replace function private.free_slots(p_business uuid, p_kind text, p_date date, p_minutes int, p_party int default 1)
returns setof timestamptz language plpgsql stable security definer set search_path = '' as $$
declare st public.booking_settings; t timestamptz; v_end timestamptz; v_used int;
begin
  select * into st from public.booking_settings where business_id = p_business and kind = p_kind;
  if st.business_id is null then st := row(p_business, p_kind, '10:00'::time, '19:00'::time, '{1,2,3,4,5,6}'::int[], 30, case when p_kind = 'reservation' then 40 else 1 end, 10, 120, 30, null, now())::public.booking_settings; end if;
  if p_date < (now() at time zone 'Asia/Kolkata')::date or p_date > (now() at time zone 'Asia/Kolkata')::date + st.max_days_ahead
     or not (extract(dow from p_date)::int = any (st.days)) then return; end if;
  t := (p_date + st.open_time) at time zone 'Asia/Kolkata';
  loop
    v_end := t + make_interval(mins => p_minutes);
    exit when v_end > (p_date + st.close_time) at time zone 'Asia/Kolkata';
    if t >= now() + make_interval(mins => st.min_notice_minutes) then
      if p_kind = 'booking' then
        select count(*) into v_used from public.appointments a
        where a.business_id = p_business and a.status not in ('cancelled', 'no_show') and tstzrange(a.starts_at, a.ends_at) && tstzrange(t, v_end);
        if v_used < st.capacity then return next t; end if;
      else
        select coalesce(sum(r.party_size), 0) into v_used from public.reservations r
        where r.business_id = p_business and r.status in ('requested', 'confirmed', 'seated') and tstzrange(r.starts_at, r.ends_at) && tstzrange(t, v_end);
        if v_used + p_party <= st.capacity and p_party <= st.max_party then return next t; end if;
      end if;
    end if;
    t := t + make_interval(mins => st.slot_minutes);
  end loop;
end;
$$;

-- ── Online booking (appointments) ───────────────────────────────────────────
alter table public.appointments drop constraint appointments_status_check;
alter table public.appointments add constraint appointments_status_check check (status in ('requested', 'booked', 'confirmed', 'in_progress', 'done', 'cancelled', 'no_show'));
alter table public.appointments add column source text not null default 'staff' check (source in ('staff', 'website')), add column customer_id uuid references public.customers (id) on delete set null;

create or replace function public.booking_options(p_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites; st public.booking_settings;
begin
  s := private.public_site(p_key, 'booking_requests');
  select * into st from public.booking_settings where business_id = s.business_id and kind = 'booking';
  return jsonb_build_object(
    'business', (select name from public.businesses where id = s.business_id),
    'note', st.note, 'max_days_ahead', coalesce(st.max_days_ahead, 30),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'minutes', coalesce(p.duration_min, 30),
                   'price', (select min(v.price) from public.product_variants v where v.product_id = p.id and v.active)) order by p.sort, p.name), '[]')
                 from public.products p where p.business_id = s.business_id and p.kind = 'service' and p.active));
end;
$$;

create or replace function public.booking_slots(p_key text, p_service uuid, p_date date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites; v_min int;
begin
  s := private.public_site(p_key, 'booking_requests');
  select coalesce(duration_min, 30) into v_min from public.products where id = p_service and business_id = s.business_id and kind = 'service' and active;
  if v_min is null then raise exception 'Unknown service' using errcode = '22023'; end if;
  return (select coalesce(jsonb_agg(to_char(t at time zone 'Asia/Kolkata', 'HH24:MI') order by t), '[]') from private.free_slots(s.business_id, 'booking', p_date, v_min) t);
end;
$$;

create or replace function public.book_appointment(p_key text, p_service uuid, p_date date, p_time text, p_name text, p_phone text, p_email text default null, p_note text default null, p_website text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites; p public.products; v_start timestamptz; v_id uuid; v_cust uuid; v_phone text := private.clean_phone(p_phone);
begin
  s := private.public_site(p_key, 'booking_requests');
  perform private.public_limit('book:' || s.id, 6, 3600);
  if coalesce(p_website, '') <> '' then return jsonb_build_object('ok', true); end if; -- honeypot: pretend success
  if private.clean_text(p_name, 120) is null then raise exception 'Please enter your name' using errcode = '22023'; end if;
  if v_phone is null then raise exception 'Please enter a valid phone number' using errcode = '22023'; end if;
  select * into p from public.products where id = p_service and business_id = s.business_id and kind = 'service' and active;
  if p.id is null then raise exception 'Unknown service' using errcode = '22023'; end if;
  if p_time !~ '^[0-2][0-9]:[0-5][0-9]$' then raise exception 'Pick a time' using errcode = '22023'; end if;
  v_start := (p_date + p_time::time) at time zone 'Asia/Kolkata';
  perform pg_advisory_xact_lock(hashtextextended('booking:' || s.business_id::text, 0));
  if not exists (select 1 from private.free_slots(s.business_id, 'booking', p_date, coalesce(p.duration_min, 30)) t where t = v_start) then
    raise exception 'That time was just taken. Please pick another.' using errcode = 'P0001';
  end if;
  v_cust := private.touch_customer(s.business_id, p_name, p_phone, p_email, 'booking');
  insert into public.appointments (business_id, service_id, service_name, customer_name, customer_phone, starts_at, ends_at, status, notes, price, source, customer_id, created_by)
  values (s.business_id, p.id, p.name, private.clean_text(p_name, 120), v_phone, v_start, v_start + make_interval(mins => coalesce(p.duration_min, 30)),
          'requested', private.clean_text(p_note, 1000), (select min(v.price) from public.product_variants v where v.product_id = p.id and v.active), 'website', v_cust, null)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'service', p.name, 'starts_at', v_start, 'status', 'requested');
end;
$$;

-- ── Forms & inbox ───────────────────────────────────────────────────────────
create table public.forms (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  fields jsonb not null default '[]' check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 25),
  success_message text not null default 'Thanks — we’ll get back to you soon.' check (length(success_message) <= 300),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, slug)
);
create table public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  form_id uuid references public.forms (id) on delete set null,
  form_name text not null,
  data jsonb not null,
  status text not null default 'new' check (status in ('new', 'read', 'replied', 'archived', 'spam')),
  customer_id uuid references public.customers (id) on delete set null,
  page text check (length(page) <= 200),
  created_at timestamptz not null default now()
);
create index form_submissions_biz_idx on public.form_submissions (business_id, created_at desc);

create or replace function public.form_definition(p_key text, p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites; f public.forms;
begin
  s := private.public_site(p_key, 'enquiries');
  select * into f from public.forms where business_id = s.business_id and slug = p_slug and active;
  if f.id is null then raise exception 'Form not found' using errcode = '22023'; end if;
  return jsonb_build_object('name', f.name, 'fields', f.fields, 'success_message', f.success_message);
end;
$$;

create or replace function public.submit_form(p_key text, p_slug text, p_data jsonb, p_page text default null, p_website text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites; f public.forms; fld jsonb; v_key text; v_val text; v_type text; v_out jsonb := '{}'; v_cust uuid; v_spam boolean := coalesce(p_website, '') <> '';
begin
  s := private.public_site(p_key, 'enquiries');
  perform private.public_limit('form:' || s.id, 10, 3600);
  select * into f from public.forms where business_id = s.business_id and slug = p_slug and active;
  if f.id is null then raise exception 'Form not found' using errcode = '22023'; end if;
  if jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 20000 then raise exception 'Form too large' using errcode = '22023'; end if;
  for fld in select * from jsonb_array_elements(f.fields) loop
    v_key := fld ->> 'key';
    v_type := coalesce(fld ->> 'type', 'text');
    v_val := private.clean_text(p_data ->> v_key, case when v_type = 'textarea' then 4000 else 300 end);
    if coalesce((fld ->> 'required')::boolean, false) and v_val is null then
      raise exception 'Please fill in: %', coalesce(fld ->> 'label', v_key) using errcode = '22023';
    end if;
    if v_val is not null then
      if v_type = 'email' and v_val !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Enter a valid email' using errcode = '22023'; end if;
      if v_type = 'tel' and private.clean_phone(v_val) is null then raise exception 'Enter a valid phone number' using errcode = '22023'; end if;
      if v_type = 'number' and v_val !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception '% must be a number', coalesce(fld ->> 'label', v_key) using errcode = '22023'; end if;
      if v_type = 'select' and not (v_val = any (array(select jsonb_array_elements_text(coalesce(fld -> 'options', '[]'))))) then
        raise exception 'Choose an option for %', coalesce(fld ->> 'label', v_key) using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_key, v_val);
    end if;
  end loop;
  if not v_spam then
    v_cust := private.touch_customer(s.business_id,
      coalesce(v_out ->> 'name', v_out ->> 'full_name'),
      (select v_out ->> (e ->> 'key') from jsonb_array_elements(f.fields) e where e ->> 'type' = 'tel' limit 1),
      (select v_out ->> (e ->> 'key') from jsonb_array_elements(f.fields) e where e ->> 'type' = 'email' limit 1), 'form');
  end if;
  insert into public.form_submissions (business_id, form_id, form_name, data, status, customer_id, page)
  values (s.business_id, f.id, f.name, v_out, case when v_spam then 'spam' else 'new' end, v_cust, private.clean_text(p_page, 200));
  return jsonb_build_object('ok', true, 'message', f.success_message);
end;
$$;

-- ── Reviews ─────────────────────────────────────────────────────────────────
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  rating int not null check (rating between 1 and 5),
  body text check (length(body) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'hidden')),
  reply text check (length(reply) <= 1000),
  source text not null default 'website' check (source in ('website', 'manual')),
  created_at timestamptz not null default now()
);
create index reviews_biz_idx on public.reviews (business_id, status, created_at desc);

create or replace function public.submit_review(p_key text, p_name text, p_rating int, p_body text default null, p_website text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  s := private.public_site(p_key, 'reviews');
  perform private.public_limit('review:' || s.id, 3, 86400);
  if coalesce(p_website, '') <> '' then return jsonb_build_object('ok', true); end if;
  if private.clean_text(p_name, 80) is null then raise exception 'Please enter your name' using errcode = '22023'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars' using errcode = '22023'; end if;
  insert into public.reviews (business_id, name, rating, body) values (s.business_id, private.clean_text(p_name, 80), p_rating, private.clean_text(p_body, 1000));
  return jsonb_build_object('ok', true, 'message', 'Thank you! Your review will appear once it has been approved.');
end;
$$;

create or replace function public.site_reviews(p_key text, p_limit int default 6)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites;
begin
  s := private.public_site(p_key, 'reviews');
  return jsonb_build_object(
    'count', (select count(*) from public.reviews where business_id = s.business_id and status = 'approved'),
    'average', (select round(avg(rating)::numeric, 1) from public.reviews where business_id = s.business_id and status = 'approved'),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'rating', rating, 'body', body, 'reply', reply, 'date', created_at::date) order by created_at desc), '[]')
                from (select * from public.reviews where business_id = s.business_id and status = 'approved' order by rating desc, created_at desc limit least(greatest(coalesce(p_limit, 6), 1), 24)) r));
end;
$$;

-- ── Table reservations ──────────────────────────────────────────────────────
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  phone text not null check (phone ~ '^\+?[0-9]{8,15}$'),
  party_size int not null check (party_size between 1 and 50),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  area text check (length(area) <= 40),
  table_id uuid references public.restaurant_tables (id) on delete set null,
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show')),
  notes text check (length(notes) <= 500),
  customer_id uuid references public.customers (id) on delete set null,
  source text not null default 'website' check (source in ('website', 'staff')),
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index reservations_biz_time_idx on public.reservations (business_id, starts_at);

create or replace function public.reservation_options(p_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites; st public.booking_settings;
begin
  s := private.public_site(p_key, 'reservations');
  select * into st from public.booking_settings where business_id = s.business_id and kind = 'reservation';
  return jsonb_build_object('business', (select name from public.businesses where id = s.business_id), 'note', st.note,
    'max_party', coalesce(st.max_party, 10), 'max_days_ahead', coalesce(st.max_days_ahead, 30),
    'areas', (select coalesce(jsonb_agg(distinct area), '[]') from public.restaurant_tables where business_id = s.business_id and active and area is not null));
end;
$$;

create or replace function public.reservation_slots(p_key text, p_date date, p_party int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites;
begin
  s := private.public_site(p_key, 'reservations');
  return (select coalesce(jsonb_agg(to_char(t at time zone 'Asia/Kolkata', 'HH24:MI') order by t), '[]')
          from private.free_slots(s.business_id, 'reservation', p_date, 90, greatest(coalesce(p_party, 2), 1)) t);
end;
$$;

create or replace function public.request_reservation(p_key text, p_date date, p_time text, p_party int, p_name text, p_phone text, p_area text default null, p_note text default null, p_website text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites; v_start timestamptz; v_id uuid; v_phone text := private.clean_phone(p_phone);
begin
  s := private.public_site(p_key, 'reservations');
  perform private.public_limit('resv:' || s.id, 5, 3600);
  if coalesce(p_website, '') <> '' then return jsonb_build_object('ok', true); end if;
  if private.clean_text(p_name, 120) is null then raise exception 'Please enter your name' using errcode = '22023'; end if;
  if v_phone is null then raise exception 'Please enter a valid phone number' using errcode = '22023'; end if;
  if p_time !~ '^[0-2][0-9]:[0-5][0-9]$' then raise exception 'Pick a time' using errcode = '22023'; end if;
  v_start := (p_date + p_time::time) at time zone 'Asia/Kolkata';
  perform pg_advisory_xact_lock(hashtextextended('resv:' || s.business_id::text, 0));
  if not exists (select 1 from private.free_slots(s.business_id, 'reservation', p_date, 90, greatest(coalesce(p_party, 2), 1)) t where t = v_start) then
    raise exception 'That time is fully booked. Please pick another.' using errcode = 'P0001';
  end if;
  insert into public.reservations (business_id, name, phone, party_size, starts_at, ends_at, area, notes, customer_id)
  values (s.business_id, private.clean_text(p_name, 120), v_phone, p_party, v_start, v_start + interval '90 minutes', private.clean_text(p_area, 40), private.clean_text(p_note, 500),
          private.touch_customer(s.business_id, p_name, p_phone, null, 'reservation'))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'starts_at', v_start, 'status', 'requested');
end;
$$;

-- ── Events & RSVP ───────────────────────────────────────────────────────────
create table public.events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 120),
  description text check (length(description) <= 2000),
  location text check (length(location) <= 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  capacity int check (capacity between 1 and 100000),
  published boolean not null default false,
  rsvp_open boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create table public.event_rsvps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  phone text check (phone ~ '^\+?[0-9]{8,15}$'),
  email text check (length(email) <= 200),
  guests int not null default 1 check (guests between 1 and 10),
  status text not null default 'going' check (status in ('going', 'cancelled', 'checked_in')),
  code text not null unique default upper(encode(extensions.gen_random_bytes(4), 'hex')),
  customer_id uuid references public.customers (id) on delete set null,
  created_at timestamptz not null default now(),
  checked_in_at timestamptz
);
create index event_rsvps_event_idx on public.event_rsvps (event_id);

create or replace function public.site_events(p_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites;
begin
  s := private.public_site(p_key, 'events');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'description', e.description, 'location', e.location,
            'starts_at', e.starts_at, 'ends_at', e.ends_at, 'rsvp_open', e.rsvp_open,
            'spots_left', case when e.capacity is null then null else greatest(e.capacity - coalesce((select sum(guests) from public.event_rsvps r where r.event_id = e.id and r.status <> 'cancelled'), 0), 0) end)
            order by e.starts_at), '[]')
          from public.events e where e.business_id = s.business_id and e.published and coalesce(e.ends_at, e.starts_at) >= now() - interval '2 hours');
end;
$$;

create or replace function public.rsvp_event(p_key text, p_event uuid, p_name text, p_phone text default null, p_email text default null, p_guests int default 1, p_website text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites; e public.events; v_taken int; v_code text; v_phone text := private.clean_phone(p_phone); v_email text := lower(private.clean_text(p_email, 200));
begin
  s := private.public_site(p_key, 'events');
  perform private.public_limit('rsvp:' || s.id, 6, 3600);
  if coalesce(p_website, '') <> '' then return jsonb_build_object('ok', true); end if;
  select * into e from public.events where id = p_event and business_id = s.business_id and published for update;
  if e.id is null or not e.rsvp_open or e.starts_at < now() then raise exception 'RSVPs are closed for this event' using errcode = '22023'; end if;
  if private.clean_text(p_name, 120) is null then raise exception 'Please enter your name' using errcode = '22023'; end if;
  if v_phone is null and (v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then raise exception 'Enter a phone number or email' using errcode = '22023'; end if;
  if coalesce(p_guests, 1) not between 1 and 10 then raise exception 'Guests must be 1 to 10' using errcode = '22023'; end if;
  if e.capacity is not null then
    select coalesce(sum(guests), 0) into v_taken from public.event_rsvps where event_id = e.id and status <> 'cancelled';
    if v_taken + coalesce(p_guests, 1) > e.capacity then raise exception 'Sorry, this event is full' using errcode = 'P0001'; end if;
  end if;
  insert into public.event_rsvps (event_id, business_id, name, phone, email, guests, customer_id)
  values (e.id, s.business_id, private.clean_text(p_name, 120), v_phone, v_email, coalesce(p_guests, 1), private.touch_customer(s.business_id, p_name, p_phone, p_email, 'event'))
  returning code into v_code;
  return jsonb_build_object('ok', true, 'code', v_code, 'event', e.title, 'starts_at', e.starts_at);
end;
$$;

create or replace function public.event_check_in(p_business uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.event_rsvps; v_title text;
begin
  if not (private.is_admin() or (private.module_on(p_business, 'events') and private.has_perm(p_business, 'orders.update'))) then
    raise exception 'You don’t have permission to check guests in' using errcode = '42501';
  end if;
  update public.event_rsvps set status = 'checked_in', checked_in_at = now()
  where business_id = p_business and code = upper(trim(p_code)) and status = 'going' returning * into r;
  if r.id is null then
    select * into r from public.event_rsvps where business_id = p_business and code = upper(trim(p_code));
    if r.id is null then raise exception 'No RSVP with that code' using errcode = '22023'; end if;
    return jsonb_build_object('ok', false, 'status', r.status, 'name', r.name);
  end if;
  select title into v_title from public.events where id = r.event_id;
  return jsonb_build_object('ok', true, 'name', r.name, 'guests', r.guests, 'event', v_title);
end;
$$;

-- ── Loyalty points ──────────────────────────────────────────────────────────
create table public.loyalty_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  points_per_100 numeric(6, 2) not null default 1 check (points_per_100 between 0 and 100),
  rupees_per_point numeric(6, 2) not null default 1 check (rupees_per_point between 0.01 and 100),
  min_redeem int not null default 50 check (min_redeem between 1 and 100000),
  updated_at timestamptz not null default now()
);
create table public.loyalty_ledger (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  points int not null check (points <> 0),
  reason text not null check (reason in ('earn', 'redeem', 'adjust', 'reverse')),
  note text check (length(note) <= 200),
  discount_code text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index loyalty_one_earn_per_order on public.loyalty_ledger (order_id) where reason = 'earn';
create index loyalty_ledger_customer_idx on public.loyalty_ledger (customer_id, created_at desc);

create or replace function private.loyalty_apply()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.customers set points = points + new.points where id = new.customer_id;
  return new;
end;
$$;
create trigger loyalty_ledger_apply after insert on public.loyalty_ledger for each row execute function private.loyalty_apply();

-- Completed paid orders earn points; a refund or cancellation takes them back.
create or replace function private.loyalty_on_order()
returns trigger language plpgsql security definer set search_path = '' as $$
declare st public.loyalty_settings; v_pts int; v_earned int;
begin
  if new.customer_id is null or not private.module_on(new.business_id, 'loyalty') then return new; end if;
  if new.status = 'completed' and new.payment_status = 'paid' and not (old.status = 'completed' and old.payment_status = 'paid') then
    select * into st from public.loyalty_settings where business_id = new.business_id;
    v_pts := floor(new.total / 100 * coalesce(st.points_per_100, 1));
    if v_pts > 0 then
      insert into public.loyalty_ledger (business_id, customer_id, order_id, points, reason, created_by)
      values (new.business_id, new.customer_id, new.id, v_pts, 'earn', null) on conflict do nothing;
    end if;
  elsif new.status in ('refunded', 'cancelled') and old.status = 'completed' then
    -- Take back what was earned, but never push a balance below zero (points may already be spent).
    select least(l.points, greatest(c.points, 0)) into v_earned from public.loyalty_ledger l join public.customers c on c.id = l.customer_id
    where l.order_id = new.id and l.reason = 'earn';
    if coalesce(v_earned, 0) > 0 and not exists (select 1 from public.loyalty_ledger where order_id = new.id and reason = 'reverse') then
      insert into public.loyalty_ledger (business_id, customer_id, order_id, points, reason, created_by) values (new.business_id, new.customer_id, new.id, -v_earned, 'reverse', null);
    end if;
  end if;
  return new;
end;
$$;
create trigger orders_loyalty after update of status, payment_status on public.orders for each row execute function private.loyalty_on_order();

-- Redeem points as a one-time discount code the counter can apply.
create or replace function public.redeem_points(p_customer uuid, p_points int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.customers; st public.loyalty_settings; v_code text; v_value numeric;
begin
  select * into c from public.customers where id = p_customer for update;
  if c.id is null or not (private.is_admin() or (private.module_on(c.business_id, 'loyalty') and private.has_perm(c.business_id, 'pos.sell'))) then
    raise exception 'You don’t have permission to redeem points' using errcode = '42501';
  end if;
  select * into st from public.loyalty_settings where business_id = c.business_id;
  if p_points is null or p_points < coalesce(st.min_redeem, 50) then raise exception 'Redeem at least % points', coalesce(st.min_redeem, 50) using errcode = '22023'; end if;
  if p_points > c.points then raise exception 'Only % points available', c.points using errcode = '22023'; end if;
  v_value := round(p_points * coalesce(st.rupees_per_point, 1), 2);
  v_code := 'LOYAL-' || upper(encode(extensions.gen_random_bytes(3), 'hex'));
  insert into public.discounts (business_id, code, kind, value, max_uses, active) values (c.business_id, v_code, 'amount', v_value, 1, true);
  insert into public.loyalty_ledger (business_id, customer_id, points, reason, discount_code) values (c.business_id, c.id, -p_points, 'redeem', v_code);
  return jsonb_build_object('code', v_code, 'value', v_value, 'points_left', c.points - p_points);
end;
$$;

-- ── CRM timeline & owner dashboard ──────────────────────────────────────────
create or replace function public.customer_timeline(p_customer uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.customers;
begin
  select * into c from public.customers where id = p_customer;
  if c.id is null or not private.can_crm(c.business_id, 'customers.view') then raise exception 'Customer not found' using errcode = '42501'; end if;
  return jsonb_build_object('customer', to_jsonb(c), 'items', coalesce((select jsonb_agg(t.x order by t.x ->> 'at' desc) from (select u.x from (
      select jsonb_build_object('kind', 'order', 'at', o.created_at, 'title', 'Order #' || o.number, 'detail', o.status, 'amount', o.total, 'id', o.id) x
        from public.orders o where o.business_id = c.business_id and (o.customer_id = c.id or (c.phone is not null and o.customer_phone = c.phone))
      union all select jsonb_build_object('kind', 'booking', 'at', a.starts_at, 'title', a.service_name, 'detail', a.status, 'id', a.id)
        from public.appointments a where a.business_id = c.business_id and (a.customer_id = c.id or (c.phone is not null and a.customer_phone = c.phone))
      union all select jsonb_build_object('kind', 'form', 'at', f.created_at, 'title', f.form_name, 'detail', f.status, 'id', f.id)
        from public.form_submissions f where f.customer_id = c.id
      union all select jsonb_build_object('kind', 'reservation', 'at', r.starts_at, 'title', 'Table for ' || r.party_size, 'detail', r.status, 'id', r.id)
        from public.reservations r where r.customer_id = c.id
      union all select jsonb_build_object('kind', 'event', 'at', e.starts_at, 'title', e.title, 'detail', v.status, 'id', v.id)
        from public.event_rsvps v join public.events e on e.id = v.event_id where v.customer_id = c.id
      union all select jsonb_build_object('kind', 'points', 'at', l.created_at, 'title', l.reason, 'detail', l.points || ' pts', 'id', l.id)
        from public.loyalty_ledger l where l.customer_id = c.id
      ) u order by u.x ->> 'at' desc limit 100) t), '[]'));
end;
$$;

create or replace function public.owner_dashboard(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_day0 timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  v jsonb := '{}';
begin
  if not (private.is_admin() or private.is_member(p_business)) then raise exception 'Not a member of this business' using errcode = '42501'; end if;
  if private.module_on(p_business, 'orders') and private.has_perm(p_business, 'orders.view') then
    v := v || jsonb_build_object('orders_open', (select count(*) from public.orders where business_id = p_business and status in ('new', 'accepted', 'processing', 'ready')));
  end if;
  if private.module_on(p_business, 'orders') and private.has_perm(p_business, 'reports.view') then
    v := v || jsonb_build_object('sales_today', (select jsonb_build_object('orders', count(*), 'revenue', coalesce(sum(total), 0)) from public.orders
      where business_id = p_business and created_at >= v_day0 and payment_status = 'paid'),
      'sales_7d', (select coalesce(jsonb_agg(jsonb_build_object('day', g.d, 'revenue', coalesce(x.rev, 0)) order by g.d), '[]')
        from generate_series(v_today - 6, v_today, interval '1 day') g(d)
        left join (select (created_at at time zone 'Asia/Kolkata')::date d, sum(total) rev from public.orders where business_id = p_business and payment_status = 'paid' and created_at >= v_day0 - interval '7 days' group by 1) x on x.d = g.d::date));
  end if;
  if private.module_on(p_business, 'appointments') and private.has_perm(p_business, 'orders.view') then
    v := v || jsonb_build_object('bookings_today', (select count(*) from public.appointments where business_id = p_business and starts_at >= v_day0 and starts_at < v_day0 + interval '1 day' and status not in ('cancelled', 'no_show')),
      'bookings_requested', (select count(*) from public.appointments where business_id = p_business and status = 'requested' and starts_at >= now()));
  end if;
  if private.module_on(p_business, 'reservations') and private.has_perm(p_business, 'orders.view') then
    v := v || jsonb_build_object('reservations_requested', (select count(*) from public.reservations where business_id = p_business and status = 'requested' and starts_at >= now()));
  end if;
  if private.module_on(p_business, 'enquiries') and private.has_perm(p_business, 'customers.view') then
    v := v || jsonb_build_object('inbox_new', (select count(*) from public.form_submissions where business_id = p_business and status = 'new'));
  end if;
  if private.module_on(p_business, 'reviews') and private.has_perm(p_business, 'settings.manage') then
    v := v || jsonb_build_object('reviews_pending', (select count(*) from public.reviews where business_id = p_business and status = 'pending'),
      'rating', (select jsonb_build_object('average', round(avg(rating)::numeric, 1), 'count', count(*)) from public.reviews where business_id = p_business and status = 'approved'));
  end if;
  if private.module_on(p_business, 'events') and private.has_perm(p_business, 'orders.view') then
    v := v || jsonb_build_object('events_upcoming', (select count(*) from public.events where business_id = p_business and starts_at >= now()));
  end if;
  if private.module_on(p_business, 'analytics') and (private.is_admin() or coalesce(private.member_role(p_business)::text, '') = 'owner') then
    v := v || jsonb_build_object('visits_7d', (select jsonb_build_object('views', coalesce(sum(views), 0), 'visitors', coalesce(sum(visitors), 0)) from public.site_stats_daily where business_id = p_business and day > v_today - 7));
  end if;
  return v;
end;
$$;

-- ── Triggers, grants & RLS ──────────────────────────────────────────────────
create trigger forms_touch before update on public.forms for each row execute function private.touch_updated_at();
create trigger reservations_touch before update on public.reservations for each row execute function private.touch_updated_at();
create trigger events_touch before update on public.events for each row execute function private.touch_updated_at();
create trigger booking_settings_touch before update on public.booking_settings for each row execute function private.touch_updated_at();
create trigger loyalty_settings_touch before update on public.loyalty_settings for each row execute function private.touch_updated_at();
create or replace function private.version_bump() returns trigger language plpgsql set search_path = '' as $$
begin new.version := old.version + 1; return new; end; $$;
create trigger reservations_version before update on public.reservations for each row execute function private.version_bump();
create trigger reviews_audit after delete on public.reviews for each row execute function private.audit_row();
create trigger loyalty_settings_audit after insert or update on public.loyalty_settings for each row execute function private.audit_row();

do $$
declare f text;
begin
  foreach f in array array[
    'track_view(text, text, text, boolean)', 'booking_options(text)', 'booking_slots(text, uuid, date)',
    'book_appointment(text, uuid, date, text, text, text, text, text, text)', 'form_definition(text, text)',
    'submit_form(text, text, jsonb, text, text)', 'submit_review(text, text, int, text, text)', 'site_reviews(text, int)',
    'reservation_options(text)', 'reservation_slots(text, date, int)', 'request_reservation(text, date, text, int, text, text, text, text, text)',
    'site_events(text)', 'rsvp_event(text, uuid, text, text, text, int, text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['analytics_summary(uuid, int)', 'event_check_in(uuid, text)', 'redeem_points(uuid, int)', 'customer_timeline(uuid)', 'owner_dashboard(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

revoke all on public.site_stats_daily, public.site_stats_pages, public.site_stats_sources, public.booking_settings, public.forms, public.form_submissions,
  public.reviews, public.reservations, public.events, public.event_rsvps, public.loyalty_settings, public.loyalty_ledger from anon;
-- Statistics and the loyalty ledger are written only by the functions above.
revoke insert, update, delete on public.site_stats_daily, public.site_stats_pages, public.site_stats_sources, public.loyalty_ledger from authenticated;
-- Points only change through the ledger.
revoke update on public.customers from authenticated;
grant update (name, phone, email, notes, tags) on public.customers to authenticated;
-- Submissions: staff can change the status only.
revoke insert, update on public.form_submissions from authenticated;
grant update (status) on public.form_submissions to authenticated;

alter table public.site_stats_daily enable row level security;
alter table public.site_stats_pages enable row level security;
alter table public.site_stats_sources enable row level security;
create policy stats_daily_owner on public.site_stats_daily for select to authenticated using ((select private.is_admin()) or (select private.member_role(business_id)) = 'owner');
create policy stats_pages_owner on public.site_stats_pages for select to authenticated using ((select private.is_admin()) or (select private.member_role(business_id)) = 'owner');
create policy stats_sources_owner on public.site_stats_sources for select to authenticated using ((select private.is_admin()) or (select private.member_role(business_id)) = 'owner');

alter table public.booking_settings enable row level security;
create policy booking_settings_select on public.booking_settings for select to authenticated using ((select private.is_member(business_id)) or (select private.is_admin()));
create policy booking_settings_write on public.booking_settings for all to authenticated
  using ((select private.has_perm(business_id, 'settings.manage'))) with check ((select private.has_perm(business_id, 'settings.manage')));

alter table public.forms enable row level security;
create policy forms_select on public.forms for select to authenticated using ((select private.module_on(business_id, 'enquiries')) and (select private.has_perm(business_id, 'customers.view')));
create policy forms_write on public.forms for all to authenticated
  using ((select private.module_on(business_id, 'enquiries')) and (select private.has_perm(business_id, 'settings.manage')))
  with check ((select private.module_on(business_id, 'enquiries')) and (select private.has_perm(business_id, 'settings.manage')));
alter table public.form_submissions enable row level security;
create policy submissions_select on public.form_submissions for select to authenticated using ((select private.module_on(business_id, 'enquiries')) and (select private.has_perm(business_id, 'customers.view')));
create policy submissions_update on public.form_submissions for update to authenticated
  using ((select private.module_on(business_id, 'enquiries')) and (select private.has_perm(business_id, 'customers.view')))
  with check ((select private.module_on(business_id, 'enquiries')) and (select private.has_perm(business_id, 'customers.view')));
create policy submissions_delete on public.form_submissions for delete to authenticated using ((select private.has_perm(business_id, 'settings.manage')));

alter table public.reviews enable row level security;
create policy reviews_select on public.reviews for select to authenticated using ((select private.module_on(business_id, 'reviews')) and (select private.is_member(business_id)) or (select private.is_admin()));
create policy reviews_write on public.reviews for all to authenticated
  using ((select private.module_on(business_id, 'reviews')) and (select private.has_perm(business_id, 'settings.manage')))
  with check ((select private.module_on(business_id, 'reviews')) and (select private.has_perm(business_id, 'settings.manage')));

alter table public.reservations enable row level security;
create policy reservations_select on public.reservations for select to authenticated using ((select private.module_on(business_id, 'reservations')) and (select private.has_perm(business_id, 'orders.view')));
create policy reservations_write on public.reservations for all to authenticated
  using ((select private.module_on(business_id, 'reservations')) and (select private.has_perm(business_id, 'orders.update')))
  with check ((select private.module_on(business_id, 'reservations')) and (select private.has_perm(business_id, 'orders.update')));

alter table public.events enable row level security;
create policy events_select on public.events for select to authenticated using ((select private.module_on(business_id, 'events')) and (select private.is_member(business_id)) or (select private.is_admin()));
create policy events_write on public.events for all to authenticated
  using ((select private.module_on(business_id, 'events')) and (select private.has_perm(business_id, 'settings.manage')))
  with check ((select private.module_on(business_id, 'events')) and (select private.has_perm(business_id, 'settings.manage')));
alter table public.event_rsvps enable row level security;
create policy rsvps_select on public.event_rsvps for select to authenticated using ((select private.module_on(business_id, 'events')) and (select private.has_perm(business_id, 'orders.view')));
create policy rsvps_update on public.event_rsvps for update to authenticated
  using ((select private.module_on(business_id, 'events')) and (select private.has_perm(business_id, 'orders.update')))
  with check ((select private.module_on(business_id, 'events')) and (select private.has_perm(business_id, 'orders.update')));
revoke insert on public.event_rsvps from authenticated;

alter table public.loyalty_settings enable row level security;
create policy loyalty_settings_select on public.loyalty_settings for select to authenticated using ((select private.is_member(business_id)) or (select private.is_admin()));
create policy loyalty_settings_write on public.loyalty_settings for all to authenticated
  using ((select private.module_on(business_id, 'loyalty')) and (select private.has_perm(business_id, 'settings.manage')))
  with check ((select private.module_on(business_id, 'loyalty')) and (select private.has_perm(business_id, 'settings.manage')));
alter table public.loyalty_ledger enable row level security;
create policy loyalty_ledger_select on public.loyalty_ledger for select to authenticated using ((select private.can_crm(business_id, 'customers.view')));

-- Service businesses (salons, tutors) without the orders module still need to manage the services
-- customers book. These extra policies cover service-type products only.
create policy products_services_select on public.products for select to authenticated
  using (kind = 'service' and (select private.module_on(business_id, 'appointments')) and (select private.is_member(business_id)));
create policy products_services_write on public.products for all to authenticated
  using (kind = 'service' and (select private.module_on(business_id, 'appointments')) and (select private.has_perm(business_id, 'products.manage')))
  with check (kind = 'service' and (select private.module_on(business_id, 'appointments')) and (select private.has_perm(business_id, 'products.manage')));
create policy variants_services_select on public.product_variants for select to authenticated
  using ((select private.module_on(business_id, 'appointments')) and (select private.is_member(business_id))
    and exists (select 1 from public.products p where p.id = product_id and p.kind = 'service'));
create policy variants_services_write on public.product_variants for all to authenticated
  using ((select private.module_on(business_id, 'appointments')) and (select private.has_perm(business_id, 'products.manage'))
    and exists (select 1 from public.products p where p.id = product_id and p.kind = 'service'))
  with check (exists (select 1 from public.products p where p.id = product_id and p.kind = 'service'
    and private.module_on(p.business_id, 'appointments') and private.has_perm(p.business_id, 'products.manage')));

alter publication supabase_realtime add table public.reservations, public.form_submissions;
