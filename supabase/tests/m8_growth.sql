-- M8 tests: public website functions (origin checks, honeypots, rate limits, capacity), analytics
-- privacy (owner only), forms inbox, reviews moderation, reservations, events + check-in, loyalty
-- points, CRM timeline and the owner dashboard. Rolled back at the end (see m0_rls.sql).
begin;

create temp table t_results (n serial, check_name text, ok boolean, detail text) on commit drop;
grant all on t_results to authenticated, anon, service_role;
grant usage, select on sequence t_results_n_seq to authenticated, anon, service_role;
create temp table t_ids (k text primary key, id uuid) on commit drop;
grant select, insert, update on t_ids to authenticated, anon, service_role;
create temp table t_val (k text primary key, v text) on commit drop;
grant all on t_val to authenticated, anon, service_role;
insert into t_ids values
  ('admin', gen_random_uuid()), ('ownerA', gen_random_uuid()), ('empA', gen_random_uuid()), ('ownerB', gen_random_uuid()),
  ('bizA', gen_random_uuid()), ('bizB', gen_random_uuid()), ('siteA', gen_random_uuid()), ('siteB', gen_random_uuid());

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', k || '@m8.invalid', 'x', now(), jsonb_build_object('full_name', k), now(), now()
from t_ids where k in ('admin', 'ownerA', 'empA', 'ownerB');
update public.profiles set must_change_password = false where id in (select id from t_ids);
update public.profiles set role = 'admin' where id = (select id from t_ids where k = 'admin');
insert into public.businesses (id, name) select id, k from t_ids where k in ('bizA', 'bizB');
insert into public.business_members (business_id, user_id, role, permissions) values
  ((select id from t_ids where k = 'bizA'), (select id from t_ids where k = 'ownerA'), 'owner', '{}'),
  ((select id from t_ids where k = 'bizA'), (select id from t_ids where k = 'empA'), 'employee', '{orders.view,orders.update,pos.sell}'),
  ((select id from t_ids where k = 'bizB'), (select id from t_ids where k = 'ownerB'), 'owner', '{}');
insert into public.sites (id, business_id, name, url, public_key) values
  ((select id from t_ids where k = 'siteA'), (select id from t_ids where k = 'bizA'), 'Site A', 'https://a.example/home', 'm8-key-a'),
  ((select id from t_ids where k = 'siteB'), (select id from t_ids where k = 'bizB'), 'Site B', 'https://b.example', 'm8-key-b');
insert into public.business_modules (business_id, module_key)
select (select id from t_ids where k = 'bizA'), m from unnest(array['analytics', 'enquiries', 'booking_requests', 'appointments', 'reviews', 'reservations', 'restaurant', 'events', 'loyalty', 'orders', 'pos']) m;
insert into public.business_modules (business_id, module_key) select (select id from t_ids where k = 'bizB'), m from unnest(array['analytics', 'orders']) m;

create or replace function pg_temp.act_as(who text) returns void language plpgsql as $$
begin
  reset role;
  if who = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', (select id from t_ids where k = who), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
end $$;
-- A browser on a given website (origin) and IP.
create or replace function pg_temp.browser(origin text, ip text default '203.0.113.7') returns void language plpgsql as $$
begin
  perform pg_temp.act_as('anon');
  perform set_config('request.headers', json_build_object('origin', origin, 'x-real-ip', ip, 'user-agent', 'TestBrowser/1.0')::text, true);
end $$;
create or replace function pg_temp.fails(stmt text) returns boolean language plpgsql as $$
begin
  execute stmt;
  return false;
exception when others then
  return true;
end $$;
create or replace function pg_temp.err(stmt text) returns text language plpgsql as $$
begin
  execute stmt;
  return null;
exception when others then
  return sqlerrm;
end $$;
create or replace function pg_temp.id(k text) returns uuid language sql as $$ select id from t_ids where t_ids.k = $1 $$;
create or replace function pg_temp.v(k text) returns text language sql as $$ select v from t_val where t_val.k = $1 $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
insert into t_val values ('tomorrow', ((now() at time zone 'Asia/Kolkata')::date + 1)::text);

