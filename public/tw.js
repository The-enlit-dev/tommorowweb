/*! Tomorrow Web site kit — analytics + booking, forms, reviews, reservations and events
 * Embed once:  <script src="https://YOUR-TOMORROW-WEB-SITE/tw.js" data-site="SITE_KEY" defer></script>
 * Then place any of these where you want them:
 *   <div data-tw="booking"></div>                       online booking (services + free slots)
 *   <div data-tw="form" data-form="enquiry"></div>       a form built in the portal (by its slug)
 *   <div data-tw="reviews" data-limit="6"></div>         approved reviews + "leave a review" form
 *   <div data-tw="reservation"></div>                    table reservation request
 *   <div data-tw="events"></div>                         upcoming events with RSVP
 * Options on the script tag: data-analytics="off", data-accent="#111111", data-theme="dark".
 * Analytics are cookie-free: no personal data, no cookie banner needed. Each feature only shows
 * when it is switched on for the business in the Tomorrow Web portal.
 */
;(function () {
  'use strict'
  var script = document.currentScript
  if (!script || window.__twKit) return
  window.__twKit = true
  var KEY = script.getAttribute('data-site')
  if (!KEY) return
  var API = (script.getAttribute('data-api') || 'https://rijxesngcmhpxhoptsck.supabase.co').replace(/\/$/, '')
  var ANON = script.getAttribute('data-key') || 'sb_publishable_z9ilwxZjkoAOQB4p6GljiQ_iRRJK7y1'
  var ACCENT = /^#[0-9a-f]{3,8}$/i.test(script.getAttribute('data-accent') || '') ? script.getAttribute('data-accent') : null
  var DARK = script.getAttribute('data-theme') === 'dark'

  function rpc(fn, args) {
    return fetch(API + '/rest/v1/rpc/' + fn, {
      method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify(args || {}), keepalive: fn === 'track_view',
    }).then(function (r) {
      return r.json().catch(function () { return null }).then(function (j) {
        if (!r.ok) throw new Error((j && (j.message || j.hint)) || 'Something went wrong. Please try again.')
        return j
      })
    })
  }

  /* ── Analytics ───────────────────────────────────────────────────────── */
  var lastPath = null
  function track() {
    var p = location.pathname
    if (p === lastPath) return
    lastPath = p
    var ref = lastPath && document.referrer && document.referrer.indexOf(location.host) > -1 ? '' : document.referrer
    rpc('track_view', { p_key: KEY, p_path: p, p_referrer: ref || null, p_mobile: matchMedia('(max-width: 760px)').matches }).catch(function () {})
  }
  if (script.getAttribute('data-analytics') !== 'off' && !/^(localhost|127\.)/.test(location.hostname) && navigator.doNotTrack !== '1') {
    track()
    var push = history.pushState
    history.pushState = function () { push.apply(this, arguments); setTimeout(track, 0) }
    addEventListener('popstate', track)
    document.addEventListener('astro:page-load', track)
  }

  /* ── Helpers ─────────────────────────────────────────────────────────── */
  function h(tag, attrs, kids) {
    var n = document.createElement(tag)
    if (attrs) for (var k in attrs) {
      if (attrs[k] == null || attrs[k] === false) continue
      if (k === 'text') n.textContent = attrs[k]
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k])
      else n.setAttribute(k, attrs[k] === true ? '' : attrs[k])
    }
    ;(kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c) })
    return n
  }
  var uid = 0
  function field(label, input, hint) {
    var id = 'twk-' + ++uid
    input.id = id
    return h('div', { class: 'twk-field' }, [h('label', { for: id, text: label }), input, hint ? h('small', { text: hint }) : null])
  }
  function honeypot() { return h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', class: 'twk-hp', 'aria-hidden': 'true' }) }
  function status(box) { var s = h('p', { class: 'twk-status', role: 'status', 'aria-live': 'polite' }); box.appendChild(s); return s }
  function busy(form, on) { Array.prototype.forEach.call(form.querySelectorAll('button,input,select,textarea'), function (e) { e.disabled = on }) }
  function today(offset) { var d = new Date(Date.now() + (offset || 0) * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
  function niceDate(iso) { return new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }
  function rupees(n) { return n == null ? '' : '₹' + Number(n).toLocaleString('en-IN') }
  function stars(n) { var s = ''; for (var i = 1; i <= 5; i++) s += i <= n ? '★' : '☆'; return s }
  function fail(box, msg) { box.innerHTML = ''; box.appendChild(h('p', { class: 'twk-muted', text: msg })) }

  /* ── Slot picker shared by booking and reservations ─────────────────── */
  function slotPicker(load, onPick) {
    var wrap = h('div', { class: 'twk-slots', role: 'radiogroup', 'aria-label': 'Available times' })
    function render(times) {
      wrap.innerHTML = ''
      onPick(null)
      if (!times.length) { wrap.appendChild(h('p', { class: 'twk-muted', text: 'No free times that day — try another date.' })); return }
      times.forEach(function (t) {
        var b = h('button', { type: 'button', class: 'twk-slot', role: 'radio', 'aria-checked': 'false', text: t, onclick: function () {
          Array.prototype.forEach.call(wrap.children, function (c) { c.setAttribute('aria-checked', 'false') })
          b.setAttribute('aria-checked', 'true'); onPick(t)
        } })
        wrap.appendChild(b)
      })
    }
    return { el: wrap, refresh: function () { wrap.innerHTML = '<p class="twk-muted">Loading times…</p>'; load().then(render).catch(function (e) { wrap.innerHTML = ''; wrap.appendChild(h('p', { class: 'twk-muted', text: e.message })) }) } }
  }

  /* ── Booking ─────────────────────────────────────────────────────────── */
  function booking(box) {
    rpc('booking_options', { p_key: KEY }).then(function (o) {
      if (!o.services.length) return fail(box, 'Online booking opens soon.')
      var time = null
      var svc = h('select', { required: true }, o.services.map(function (s) { return h('option', { value: s.id, text: s.name + ' · ' + s.minutes + ' min' + (s.price != null ? ' · ' + rupees(s.price) : '') }) }))
      var date = h('input', { type: 'date', required: true, min: today(), max: today(o.max_days_ahead), value: today(1) })
      var picker = slotPicker(function () { return rpc('booking_slots', { p_key: KEY, p_service: svc.value, p_date: date.value }) }, function (t) { time = t })
      svc.addEventListener('change', picker.refresh)
      date.addEventListener('change', picker.refresh)
      var name = h('input', { required: true, autocomplete: 'name', maxlength: '120' })
      var phone = h('input', { required: true, type: 'tel', autocomplete: 'tel', inputmode: 'tel' })
      var note = h('textarea', { rows: '2', maxlength: '500' })
      var hp = honeypot()
      var form = h('form', { class: 'twk-form', novalidate: true }, [
        field('Service', svc), field('Date', date), h('div', { class: 'twk-field' }, [h('span', { class: 'twk-label', text: 'Time' }), picker.el]),
        field('Your name', name), field('Phone', phone, 'We’ll confirm on this number.'), field('Anything we should know? (optional)', note), hp,
        h('button', { class: 'twk-btn', type: 'submit', text: 'Request booking' }),
      ])
      var st = status(form)
      form.addEventListener('submit', function (e) {
        e.preventDefault()
        if (!time) { st.textContent = 'Please pick a time.'; return }
        if (!form.reportValidity()) return
        busy(form, true); st.textContent = 'Sending…'
        rpc('book_appointment', { p_key: KEY, p_service: svc.value, p_date: date.value, p_time: time, p_name: name.value, p_phone: phone.value, p_note: note.value || null, p_website: hp.value || null })
          .then(function () { box.innerHTML = ''; box.appendChild(h('div', { class: 'twk-done' }, [h('strong', { text: 'Booking requested ✓' }), h('p', { text: svc.options[svc.selectedIndex].text.split(' · ')[0] + ' on ' + date.value + ' at ' + time + '. We’ll confirm shortly.' })])) })
          .catch(function (err) { busy(form, false); st.textContent = err.message; picker.refresh() })
      })
      box.innerHTML = ''
      if (o.note) box.appendChild(h('p', { class: 'twk-muted', text: o.note }))
      box.appendChild(form)
      picker.refresh()
    }).catch(function () { box.innerHTML = '' })
  }

  /* ── Forms ───────────────────────────────────────────────────────────── */
  function formWidget(box) {
    var slug = box.getAttribute('data-form') || 'enquiry'
    rpc('form_definition', { p_key: KEY, p_slug: slug }).then(function (def) {
      var inputs = {}
      var kids = def.fields.map(function (f) {
        var el
        if (f.type === 'textarea') el = h('textarea', { rows: '4', maxlength: '4000' })
        else if (f.type === 'select') el = h('select', {}, [h('option', { value: '', text: 'Choose…' })].concat((f.options || []).map(function (o) { return h('option', { value: o, text: o }) })))
        else el = h('input', { type: f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', maxlength: '300', autocomplete: f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : f.key === 'name' ? 'name' : 'off' })
        el.name = f.key
        if (f.required) el.required = true
        inputs[f.key] = el
        return field(f.label + (f.required ? '' : ' (optional)'), el, f.hint)
      })
      var hp = honeypot()
      var form = h('form', { class: 'twk-form', novalidate: true }, kids.concat([hp, h('button', { class: 'twk-btn', type: 'submit', text: box.getAttribute('data-button') || 'Send' })]))
      var st = status(form)
      form.addEventListener('submit', function (e) {
        e.preventDefault()
        if (!form.reportValidity()) return
        var data = {}
        for (var k in inputs) if (inputs[k].value) data[k] = inputs[k].value
        busy(form, true); st.textContent = 'Sending…'
        rpc('submit_form', { p_key: KEY, p_slug: slug, p_data: data, p_page: location.pathname, p_website: hp.value || null })
          .then(function (r) { box.innerHTML = ''; box.appendChild(h('div', { class: 'twk-done' }, [h('strong', { text: 'Sent ✓' }), h('p', { text: r.message })])) })
          .catch(function (err) { busy(form, false); st.textContent = err.message })
      })
      box.innerHTML = ''
      box.appendChild(form)
    }).catch(function () { box.innerHTML = '' })
  }

  /* ── Reviews ─────────────────────────────────────────────────────────── */
  function reviews(box) {
    rpc('site_reviews', { p_key: KEY, p_limit: Number(box.getAttribute('data-limit')) || 6 }).then(function (r) {
      box.innerHTML = ''
      if (r.count) {
        box.appendChild(h('p', { class: 'twk-summary' }, [h('span', { class: 'twk-stars', 'aria-hidden': 'true', text: stars(Math.round(r.average)) }), ' ' + r.average + ' out of 5 · ' + r.count + ' review' + (r.count === 1 ? '' : 's')]))
        var list = h('div', { class: 'twk-reviews' })
        r.reviews.forEach(function (v) {
          list.appendChild(h('figure', { class: 'twk-review' }, [
            h('div', { class: 'twk-stars', role: 'img', 'aria-label': v.rating + ' out of 5', text: stars(v.rating) }),
            v.body ? h('blockquote', { text: v.body }) : null,
            h('figcaption', { text: v.name + ' · ' + new Date(v.date).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) }),
            v.reply ? h('p', { class: 'twk-reply', text: 'Reply: ' + v.reply }) : null,
          ]))
        })
        box.appendChild(list)
      }
      if (box.getAttribute('data-form') === 'off') return
      var rating = 0
      var starsRow = h('div', { class: 'twk-rate', role: 'radiogroup', 'aria-label': 'Your rating' })
      ;[1, 2, 3, 4, 5].forEach(function (n) {
        starsRow.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': n + ' star' + (n > 1 ? 's' : ''), text: '★', onclick: function () {
          rating = n
          Array.prototype.forEach.call(starsRow.children, function (b, i) { b.classList.toggle('on', i < n); b.setAttribute('aria-checked', String(i + 1 === n)) })
        } }))
      })
      var name = h('input', { required: true, maxlength: '80', autocomplete: 'name' })
      var body = h('textarea', { rows: '3', maxlength: '1000' })
      var hp = honeypot()
      var form = h('form', { class: 'twk-form twk-review-form', novalidate: true }, [h('strong', { text: 'Leave a review' }), h('div', { class: 'twk-field' }, [h('span', { class: 'twk-label', text: 'Rating' }), starsRow]),
        field('Your name', name), field('Your review (optional)', body), hp, h('button', { class: 'twk-btn', type: 'submit', text: 'Submit review' })])
      var st = status(form)
      form.addEventListener('submit', function (e) {
        e.preventDefault()
        if (!rating) { st.textContent = 'Please choose a star rating.'; return }
        if (!form.reportValidity()) return
        busy(form, true)
        rpc('submit_review', { p_key: KEY, p_name: name.value, p_rating: rating, p_body: body.value || null, p_website: hp.value || null })
          .then(function (r) { form.innerHTML = ''; form.appendChild(h('p', { class: 'twk-done', text: r.message })) })
          .catch(function (err) { busy(form, false); st.textContent = err.message })
      })
      box.appendChild(form)
    }).catch(function () { box.innerHTML = '' })
  }

  /* ── Reservations ────────────────────────────────────────────────────── */
  function reservation(box) {
    rpc('reservation_options', { p_key: KEY }).then(function (o) {
      var time = null
      var date = h('input', { type: 'date', required: true, min: today(), max: today(o.max_days_ahead), value: today() })
      var party = h('select', {}, Array.apply(null, { length: o.max_party }).map(function (_, i) { return h('option', { value: i + 1, text: (i + 1) + (i ? ' people' : ' person'), selected: i === 1 }) }))
      var picker = slotPicker(function () { return rpc('reservation_slots', { p_key: KEY, p_date: date.value, p_party: Number(party.value) }) }, function (t) { time = t })
      date.addEventListener('change', picker.refresh)
      party.addEventListener('change', picker.refresh)
      var area = o.areas.length ? h('select', {}, [h('option', { value: '', text: 'No preference' })].concat(o.areas.map(function (a) { return h('option', { value: a, text: a }) }))) : null
      var name = h('input', { required: true, autocomplete: 'name', maxlength: '120' })
      var phone = h('input', { required: true, type: 'tel', autocomplete: 'tel' })
      var note = h('input', { maxlength: '500', placeholder: 'Birthday, high chair…' })
      var hp = honeypot()
      var form = h('form', { class: 'twk-form', novalidate: true }, [
        h('div', { class: 'twk-row' }, [field('Date', date), field('Guests', party)]),
        h('div', { class: 'twk-field' }, [h('span', { class: 'twk-label', text: 'Time' }), picker.el]),
        area ? field('Seating', area) : null, field('Your name', name), field('Phone', phone), field('Note (optional)', note), hp,
        h('button', { class: 'twk-btn', type: 'submit', text: 'Request a table' }),
      ])
      var st = status(form)
      form.addEventListener('submit', function (e) {
        e.preventDefault()
        if (!time) { st.textContent = 'Please pick a time.'; return }
        if (!form.reportValidity()) return
        busy(form, true); st.textContent = 'Sending…'
        rpc('request_reservation', { p_key: KEY, p_date: date.value, p_time: time, p_party: Number(party.value), p_name: name.value, p_phone: phone.value, p_area: area && area.value || null, p_note: note.value || null, p_website: hp.value || null })
          .then(function () { box.innerHTML = ''; box.appendChild(h('div', { class: 'twk-done' }, [h('strong', { text: 'Table requested ✓' }), h('p', { text: party.value + ' guests on ' + date.value + ' at ' + time + '. We’ll confirm on ' + phone.value + '.' })])) })
          .catch(function (err) { busy(form, false); st.textContent = err.message; picker.refresh() })
      })
      box.innerHTML = ''
      if (o.note) box.appendChild(h('p', { class: 'twk-muted', text: o.note }))
      box.appendChild(form)
      picker.refresh()
    }).catch(function () { box.innerHTML = '' })
  }

  /* ── Events ──────────────────────────────────────────────────────────── */
  function events(box) {
    rpc('site_events', { p_key: KEY }).then(function (list) {
      box.innerHTML = ''
      if (!list.length) return fail(box, 'No upcoming events right now.')
      list.forEach(function (ev) {
        var card = h('article', { class: 'twk-event' }, [
          h('h3', { text: ev.title }),
          h('p', { class: 'twk-muted', text: niceDate(ev.starts_at) + (ev.location ? ' · ' + ev.location : '') + (ev.spots_left != null ? ' · ' + (ev.spots_left ? ev.spots_left + ' spots left' : 'Full') : '') }),
          ev.description ? h('p', { text: ev.description }) : null,
        ])
        if (ev.rsvp_open && ev.spots_left !== 0) {
          var name = h('input', { required: true, autocomplete: 'name', maxlength: '120' })
          var phone = h('input', { type: 'tel', autocomplete: 'tel' })
          var guests = h('select', {}, [1, 2, 3, 4, 5, 6].map(function (n) { return h('option', { value: n, text: n === 1 ? 'Just me' : n + ' people' }) }))
          var hp = honeypot()
          var form = h('form', { class: 'twk-form', novalidate: true }, [h('div', { class: 'twk-row' }, [field('Name', name), field('Phone', phone)]), field('Guests', guests), hp, h('button', { class: 'twk-btn', type: 'submit', text: 'RSVP' })])
          var st = status(form)
          form.addEventListener('submit', function (e) {
            e.preventDefault()
            if (!form.reportValidity()) return
            busy(form, true)
            rpc('rsvp_event', { p_key: KEY, p_event: ev.id, p_name: name.value, p_phone: phone.value || null, p_guests: Number(guests.value), p_website: hp.value || null })
              .then(function (r) { form.innerHTML = ''; form.appendChild(h('div', { class: 'twk-done' }, [h('strong', { text: 'You’re in ✓' }), h('p', { text: 'Show this code at the door:' }), h('p', { class: 'twk-code', text: r.code || '' })])) })
              .catch(function (err) { busy(form, false); st.textContent = err.message })
          })
          var toggle = h('button', { type: 'button', class: 'twk-btn twk-ghost', text: 'RSVP', 'aria-expanded': 'false', onclick: function () { form.hidden = !form.hidden; toggle.setAttribute('aria-expanded', String(!form.hidden)) } })
          form.hidden = true
          card.appendChild(toggle)
          card.appendChild(form)
        }
        box.appendChild(card)
      })
    }).catch(function () { box.innerHTML = '' })
  }

  /* ── Styles & mount ──────────────────────────────────────────────────── */
  var css = '.twk{--twk-ink:' + (DARK ? '#f4f4f4' : '#111') + ';--twk-muted:' + (DARK ? '#a3a3a3' : '#666') + ';--twk-line:' + (DARK ? '#2a2a2a' : '#ddd') + ';--twk-bg:' + (DARK ? '#121212' : '#fff') + ';--twk-accent:' + (ACCENT || (DARK ? '#fff' : '#111')) + ';--twk-on-accent:' + (DARK && !ACCENT ? '#111' : '#fff') + ';color:var(--twk-ink);font:inherit}' +
    '.twk-form{display:grid;gap:.85rem;max-width:34rem}.twk-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:.85rem}' +
    '.twk-field{display:grid;gap:.35rem}.twk-field label,.twk-label{font-size:.85rem;font-weight:600}.twk-field small,.twk-muted{color:var(--twk-muted);font-size:.85rem;margin:0}' +
    '.twk input,.twk select,.twk textarea{font:inherit;color:inherit;background:var(--twk-bg);border:1px solid var(--twk-line);border-radius:10px;padding:.65rem .75rem;width:100%;box-sizing:border-box}' +
    '.twk input:focus-visible,.twk select:focus-visible,.twk textarea:focus-visible,.twk button:focus-visible{outline:2px solid var(--twk-accent);outline-offset:2px}' +
    '.twk-btn{font:inherit;font-weight:600;border:1px solid var(--twk-accent);background:var(--twk-accent);color:var(--twk-on-accent);border-radius:999px;padding:.7rem 1.3rem;cursor:pointer;justify-self:start;transition:transform .2s,opacity .2s}' +
    '.twk-btn:hover{transform:translateY(-1px)}.twk-btn:disabled{opacity:.55;cursor:wait}.twk-ghost{background:transparent;color:var(--twk-ink);border-color:var(--twk-line)}' +
    '.twk-slots{display:flex;flex-wrap:wrap;gap:.4rem}.twk-slot{font:inherit;border:1px solid var(--twk-line);background:var(--twk-bg);color:inherit;border-radius:8px;padding:.45rem .7rem;cursor:pointer}' +
    '.twk-slot[aria-checked=true]{background:var(--twk-accent);color:var(--twk-on-accent);border-color:var(--twk-accent)}' +
    '.twk-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;opacity:0}.twk-status{min-height:1.2em;margin:0;font-size:.9rem}' +
    '.twk-done{border:1px solid var(--twk-line);border-radius:14px;padding:1rem 1.2rem}.twk-done p{margin:.3rem 0 0}' +
    '.twk-stars{color:#f5a623;letter-spacing:.1em}.twk-summary{font-weight:600}.twk-reviews{display:grid;grid-template-columns:repeat(auto-fill,minmax(16rem,1fr));gap:1rem;margin:1rem 0 1.5rem}' +
    '.twk-review{margin:0;border:1px solid var(--twk-line);border-radius:14px;padding:1rem}.twk-review blockquote{margin:.5rem 0}.twk-review figcaption{color:var(--twk-muted);font-size:.85rem}.twk-reply{font-size:.9rem;color:var(--twk-muted);border-left:2px solid var(--twk-line);padding-left:.6rem}' +
    '.twk-rate{display:flex;gap:.2rem}.twk-rate button{font-size:1.6rem;background:none;border:0;color:var(--twk-line);cursor:pointer;padding:0 .1rem}.twk-rate button.on{color:#f5a623}' +
    '.twk-event{border:1px solid var(--twk-line);border-radius:14px;padding:1rem 1.2rem;margin-bottom:1rem;display:grid;gap:.5rem}.twk-event h3{margin:0}.twk-code{font:700 1.5rem/1 ui-monospace,monospace;letter-spacing:.15em}'
  var mounts = { booking: booking, form: formWidget, reviews: reviews, reservation: reservation, events: events }
  function mount() {
    var nodes = document.querySelectorAll('[data-tw]:not([data-tw-ready])')
    if (!nodes.length) return
    if (!document.getElementById('twk-css')) document.head.appendChild(h('style', { id: 'twk-css', text: css }))
    Array.prototype.forEach.call(nodes, function (n) {
      var fn = mounts[n.getAttribute('data-tw')]
      if (!fn) return
      n.setAttribute('data-tw-ready', '')
      n.classList.add('twk')
      n.innerHTML = '<p class="twk-muted">Loading…</p>'
      fn(n)
    })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount)
  else mount()
  document.addEventListener('astro:page-load', mount)
})()