-- ── Analytics ───────────────────────────────────────────────────────────────
select pg_temp.browser('https://a.example');
select public.track_view('m8-key-a', '/menu?x=1', 'https://www.google.com/search', true);
select public.track_view('m8-key-a', '/', null, true);
select pg_temp.browser('https://evil.example');
select public.track_view('m8-key-a', '/stolen', null, false);
select pg_temp.browser('https://a.example', '198.51.100.9');
select public.track_view('m8-key-a', '/menu', 'https://instagram.com/p/1', false);
select pg_temp.act_as('ownerA');
insert into t_results (check_name, ok, detail)
select 'views counted from the allowed origin only', (j -> 'totals' ->> 'views')::int = 3, j ->> 'totals' from (select public.analytics_summary(pg_temp.id('bizA'), 7) j) x;
insert into t_results (check_name, ok, detail)
select 'same visitor counted once a day', (j -> 'totals' ->> 'visitors')::int = 2, j ->> 'totals' from (select public.analytics_summary(pg_temp.id('bizA'), 7) j) x;
insert into t_results (check_name, ok, detail)
select 'query strings stripped; top page /menu', j -> 'pages' -> 0 ->> 'path' = '/menu' and (j -> 'pages' -> 0 ->> 'views')::int = 2, j ->> 'pages' from (select public.analytics_summary(pg_temp.id('bizA'), 7) j) x;
insert into t_results (check_name, ok, detail)
select 'referrers grouped (Google, Instagram)', (select count(*) from jsonb_array_elements(j -> 'sources') e where e ->> 'source' in ('Google', 'Instagram')) = 2, j ->> 'sources'
from (select public.analytics_summary(pg_temp.id('bizA'), 7) j) x;
select pg_temp.act_as('empA');
insert into t_results (check_name, ok) values
  ('employees cannot see analytics (function)', pg_temp.fails(format('select public.analytics_summary(%L)', pg_temp.id('bizA'))));
insert into t_results (check_name, ok) select 'employees cannot read the stats tables', count(*) = 0 from public.site_stats_daily;
select pg_temp.act_as('ownerB');
insert into t_results (check_name, ok) values ('another owner cannot see this analytics', pg_temp.fails(format('select public.analytics_summary(%L)', pg_temp.id('bizA'))));
insert into t_results (check_name, ok) select 'another owner reads no foreign stats', count(*) = 0 from public.site_stats_pages where business_id = pg_temp.id('bizA');
select pg_temp.act_as('ownerA');
insert into t_results (check_name, ok) values ('nobody writes stats directly', pg_temp.fails(format($$insert into public.site_stats_daily (site_id, business_id, day, views) values (%L, %L, current_date, 999)$$, pg_temp.id('siteA'), pg_temp.id('bizA'))));

-- ── Online booking ──────────────────────────────────────────────────────────
select pg_temp.act_as('ownerA');
insert into public.products (business_id, name, kind, duration_min) values (pg_temp.id('bizA'), 'Haircut', 'service', 30);
insert into t_ids select 'svc', id from public.products where business_id = pg_temp.id('bizA') and name = 'Haircut';
insert into public.product_variants (business_id, product_id, name, price) values (pg_temp.id('bizA'), pg_temp.id('svc'), 'Standard', 350);
insert into public.booking_settings (business_id, kind, open_time, close_time, days, slot_minutes, capacity, min_notice_minutes, max_days_ahead)
values (pg_temp.id('bizA'), 'booking', '10:00', '12:00', '{0,1,2,3,4,5,6}', 30, 1, 0, 60);
select pg_temp.browser('https://a.example');
insert into t_results (check_name, ok, detail)
select 'booking options list the service with price', j -> 'services' -> 0 ->> 'name' = 'Haircut' and (j -> 'services' -> 0 ->> 'price')::numeric = 350, j::text
from (select public.booking_options('m8-key-a') j) x;
insert into t_results (check_name, ok, detail)
select 'four free slots in a 2-hour day', jsonb_array_length(j) = 4, j::text from (select public.booking_slots('m8-key-a', pg_temp.id('svc'), pg_temp.v('tomorrow')::date) j) x;
insert into t_results (check_name, ok, detail)
select 'visitor books 10:30', (j ->> 'status') = 'requested', j::text
from (select public.book_appointment('m8-key-a', pg_temp.id('svc'), pg_temp.v('tomorrow')::date, '10:30', 'Asha Rao', '98000 12345', 'asha@example.com', 'First visit') j) x;
insert into t_results (check_name, ok, detail)
select 'booked slot disappears', not (j ? '10:30') and jsonb_array_length(j) = 3, j::text from (select public.booking_slots('m8-key-a', pg_temp.id('svc'), pg_temp.v('tomorrow')::date) j) x;
insert into t_results (check_name, ok, detail) values ('the same slot cannot be booked twice',
  pg_temp.err(format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'm8-key-a', pg_temp.id('svc'), pg_temp.v('tomorrow'), '10:30', 'Ravi', '9800099999')) like '%just taken%', null);
insert into t_results (check_name, ok) values ('bad phone refused',
  pg_temp.fails(format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'm8-key-a', pg_temp.id('svc'), pg_temp.v('tomorrow'), '11:00', 'Ravi', '123')));
select public.book_appointment('m8-key-a', pg_temp.id('svc'), pg_temp.v('tomorrow')::date, '11:00', 'Bot', '9800011111', null, null, 'http://spam');
select pg_temp.browser('https://evil.example');
insert into t_results (check_name, ok) values ('other websites cannot book',
  pg_temp.fails(format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'm8-key-a', pg_temp.id('svc'), pg_temp.v('tomorrow'), '11:00', 'Ravi', '9800099999')));
select pg_temp.browser('https://b.example');
insert into t_results (check_name, ok) values ('booking needs the module', pg_temp.fails('select public.booking_options(''m8-key-b'')'));
reset role;
insert into t_results (check_name, ok, detail)
select 'one website booking stored (honeypot ignored), linked to a customer', count(*) = 1 and bool_and(source = 'website' and customer_id is not null and status = 'requested'), count(*)::text
from public.appointments where business_id = pg_temp.id('bizA');
insert into t_results (check_name, ok, detail)
select 'customer created from the booking', count(*) = 1 and bool_and(phone = '+919800012345' and source = 'booking'), count(*)::text from public.customers where business_id = pg_temp.id('bizA');

-- Service businesses without the orders module manage services (only services).
reset role;
insert into public.business_modules (business_id, module_key) select pg_temp.id('bizB'), 'appointments';
update public.business_modules set enabled = false where business_id = pg_temp.id('bizB') and module_key = 'orders';
select pg_temp.act_as('ownerB');
insert into t_results (check_name, ok) values
  ('appointment-only business can add a service', not pg_temp.fails(format($$insert into public.products (business_id, name, kind, duration_min) values (%L, 'Facial', 'service', 45)$$, pg_temp.id('bizB')))),
  ('…but not a physical product', pg_temp.fails(format($$insert into public.products (business_id, name, kind) values (%L, 'Shampoo', 'good')$$, pg_temp.id('bizB'))));
insert into t_results (check_name, ok) values ('…and can price it', not pg_temp.fails(format($$insert into public.product_variants (business_id, product_id, name, price) select %L, id, 'Standard', 900 from public.products where name = 'Facial'$$, pg_temp.id('bizB'))));
insert into t_results (check_name, ok) select 'other businesses’ services stay hidden', count(*) = 0 from public.products where business_id = pg_temp.id('bizA');
reset role;
update public.business_modules set enabled = true where business_id = pg_temp.id('bizB') and module_key = 'orders';

-- ── Forms & inbox ───────────────────────────────────────────────────────────
select pg_temp.act_as('ownerA');
insert into public.forms (business_id, name, slug, fields) values (pg_temp.id('bizA'), 'Enquiry', 'enquiry', '[
  {"key":"name","label":"Name","type":"text","required":true},
  {"key":"phone","label":"Phone","type":"tel","required":true},
  {"key":"email","label":"Email","type":"email"},
  {"key":"topic","label":"Topic","type":"select","options":["Catering","Party"]},
  {"key":"message","label":"Message","type":"textarea"}]');
select pg_temp.browser('https://a.example', '192.0.2.50');
insert into t_results (check_name, ok, detail)
select 'form definition is public for the site', jsonb_array_length(j -> 'fields') = 5, j ->> 'name' from (select public.form_definition('m8-key-a', 'enquiry') j) x;
insert into t_results (check_name, ok, detail)
select 'valid submission accepted', (j ->> 'ok')::boolean, j::text
from (select public.submit_form('m8-key-a', 'enquiry', '{"name":"Meera","phone":"9800022222","topic":"Party","message":"Birthday for 20","evil":"ignored"}', '/contact') j) x;
insert into t_results (check_name, ok) values
  ('missing required field refused', pg_temp.err($$select public.submit_form('m8-key-a', 'enquiry', '{"name":"Meera"}')$$) like '%Phone%'),
  ('option outside the list refused', pg_temp.fails($$select public.submit_form('m8-key-a', 'enquiry', '{"name":"M","phone":"9800022222","topic":"Wedding"}')$$)),
  ('bad email refused', pg_temp.fails($$select public.submit_form('m8-key-a', 'enquiry', '{"name":"M","phone":"9800022222","email":"nope"}')$$));
select public.submit_form('m8-key-a', 'enquiry', '{"name":"Bot","phone":"9800033333"}', null, 'filled');
reset role;
insert into t_results (check_name, ok, detail)
select 'unknown fields dropped, honeypot marked spam', bool_and(case when status = 'new' then not (data ? 'evil') and data ->> 'topic' = 'Party' else status = 'spam' end) and count(*) = 2, string_agg(status, ',')
from public.form_submissions where business_id = pg_temp.id('bizA');
select pg_temp.act_as('empA');
insert into t_results (check_name, ok) select 'staff without customers.view see no submissions', count(*) = 0 from public.form_submissions;
select pg_temp.act_as('ownerA');
update public.form_submissions set status = 'read' where business_id = pg_temp.id('bizA') and status = 'new';
insert into t_results (check_name, ok) select 'owner marks a submission read', count(*) = 1 from public.form_submissions where status = 'read';
insert into t_results (check_name, ok) values ('submission contents cannot be edited',
  pg_temp.fails(format($$update public.form_submissions set data = '{}' where business_id = %L$$, pg_temp.id('bizA'))));

-- ── Reviews ─────────────────────────────────────────────────────────────────
select pg_temp.browser('https://a.example', '192.0.2.60');
select public.submit_review('m8-key-a', 'Kiran', 5, 'Lovely staff');
select public.submit_review('m8-key-a', 'Neha', 3, 'Okay');
insert into t_results (check_name, ok, detail) select 'pending reviews are not shown', (j ->> 'count')::int = 0, j::text from (select public.site_reviews('m8-key-a') j) x;
select public.submit_review('m8-key-a', 'Sam', 4, null);
insert into t_results (check_name, ok) values ('review rate limit (3 a day per visitor)', pg_temp.fails($$select public.submit_review('m8-key-a', 'Spam', 1, 'x')$$));
insert into t_results (check_name, ok) values ('rating must be 1–5', pg_temp.fails($$select public.submit_review('m8-key-a', 'X', 9)$$));
select pg_temp.act_as('empA');
update public.reviews set status = 'approved' where business_id = pg_temp.id('bizA');
insert into t_results (check_name, ok) select 'employees cannot approve reviews', count(*) = 0 from public.reviews where status = 'approved';
select pg_temp.act_as('ownerA');
update public.reviews set status = 'approved', reply = 'Thank you!' where business_id = pg_temp.id('bizA') and name in ('Kiran', 'Neha');
select pg_temp.browser('https://a.example');
insert into t_results (check_name, ok, detail)
select 'approved reviews shown with average', (j ->> 'count')::int = 2 and (j ->> 'average')::numeric = 4.0 and j -> 'reviews' -> 0 ->> 'name' = 'Kiran', j::text
from (select public.site_reviews('m8-key-a') j) x;

-- ── Reservations ────────────────────────────────────────────────────────────
select pg_temp.act_as('ownerA');
insert into public.restaurant_tables (business_id, label, area, seats) values (pg_temp.id('bizA'), 'T1', 'Patio', 4), (pg_temp.id('bizA'), 'T2', 'Indoor', 2);
insert into public.booking_settings (business_id, kind, open_time, close_time, days, slot_minutes, capacity, max_party, min_notice_minutes, max_days_ahead)
values (pg_temp.id('bizA'), 'reservation', '18:00', '22:00', '{0,1,2,3,4,5,6}', 30, 6, 6, 0, 30);
select pg_temp.browser('https://a.example', '192.0.2.70');
insert into t_results (check_name, ok, detail) select 'reservation areas from tables', j -> 'areas' @> '["Patio","Indoor"]', j::text from (select public.reservation_options('m8-key-a') j) x;
insert into t_results (check_name, ok, detail)
select 'party of 4 at 19:00 accepted', (j ->> 'status') = 'requested', j::text
from (select public.request_reservation('m8-key-a', pg_temp.v('tomorrow')::date, '19:00', 4, 'Dev', '9800044444', 'Patio') j) x;
insert into t_results (check_name, ok) values ('another 4 at 19:00 exceeds the 6 seats', pg_temp.fails(format($$select public.request_reservation('m8-key-a', %L, '19:00', 4, 'Zoya', '9800055555')$$, pg_temp.v('tomorrow'))));
insert into t_results (check_name, ok) values ('a party of 2 still fits', not pg_temp.fails(format($$select public.request_reservation('m8-key-a', %L, '19:00', 2, 'Zoya', '9800055555')$$, pg_temp.v('tomorrow'))));
insert into t_results (check_name, ok) values ('party above the maximum refused', pg_temp.fails(format($$select public.request_reservation('m8-key-a', %L, '20:30', 9, 'Big', '9800066666')$$, pg_temp.v('tomorrow'))));
select pg_temp.act_as('empA');
update public.reservations set status = 'confirmed' where business_id = pg_temp.id('bizA') and name = 'Dev';
insert into t_results (check_name, ok) select 'staff confirm reservations', count(*) = 1 from public.reservations where status = 'confirmed';

-- ── Events & RSVP ───────────────────────────────────────────────────────────
select pg_temp.act_as('ownerA');
insert into public.events (business_id, title, starts_at, capacity, published) values (pg_temp.id('bizA'), 'Open mic', now() + interval '2 days', 3, true), (pg_temp.id('bizA'), 'Draft', now() + interval '3 days', null, false);
insert into t_ids select 'event', id from public.events where title = 'Open mic';
select pg_temp.browser('https://a.example', '192.0.2.80');
insert into t_results (check_name, ok, detail)
select 'only published events listed, with spots left', jsonb_array_length(j) = 1 and (j -> 0 ->> 'spots_left')::int = 3, j::text from (select public.site_events('m8-key-a') j) x;
insert into t_val select 'code', public.rsvp_event('m8-key-a', pg_temp.id('event'), 'Ira', '9800077777', null, 2) ->> 'code';
insert into t_results (check_name, ok, detail) select 'RSVP returns a check-in code', pg_temp.v('code') ~ '^[0-9A-F]{8}$', pg_temp.v('code');
insert into t_results (check_name, ok) values ('full event refuses more guests', pg_temp.err(format($$select public.rsvp_event('m8-key-a', %L, 'Om', '9800088888', null, 2)$$, pg_temp.id('event'))) like '%full%');
select pg_temp.act_as('empA');
insert into t_results (check_name, ok, detail) select 'staff check a guest in by code', (j ->> 'ok')::boolean and (j ->> 'guests')::int = 2, j::text from (select public.event_check_in(pg_temp.id('bizA'), lower(pg_temp.v('code'))) j) x;
insert into t_results (check_name, ok, detail) select 'a code works once', not (j ->> 'ok')::boolean and j ->> 'status' = 'checked_in', j::text from (select public.event_check_in(pg_temp.id('bizA'), pg_temp.v('code')) j) x;
select pg_temp.act_as('ownerB');
insert into t_results (check_name, ok) values ('other businesses cannot check in', pg_temp.fails(format('select public.event_check_in(%L, %L)', pg_temp.id('bizA'), pg_temp.v('code'))));

-- ── Loyalty ─────────────────────────────────────────────────────────────────
select pg_temp.act_as('ownerA');
insert into public.loyalty_settings (business_id, points_per_100, rupees_per_point, min_redeem) values (pg_temp.id('bizA'), 10, 0.5, 20);
reset role;
insert into t_ids select 'cust', id from public.customers where business_id = pg_temp.id('bizA') and phone = '+919800012345';
insert into public.orders (business_id, number, channel, status, payment_status, customer_id, subtotal, total, idempotency_key)
values (pg_temp.id('bizA'), 501, 'pos', 'new', 'pending', pg_temp.id('cust'), 500, 500, 'm8-loyalty-1');
update public.orders set status = 'completed' where idempotency_key = 'm8-loyalty-1';
insert into t_results (check_name, ok) select 'no points before payment', points = 0 from public.customers where id = pg_temp.id('cust');
update public.orders set payment_status = 'paid' where idempotency_key = 'm8-loyalty-1';
update public.orders set notes = 'touch' where idempotency_key = 'm8-loyalty-1';
insert into t_results (check_name, ok, detail) select 'completed paid order earns points once', points = 50, points::text from public.customers where id = pg_temp.id('cust');
select pg_temp.act_as('ownerA');
insert into t_results (check_name, ok) values ('points cannot be edited directly', pg_temp.fails(format('update public.customers set points = 9999 where id = %L', pg_temp.id('cust'))));
select pg_temp.act_as('empA');
insert into t_results (check_name, ok) values ('redeem below the minimum refused', pg_temp.fails(format('select public.redeem_points(%L, 10)', pg_temp.id('cust'))));
insert into t_results (check_name, ok) values ('cannot redeem more than the balance', pg_temp.fails(format('select public.redeem_points(%L, 80)', pg_temp.id('cust'))));
insert into t_val select 'loyal', public.redeem_points(pg_temp.id('cust'), 40)::text;
reset role;
insert into t_results (check_name, ok, detail)
select 'redeeming makes a one-use discount code', d.kind = 'amount' and d.value = 20 and d.max_uses = 1 and c.points = 10, pg_temp.v('loyal')
from public.discounts d, public.customers c where d.code = (pg_temp.v('loyal')::jsonb ->> 'code') and c.id = pg_temp.id('cust');
update public.orders set status = 'refunded', payment_status = 'refunded' where idempotency_key = 'm8-loyalty-1';
insert into t_results (check_name, ok, detail) select 'refund takes back points, never below zero', points = 0, points::text from public.customers where id = pg_temp.id('cust');

-- ── CRM timeline & dashboard ────────────────────────────────────────────────
select pg_temp.act_as('ownerA');
insert into t_results (check_name, ok, detail)
select 'customer timeline joins booking, order and points', (select count(distinct e ->> 'kind') from jsonb_array_elements(j -> 'items') e) >= 3, j ->> 'items'
from (select public.customer_timeline(pg_temp.id('cust')) j) x;
insert into t_results (check_name, ok, detail)
select 'owner dashboard has inbox, reviews, bookings and visits', j ? 'inbox_new' and j ? 'reviews_pending' and j ? 'bookings_requested' and j ? 'visits_7d' and (j -> 'visits_7d' ->> 'views')::int = 3, j::text
from (select public.owner_dashboard(pg_temp.id('bizA')) j) x;
select pg_temp.act_as('empA');
insert into t_results (check_name, ok, detail)
select 'employee dashboard hides analytics and reviews', not (j ? 'visits_7d') and not (j ? 'reviews_pending') and j ? 'orders_open', j::text from (select public.owner_dashboard(pg_temp.id('bizA')) j) x;
insert into t_results (check_name, ok) values ('employees without customers.view cannot open timelines', pg_temp.fails(format('select public.customer_timeline(%L)', pg_temp.id('cust'))));
select pg_temp.act_as('ownerB');
insert into t_results (check_name, ok) values ('other owners cannot open this dashboard', pg_temp.fails(format('select public.owner_dashboard(%L)', pg_temp.id('bizA'))));
select pg_temp.act_as('anon');
insert into t_results (check_name, ok) values
  ('anon cannot read reviews table', pg_temp.fails('select count(*) from public.reviews')),
  ('anon cannot call the dashboard', pg_temp.fails(format('select public.owner_dashboard(%L)', pg_temp.id('bizA'))));

reset role;
do $$ begin
  raise exception 'TEST_RESULTS %', (select json_agg(json_build_object('n', n, 'check', check_name, 'ok', ok, 'detail', left(detail, 160)) order by n) from t_results);
end $$;
rollback;
