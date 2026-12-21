// Growth tools: analytics (owner only), online booking, forms + inbox, reviews, table reservations,
// events + check-in, loyalty, and the website kit (embed codes + local-SEO markup).
import { useMemo, useState } from 'preact/hooks'
import { check, d, downloadCsv, dt, inr, sb } from '../lib'
import { BarChart, BarList, Delta } from '../charts'
import { Badge, CopyBox, Empty, ErrorNote, Field, Modal, PageHead, Portal, useAction, useApp, useLoad, formData } from '../ui'

type App = ReturnType<typeof useApp>
const KIT_SRC = () => `${location.origin}/tw.js`
const wa = (phone: string | null | undefined, text: string) => (phone ? `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}` : '')
const time = (s: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(new Date(s))
const dayLabel = (s: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(s))
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const isOwner = (app: App) => app.isAdmin || app.biz?.role === 'owner'

function useSite(bizId: string) {
  return useLoad(async () => ((check(await sb().from('sites').select('id, name, url, public_key').eq('business_id', bizId).order('created_at')) as any[])[0] ?? null), [bizId])
}

/** Embed instructions for one widget. */
function Embed({ bizId, tag, note }: { bizId: string; tag: string; note?: string }) {
  const site = useSite(bizId)
  if (site.loading) return null
  if (!site.data) return <p class="p-small p-muted">Add the business’s website in admin → Clients first; it gives the site its key.</p>
  return (
    <details class="p-card p-embed">
      <summary><strong>Put this on the website</strong> <span class="p-muted p-small">— two lines of HTML</span></summary>
      <p class="p-small p-muted">1. Once per site, before <code>&lt;/body&gt;</code> (also switches on analytics):</p>
      <CopyBox value={`<script src="${KIT_SRC()}" data-site="${site.data.public_key}" defer></script>`} />
      <p class="p-small p-muted">2. Where it should appear:</p>
      <CopyBox value={tag} />
      {note && <p class="p-small p-muted">{note}</p>}
    </details>
  )
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** Opening hours / slot settings shared by booking and reservations. */
function ScheduleSettings({ bizId, kind }: { bizId: string; kind: 'booking' | 'reservation' }) {
  const { busy, run } = useAction()
  const s = useLoad(async () => check(await sb().from('booking_settings').select('*').eq('business_id', bizId).eq('kind', kind).maybeSingle()) as any, [bizId, kind])
  if (s.loading) return null
  const v = s.data ?? { open_time: kind === 'reservation' ? '18:00' : '10:00', close_time: kind === 'reservation' ? '23:00' : '19:00', days: [1, 2, 3, 4, 5, 6], slot_minutes: 30, capacity: kind === 'reservation' ? 40 : 1, max_party: 10, min_notice_minutes: 120, max_days_ahead: 30, note: '' }
  return (
    <form class="p-card p-form" onSubmit={(e) => {
      const f = formData(e)
      const days = DAYS.map((_, i) => i).filter((i) => f[`day${i}`])
      run(async () => {
        const row = { business_id: bizId, kind, open_time: f.open, close_time: f.close, days, slot_minutes: Number(f.slot), capacity: Number(f.capacity), max_party: Number(f.max_party || 10),
          min_notice_minutes: Math.round(Number(f.notice) * 60), max_days_ahead: Number(f.ahead), note: f.note.trim() || null }
        check(await sb().from('booking_settings').upsert(row, { onConflict: 'business_id,kind' }))
        await s.reload()
      }, 'Settings saved')
    }}>
      <h2>{kind === 'booking' ? 'Booking hours' : 'Reservation hours'}</h2>
      <div class="p-row" role="group" aria-label="Open days" style={{ flexWrap: 'wrap', gap: '0.35rem' }}>
        {DAYS.map((dname, i) => <label class="p-chip" key={i}><input type="checkbox" name={`day${i}`} defaultChecked={v.days.includes(i)} /> {dname}</label>)}
      </div>
      <div class="p-grid-2">
        <Field label="Opens"><input type="time" name="open" defaultValue={String(v.open_time).slice(0, 5)} required /></Field>
        <Field label="Closes"><input type="time" name="close" defaultValue={String(v.close_time).slice(0, 5)} required /></Field>
        <Field label="Slot every (minutes)"><input type="number" name="slot" min={10} max={240} defaultValue={v.slot_minutes} required /></Field>
        {kind === 'booking'
          ? <Field label="Bookings at the same time" hint="How many customers you can serve at once."><input type="number" name="capacity" min={1} max={200} defaultValue={v.capacity} required /></Field>
          : <Field label="Seats per time slot" hint="Guests arriving within the same 90 minutes."><input type="number" name="capacity" min={1} max={200} defaultValue={v.capacity} required /></Field>}
        {kind === 'reservation' && <Field label="Largest party online"><input type="number" name="max_party" min={1} max={50} defaultValue={v.max_party} /></Field>}
        <Field label="Minimum notice (hours)"><input type="number" name="notice" min={0} max={168} step="0.5" defaultValue={v.min_notice_minutes / 60} /></Field>
        <Field label="Book up to (days ahead)"><input type="number" name="ahead" min={1} max={180} defaultValue={v.max_days_ahead} /></Field>
      </div>
      <Field label="Note shown on the form (optional)"><input name="note" maxLength={500} defaultValue={v.note ?? ''} placeholder="e.g. Free cancellation up to 2 hours before." /></Field>
      <div><button class="btn btn-ink p-btn" disabled={busy}>Save</button></div>
    </form>
  )
}

// ── Analytics ─────────────────────────────────────────────────────────────
export function Analytics() {
  return (
    <Portal title="Analytics" need="business" module="analytics">
      {(app) => (isOwner(app) ? <AnalyticsBody bizId={app.bizId!} /> : <div class="p-notice" data-tone="warn">Analytics are only visible to the business owner.</div>)}
    </Portal>
  )
}

function AnalyticsBody({ bizId }: { bizId: string }) {
  const [days, setDays] = useState(30)
  const a = useLoad(async () => check(await sb().rpc('analytics_summary', { p_business: bizId, p_days: days })) as any, [bizId, days])
  const x = a.data
  const series = (x?.daily ?? []).map((p: any) => ({ label: dayLabel(p.day), value: p.views, value2: p.visitors }))
  const mobilePct = x?.totals.visitors ? Math.round((x.totals.mobile / x.totals.visitors) * 100) : 0
  return (
    <>
      <PageHead title="Analytics" sub="Cookie-free visitor statistics for your website. Only you (the owner) can see this.">
        <div class="p-seg" role="group" aria-label="Period">
          {[7, 30, 90].map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{n} days</button>)}
        </div>
      </PageHead>
      <ErrorNote error={a.error} />
      {x && (
        <>
          <div class="p-grid p-stats">
            <div class="p-card p-stat"><span class="p-stat-n">{x.totals.visitors.toLocaleString('en-IN')} <Delta now={x.totals.visitors} before={x.previous.visitors} /></span><span class="p-stat-l">Visitors</span></div>
            <div class="p-card p-stat"><span class="p-stat-n">{x.totals.views.toLocaleString('en-IN')} <Delta now={x.totals.views} before={x.previous.views} /></span><span class="p-stat-l">Page views</span></div>
            <div class="p-card p-stat"><span class="p-stat-n">{x.totals.visitors ? (x.totals.views / x.totals.visitors).toFixed(1) : '—'}</span><span class="p-stat-l">Pages per visitor</span></div>
            <div class="p-card p-stat"><span class="p-stat-n">{mobilePct}%</span><span class="p-stat-l">On phones</span></div>
          </div>
          <div class="p-card">
            <h2>Daily visits</h2>
            <BarChart data={series} label={`Page views and visitors, last ${days} days`} name="Views" name2="Visitors" />
          </div>
          <div class="p-grid-2">
            <div class="p-card"><h2>Top pages</h2><BarList rows={x.pages.map((p: any) => ({ label: p.path, value: p.views }))} empty="No page views yet." /></div>
            <div class="p-card"><h2>Where visitors came from</h2><BarList rows={x.sources.map((p: any) => ({ label: p.source, value: p.visits }))} empty="No visits yet." /></div>
          </div>
          {!x.totals.views && <div class="p-notice">No visits recorded yet. Add the website kit to the site (Website kit in the menu) and visits will appear here within seconds.</div>}
          <p class="p-small p-muted">Visitors are counted with a daily-changing anonymous code (no cookies, no IP addresses stored), so the same person on two days counts twice — like most privacy-friendly analytics.</p>
        </>
      )}
    </>
  )
}

// ── Online booking ────────────────────────────────────────────────────────
export function Bookings() {
  return (
    <Portal title="Online booking" need="business" module="booking_requests" perm="orders.view">
      {(app) => <BookingsBody app={app} />}
    </Portal>
  )
}

function BookingsBody({ app }: { app: App }) {
  const bizId = app.bizId!
  const { busy, run } = useAction()
  const [tab, setTab] = useState<'requests' | 'upcoming' | 'services' | 'settings'>('requests')
  const list = useLoad(async () => check(await sb().from('appointments').select('*').eq('business_id', bizId).gte('starts_at', new Date(Date.now() - 3600e3).toISOString()).order('starts_at').limit(300)) as any[], [bizId])
  const services = useLoad(async () => (check(await sb().from('products').select('id').eq('business_id', bizId).eq('kind', 'service').eq('active', true)) as any[]).length, [bizId])
  const rows = (list.data ?? []).filter((a) => (tab === 'requests' ? a.status === 'requested' : !['requested', 'cancelled', 'no_show'].includes(a.status)))
  const setStatus = (a: any, status: string, msg: string) => run(async () => { check(await sb().from('appointments').update({ status }).eq('id', a.id).eq('version', a.version)); await list.reload() }, msg)
  const canEdit = app.isAdmin || app.biz!.role === 'owner' || app.biz!.permissions.includes('orders.update')
  return (
    <>
      <PageHead title="Online booking" sub="Customers choose a service and a free slot on your website. Confirm requests here." />
      {services.data === 0 && tab !== 'services' && <div class="p-notice" data-tone="warn">Add at least one service in the <button class="p-link" onClick={() => setTab('services')}>Services</button> tab so customers have something to book.</div>}
      <div class="p-tabs" role="tablist">
        {([['requests', `Requests (${(list.data ?? []).filter((a) => a.status === 'requested').length})`], ['upcoming', 'Upcoming'], ['services', 'Services'], ['settings', 'Hours & website']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'settings' ? (
        <div class="p-stack"><ScheduleSettings bizId={bizId} kind="booking" /><Embed bizId={bizId} tag={'<div data-tw="booking"></div>'} /></div>
      ) : tab === 'services' ? (
        <ServicesManager app={app} onChange={services.reload} />
      ) : rows.length ? (
        <div class="p-list">
          {rows.map((a) => (
            <div class="p-card p-item" key={a.id}>
              <div class="p-item-when"><strong>{time(a.starts_at)}</strong><span>{d(a.starts_at)}</span></div>
              <div class="p-item-main">
                <strong>{a.customer_name}</strong> · {a.service_name} {a.source === 'website' && <Badge>website</Badge>} <Badge tone={a.status === 'confirmed' ? 'ok' : a.status === 'requested' ? 'warn' : undefined}>{a.status.replace('_', ' ')}</Badge>
                <div class="p-small p-muted">{a.customer_phone}{a.notes && ` · “${a.notes}”`}{a.price != null && ` · ${inr(a.price)}`}</div>
              </div>
              <div class="p-row">
                {a.customer_phone && <a class="btn btn-ghost p-btn" href={wa(a.customer_phone, `Hi ${a.customer_name}, your ${a.service_name} on ${d(a.starts_at)} at ${time(a.starts_at)} is confirmed. See you then!`)} target="_blank" rel="noopener">WhatsApp</a>}
                {canEdit && a.status === 'requested' && <button class="btn btn-ink p-btn" disabled={busy} onClick={() => setStatus(a, 'confirmed', 'Booking confirmed')}>Confirm</button>}
                {canEdit && ['requested', 'confirmed', 'booked'].includes(a.status) && <button class="btn btn-ghost p-btn" disabled={busy} onClick={() => confirm('Cancel this booking?') && setStatus(a, 'cancelled', 'Booking cancelled')}>Cancel</button>}
              </div>
            </div>
          ))}
        </div>
      ) : !list.loading && <Empty>{tab === 'requests' ? 'No booking requests waiting.' : 'Nothing booked yet.'}</Empty>}
    </>
  )
}

/** Services customers can book (name, duration, price). Works without the orders module. */
function ServicesManager({ app, onChange }: { app: App; onChange: () => void }) {
  const bizId = app.bizId!
  const { busy, run } = useAction()
  const [edit, setEdit] = useState<any>(null)
  const canEdit = app.isAdmin || app.biz!.role === 'owner' || app.biz!.permissions.includes('products.manage')
  const list = useLoad(async () => check(await sb().from('products').select('id, name, description, duration_min, active, product_variants(id, price)').eq('business_id', bizId).eq('kind', 'service').order('sort').order('name')) as any[], [bizId])
  return (
    <div class="p-stack">
      {canEdit && <div><button class="btn btn-ink p-btn" onClick={() => setEdit({ duration_min: 30, active: true })}>Add service</button></div>}
      {list.data?.length ? (
        <div class="p-table-wrap"><table class="p-table">
          <thead><tr><th>Service</th><th class="num">Minutes</th><th class="num">Price</th><th></th></tr></thead>
          <tbody>{list.data.map((p) => (
            <tr key={p.id}><td><strong>{p.name}</strong> {!p.active && <Badge>hidden</Badge>}<div class="p-small p-muted">{p.description}</div></td><td class="num">{p.duration_min ?? 30}</td>
              <td class="num">{p.product_variants?.[0] ? inr(p.product_variants[0].price) : '—'}</td><td>{canEdit && <button class="btn btn-ghost p-btn" onClick={() => setEdit({ ...p, price: p.product_variants?.[0]?.price, variant_id: p.product_variants?.[0]?.id })}>Edit</button>}</td></tr>
          ))}</tbody>
        </table></div>
      ) : !list.loading && <Empty>No services yet.</Empty>}
      {edit && (
        <Modal title={edit.id ? 'Edit service' : 'Add service'} onClose={() => setEdit(null)}>
          <form class="p-form" onSubmit={(e) => {
            const f = formData(e)
            run(async () => {
              const row = { business_id: bizId, name: f.name.trim(), description: f.description.trim() || null, duration_min: Number(f.minutes), kind: 'service', active: !!f.active }
              let id = edit.id
              if (id) check(await sb().from('products').update(row).eq('id', id))
              else id = (check(await sb().from('products').insert(row).select('id').single()) as any).id
              const price = f.price === '' ? null : Number(f.price)
              if (price != null) {
                if (edit.variant_id) check(await sb().from('product_variants').update({ price }).eq('id', edit.variant_id))
                else check(await sb().from('product_variants').insert({ business_id: bizId, product_id: id, name: 'Standard', price, track_stock: false }))
              }
              setEdit(null); await list.reload(); onChange()
            }, 'Service saved')
          }}>
            <Field label="Name"><input name="name" required maxLength={160} defaultValue={edit.name ?? ''} placeholder="e.g. Haircut & styling" /></Field>
            <div class="p-grid-2">
              <Field label="Duration (minutes)"><input name="minutes" type="number" min={5} max={720} step={5} required defaultValue={edit.duration_min ?? 30} /></Field>
              <Field label="Price (₹)" hint="Shown to customers. Leave empty to hide."><input name="price" type="number" min={0} step="0.01" defaultValue={edit.price ?? ''} /></Field>
            </div>
            <Field label="Short description (optional)"><input name="description" maxLength={300} defaultValue={edit.description ?? ''} /></Field>
            <label class="p-check"><input type="checkbox" name="active" defaultChecked={edit.active} /> Customers can book this</label>
            <div><button class="btn btn-ink p-btn" disabled={busy}>Save</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}

// ── Inbox ─────────────────────────────────────────────────────────────────
export function Inbox() {
  return (
    <Portal title="Inbox" need="business" module="enquiries" perm="customers.view">
      {(app) => <InboxBody bizId={app.bizId!} />}
    </Portal>
  )
}

const INBOX_TABS = [['new', 'New'], ['read', 'Read'], ['replied', 'Replied'], ['archived', 'Archived'], ['spam', 'Spam']] as const
function InboxBody({ bizId }: { bizId: string }) {
  const { busy, run } = useAction()
  const [tab, setTab] = useState<string>('new')
  const [q, setQ] = useState('')
  const all = useLoad(async () => check(await sb().from('form_submissions').select('*').eq('business_id', bizId).order('created_at', { ascending: false }).limit(1000)) as any[], [bizId])
  const rows = (all.data ?? []).filter((s) => s.status === tab && (!q || JSON.stringify(s.data).toLowerCase().includes(q.toLowerCase())))
  const count = (k: string) => (all.data ?? []).filter((s) => s.status === k).length
  const setStatus = (s: any, status: string) => run(async () => { check(await sb().from('form_submissions').update({ status }).eq('id', s.id)); await all.reload() })
  return (
    <>
      <PageHead title="Inbox" sub="Messages from the forms on your website.">
        <button class="btn btn-ghost p-btn" disabled={!rows.length} onClick={() => downloadCsv(`inbox-${tab}.csv`, rows.map((s) => ({ form: s.form_name, received: s.created_at, page: s.page, ...s.data })))}>Export CSV</button>
        <a class="btn btn-ghost p-btn" href="/portal/forms/">Edit forms</a>
      </PageHead>
      <div class="p-tabs" role="tablist">
        {INBOX_TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}{count(k) ? ` (${count(k)})` : ''}</button>)}
      </div>
      <input class="p-input" type="search" placeholder="Search messages" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} style={{ maxWidth: '320px', marginBottom: '1rem' }} />
      {rows.length ? (
        <div class="p-list">
          {rows.map((s) => {
            const phone = Object.entries(s.data).find(([k, v]) => /phone|mobile|whatsapp/i.test(k) && v)?.[1] as string | undefined
            const email = Object.entries(s.data).find(([k, v]) => /mail/i.test(k) && v)?.[1] as string | undefined
            return (
              <article class="p-card p-msg" key={s.id}>
                <header class="p-row"><strong>{(s.data.name as string) || 'Message'}</strong><Badge>{s.form_name}</Badge><span class="p-spacer" /><span class="p-small p-muted" title={dt(s.created_at)}>{dt(s.created_at)}</span></header>
                <dl class="p-dl">{Object.entries(s.data).map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{String(v)}</dd></div>)}</dl>
                <div class="p-row" style={{ flexWrap: 'wrap' }}>
                  {phone && <a class="btn btn-ghost p-btn" href={wa(phone, `Hi${s.data.name ? ' ' + s.data.name : ''}, thanks for your message!`)} target="_blank" rel="noopener" onClick={() => s.status !== 'replied' && setStatus(s, 'replied')}>WhatsApp</a>}
                  {email && <a class="btn btn-ghost p-btn" href={`mailto:${email}?subject=${encodeURIComponent('Re: ' + s.form_name)}`} onClick={() => s.status !== 'replied' && setStatus(s, 'replied')}>Email</a>}
                  <span class="p-spacer" />
                  {INBOX_TABS.filter(([k]) => k !== s.status).map(([k, l]) => <button key={k} class="btn btn-ghost p-btn" disabled={busy} onClick={() => setStatus(s, k)}>{k === 'new' ? 'Mark unread' : l}</button>)}
                </div>
              </article>
            )
          })}
        </div>
      ) : !all.loading && <Empty>{tab === 'new' ? 'You’re all caught up.' : 'Nothing here.'}</Empty>}
    </>
  )
}

// ── Forms builder ─────────────────────────────────────────────────────────
export function Forms() {
  return (
    <Portal title="Forms" need="business" module="enquiries" perm="settings.manage">
      {(app) => <FormsBody bizId={app.bizId!} />}
    </Portal>
  )
}

const FIELD_TYPES = [['text', 'Short text'], ['textarea', 'Long text'], ['email', 'Email'], ['tel', 'Phone'], ['number', 'Number'], ['date', 'Date'], ['select', 'Choice list']] as const
const TEMPLATES: Record<string, { name: string; fields: any[] }> = {
  enquiry: { name: 'Enquiry', fields: [{ key: 'name', label: 'Name', type: 'text', required: true }, { key: 'phone', label: 'Phone', type: 'tel', required: true }, { key: 'email', label: 'Email', type: 'email' }, { key: 'message', label: 'Message', type: 'textarea', required: true }] },
  catering: { name: 'Catering request', fields: [{ key: 'name', label: 'Name', type: 'text', required: true }, { key: 'phone', label: 'Phone', type: 'tel', required: true }, { key: 'date', label: 'Event date', type: 'date', required: true }, { key: 'guests', label: 'Guests', type: 'number', required: true }, { key: 'details', label: 'Menu or details', type: 'textarea' }] },
  admission: { name: 'Admission enquiry', fields: [{ key: 'name', label: 'Student name', type: 'text', required: true }, { key: 'phone', label: 'Parent phone', type: 'tel', required: true }, { key: 'grade', label: 'Class / level', type: 'select', options: ['Beginner', 'Intermediate', 'Advanced'], required: true }, { key: 'message', label: 'Anything else?', type: 'textarea' }] },
}
const keyOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'field'
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'form'

function FormsBody({ bizId }: { bizId: string }) {
  const [edit, setEdit] = useState<any>(null)
  const list = useLoad(async () => check(await sb().from('forms').select('*').eq('business_id', bizId).order('created_at')) as any[], [bizId])
  return (
    <>
      <PageHead title="Forms" sub="Build forms for your website. Messages arrive in the Inbox.">
        <button class="btn btn-ink p-btn" onClick={() => setEdit({ name: '', slug: '', fields: TEMPLATES.enquiry.fields, success_message: 'Thanks — we’ll get back to you soon.', active: true })}>New form</button>
      </PageHead>
      {list.data?.length ? (
        <div class="p-grid">
          {list.data.map((f) => (
            <div class="p-card" key={f.id}>
              <div class="p-row"><h3 style={{ margin: 0 }}>{f.name}</h3>{!f.active && <Badge>off</Badge>}<span class="p-spacer" /><button class="btn btn-ghost p-btn" onClick={() => setEdit(f)}>Edit</button></div>
              <p class="p-small p-muted">{f.fields.length} fields · {f.fields.map((x: any) => x.label).join(', ')}</p>
              <Embed bizId={bizId} tag={`<div data-tw="form" data-form="${f.slug}"></div>`} />
            </div>
          ))}
        </div>
      ) : !list.loading && (
        <div class="p-card"><h2>Start from a template</h2><div class="p-row" style={{ flexWrap: 'wrap' }}>
          {Object.entries(TEMPLATES).map(([k, t]) => <button key={k} class="btn btn-ghost p-btn" onClick={() => setEdit({ name: t.name, slug: slugOf(t.name), fields: t.fields, success_message: 'Thanks — we’ll get back to you soon.', active: true })}>{t.name}</button>)}
        </div></div>
      )}
      {edit && <FormEditor bizId={bizId} form={edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await list.reload() }} />}
    </>
  )
}

function FormEditor({ bizId, form, onClose, onSaved }: { bizId: string; form: any; onClose: () => void; onSaved: () => void }) {
  const { busy, run } = useAction()
  const [fields, setFields] = useState<any[]>(form.fields.map((f: any) => ({ ...f, options: (f.options ?? []).join(', ') })))
  const upd = (i: number, patch: any) => setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const move = (i: number, by: number) => setFields((fs) => { const n = [...fs]; const [x] = n.splice(i, 1); n.splice(Math.max(0, Math.min(n.length, i + by)), 0, x); return n })
  return (
    <Modal title={form.id ? `Edit “${form.name}”` : 'New form'} onClose={onClose}>
      <form class="p-form" onSubmit={(e) => {
        const f = formData(e)
        const clean = fields.filter((x) => x.label.trim()).map((x) => ({ key: x.key || keyOf(x.label), label: x.label.trim(), type: x.type, required: !!x.required, ...(x.type === 'select' ? { options: x.options.split(',').map((o: string) => o.trim()).filter(Boolean) } : {}) }))
        if (new Set(clean.map((x) => x.key)).size !== clean.length) return alert('Two fields have the same name — rename one.')
        run(async () => {
          const row = { business_id: bizId, name: f.name.trim(), slug: slugOf(f.slug || f.name), fields: clean, success_message: f.success.trim() || 'Thanks!', active: !!f.active }
          if (form.id) check(await sb().from('forms').update(row).eq('id', form.id))
          else check(await sb().from('forms').insert(row))
          onSaved()
        }, 'Form saved')
      }}>
        <div class="p-grid-2">
          <Field label="Form name"><input name="name" defaultValue={form.name} required maxLength={80} /></Field>
          <Field label="Short name (used in the embed code)" hint="Letters, numbers and dashes."><input name="slug" defaultValue={form.slug} pattern="[a-z0-9-]*" maxLength={40} /></Field>
        </div>
        <fieldset class="p-fieldset"><legend>Fields</legend>
          {fields.map((x, i) => (
            <div class="p-field-row" key={i}>
              <input aria-label="Label" value={x.label} placeholder="Label" onInput={(e) => upd(i, { label: (e.target as HTMLInputElement).value, key: form.id ? x.key : keyOf((e.target as HTMLInputElement).value) })} />
              <select aria-label="Type" value={x.type} onChange={(e) => upd(i, { type: (e.target as HTMLSelectElement).value })}>{FIELD_TYPES.map(([v, l]) => <option value={v} key={v}>{l}</option>)}</select>
              {x.type === 'select' && <input aria-label="Choices" value={x.options} placeholder="Choices, comma separated" onInput={(e) => upd(i, { options: (e.target as HTMLInputElement).value })} />}
              <label class="p-check"><input type="checkbox" checked={!!x.required} onChange={(e) => upd(i, { required: (e.target as HTMLInputElement).checked })} /> Required</label>
              <div class="p-row">
                <button type="button" class="btn btn-ghost p-btn" aria-label="Move up" disabled={!i} onClick={() => move(i, -1)}>↑</button>
                <button type="button" class="btn btn-ghost p-btn" aria-label="Move down" disabled={i === fields.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button type="button" class="btn btn-ghost p-btn" aria-label="Remove field" onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))}>✕</button>
              </div>
            </div>
          ))}
          <button type="button" class="btn btn-ghost p-btn" disabled={fields.length >= 25} onClick={() => setFields((fs) => [...fs, { key: '', label: '', type: 'text', required: false, options: '' }])}>+ Add field</button>
        </fieldset>
        <Field label="Message after sending"><input name="success" defaultValue={form.success_message} maxLength={300} /></Field>
        <label class="p-check"><input type="checkbox" name="active" defaultChecked={form.active} /> Form is live on the website</label>
        <div class="p-row">
          <button class="btn btn-ink p-btn" disabled={busy}>Save form</button>
          {form.id && <button type="button" class="btn btn-ghost p-btn p-btn-danger" disabled={busy} onClick={() => confirm('Delete this form? Messages already received stay in the inbox.') && run(async () => { check(await sb().from('forms').delete().eq('id', form.id)); onSaved() }, 'Form deleted')}>Delete</button>}
        </div>
      </form>
    </Modal>
  )
}

// ── Reviews ───────────────────────────────────────────────────────────────
export function Reviews() {
  return (
    <Portal title="Reviews" need="business" module="reviews" perm="settings.manage">
      {(app) => <ReviewsBody bizId={app.bizId!} />}
    </Portal>
  )
}

function ReviewsBody({ bizId }: { bizId: string }) {
  const { busy, run } = useAction()
  const [tab, setTab] = useState('pending')
  const [reply, setReply] = useState<any>(null)
  const [adding, setAdding] = useState(false)
  const all = useLoad(async () => check(await sb().from('reviews').select('*').eq('business_id', bizId).order('created_at', { ascending: false }).limit(1000)) as any[], [bizId])
  const approved = (all.data ?? []).filter((r) => r.status === 'approved')
  const avg = approved.length ? approved.reduce((a, r) => a + r.rating, 0) / approved.length : 0
  const rows = (all.data ?? []).filter((r) => r.status === tab)
  const set = (r: any, patch: any, msg: string) => run(async () => { check(await sb().from('reviews').update(patch).eq('id', r.id)); await all.reload() }, msg)
  return (
    <>
      <PageHead title="Reviews" sub="New reviews wait here until you approve them.">
        <button class="btn btn-ghost p-btn" onClick={() => setAdding(true)}>Add a review</button>
      </PageHead>
      <div class="p-grid p-stats">
        <div class="p-card p-stat"><span class="p-stat-n">{avg ? avg.toFixed(1) : '—'} <span class="p-stars" aria-hidden="true">{'★'.repeat(Math.round(avg))}</span></span><span class="p-stat-l">Average rating</span></div>
        <div class="p-card p-stat"><span class="p-stat-n">{approved.length}</span><span class="p-stat-l">Shown on the website</span></div>
        <div class="p-card p-stat"><span class="p-stat-n">{(all.data ?? []).filter((r) => r.status === 'pending').length}</span><span class="p-stat-l">Waiting for approval</span></div>
      </div>
      <div class="p-tabs" role="tablist">
        {[['pending', 'Waiting'], ['approved', 'Shown'], ['hidden', 'Hidden']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {rows.length ? (
        <div class="p-list">
          {rows.map((r) => (
            <article class="p-card p-msg" key={r.id}>
              <header class="p-row"><span class="p-stars" role="img" aria-label={`${r.rating} out of 5`}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span><strong>{r.name}</strong>{r.source === 'manual' && <Badge>added by you</Badge>}<span class="p-spacer" /><span class="p-small p-muted">{d(r.created_at)}</span></header>
              {r.body && <p style={{ margin: '0.5rem 0' }}>{r.body}</p>}
              {r.reply && <p class="p-small p-muted p-reply">Your reply: {r.reply}</p>}
              <div class="p-row" style={{ flexWrap: 'wrap' }}>
                {r.status !== 'approved' && <button class="btn btn-ink p-btn" disabled={busy} onClick={() => set(r, { status: 'approved' }, 'Review approved')}>Show on website</button>}
                {r.status !== 'hidden' && <button class="btn btn-ghost p-btn" disabled={busy} onClick={() => set(r, { status: 'hidden' }, 'Review hidden')}>Hide</button>}
                <button class="btn btn-ghost p-btn" onClick={() => setReply(r)}>{r.reply ? 'Edit reply' : 'Reply'}</button>
                <span class="p-spacer" />
                <button class="btn btn-ghost p-btn p-btn-danger" disabled={busy} onClick={() => confirm('Delete this review permanently?') && run(async () => { check(await sb().from('reviews').delete().eq('id', r.id)); await all.reload() }, 'Deleted')}>Delete</button>
              </div>
            </article>
          ))}
        </div>
      ) : !all.loading && <Empty>{tab === 'pending' ? 'No reviews waiting.' : 'Nothing here.'}</Empty>}
      <Embed bizId={bizId} tag={'<div data-tw="reviews" data-limit="6"></div>'} note='Add data-form="off" to show reviews without the "leave a review" form.' />
      {reply && (
        <Modal title={`Reply to ${reply.name}`} onClose={() => setReply(null)}>
          <form class="p-form" onSubmit={(e) => { const f = formData(e); set(reply, { reply: f.reply.trim() || null }, 'Reply saved').then(() => setReply(null)) }}>
            <Field label="Public reply" hint="Shown under the review on your website."><textarea name="reply" rows={4} maxLength={1000} defaultValue={reply.reply ?? ''} /></Field>
            <div><button class="btn btn-ink p-btn" disabled={busy}>Save reply</button></div>
          </form>
        </Modal>
      )}
      {adding && (
        <Modal title="Add a review you received elsewhere" onClose={() => setAdding(false)}>
          <form class="p-form" onSubmit={(e) => { const f = formData(e); run(async () => { check(await sb().from('reviews').insert({ business_id: bizId, name: f.name.trim(), rating: Number(f.rating), body: f.body.trim() || null, status: 'approved', source: 'manual' })); setAdding(false); await all.reload() }, 'Review added') }}>
            <p class="p-small p-muted">Only add reviews a real customer actually wrote (for example in a WhatsApp message), with their permission.</p>
            <Field label="Customer name"><input name="name" required maxLength={80} /></Field>
            <Field label="Rating"><select name="rating" defaultValue="5">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)} ({n})</option>)}</select></Field>
            <Field label="Review"><textarea name="body" rows={3} maxLength={1000} /></Field>
            <div><button class="btn btn-ink p-btn" disabled={busy}>Add review</button></div>
          </form>
        </Modal>
      )}
    </>
  )
}

// ── Reservations ──────────────────────────────────────────────────────────
export function Reservations() {
  return (
    <Portal title="Reservations" need="business" module="reservations" perm="orders.view">
      {(app) => <ReservationsBody app={app} />}
    </Portal>
  )
}

const RESV_NEXT: Record<string, [string, string][]> = {
  requested: [['confirmed', 'Confirm'], ['cancelled', 'Decline']],
  confirmed: [['seated', 'Seat'], ['no_show', 'No-show'], ['cancelled', 'Cancel']],
  seated: [['completed', 'Done']],
}
function ReservationsBody({ app }: { app: App }) {
  const bizId = app.bizId!
  const { busy, run } = useAction()
  const [day, setDay] = useState(todayIso())
  const [tab, setTab] = useState<'list' | 'settings'>('list')
  const from = new Date(`${day}T00:00:00+05:30`).toISOString()
  const to = new Date(new Date(`${day}T00:00:00+05:30`).getTime() + 864e5).toISOString()
  const list = useLoad(async () => check(await sb().from('reservations').select('*').eq('business_id', bizId).gte('starts_at', from).lt('starts_at', to).order('starts_at')) as any[], [bizId, day])
  const tables = useLoad(async () => check(await sb().from('restaurant_tables').select('id, label, area, seats').eq('business_id', bizId).eq('active', true).order('sort')) as any[], [bizId])
  const pending = useLoad(async () => (check(await sb().from('reservations').select('id').eq('business_id', bizId).eq('status', 'requested').gte('starts_at', new Date().toISOString())) as any[]).length, [bizId])
  const canEdit = app.isAdmin || app.biz!.role === 'owner' || app.biz!.permissions.includes('orders.update')
  const update = (r: any, patch: any, msg?: string) => run(async () => { check(await sb().from('reservations').update(patch).eq('id', r.id).eq('version', r.version)); await list.reload(); await pending.reload() }, msg)
  const guests = (list.data ?? []).filter((r) => ['requested', 'confirmed', 'seated'].includes(r.status)).reduce((a, r) => a + r.party_size, 0)
  return (
    <>
      <PageHead title="Reservations" sub={pending.data ? `${pending.data} request${pending.data > 1 ? 's' : ''} waiting for confirmation.` : 'Table requests from your website.'} />
      <div class="p-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'list'} onClick={() => setTab('list')}>Bookings</button>
        <button role="tab" aria-selected={tab === 'settings'} onClick={() => setTab('settings')}>Hours & website</button>
      </div>
      {tab === 'settings' ? <div class="p-stack"><ScheduleSettings bizId={bizId} kind="reservation" /><Embed bizId={bizId} tag={'<div data-tw="reservation"></div>'} note="Seating areas come from the areas you give your tables." /></div> : (
        <>
          <div class="p-row" style={{ marginBottom: '1rem', flexWrap: 'wrap' }}>
            <button class="btn btn-ghost p-btn" onClick={() => setDay(new Date(new Date(day).getTime() - 864e5).toISOString().slice(0, 10))} aria-label="Previous day">←</button>
            <input class="p-input" type="date" value={day} onChange={(e) => setDay((e.target as HTMLInputElement).value)} aria-label="Day" style={{ width: 'auto' }} />
            <button class="btn btn-ghost p-btn" onClick={() => setDay(new Date(new Date(day).getTime() + 864e5).toISOString().slice(0, 10))} aria-label="Next day">→</button>
            {day !== todayIso() && <button class="btn btn-ghost p-btn" onClick={() => setDay(todayIso())}>Today</button>}
            <span class="p-spacer" /><span class="p-muted">{guests} guests expected</span>
          </div>
          {list.data?.length ? (
            <div class="p-list">
              {list.data.map((r) => (
                <div class="p-card p-item" key={r.id} data-dim={['cancelled', 'no_show', 'completed'].includes(r.status) || undefined}>
                  <div class="p-item-when"><strong>{time(r.starts_at)}</strong><span>{r.party_size} {r.party_size > 1 ? 'guests' : 'guest'}</span></div>
                  <div class="p-item-main">
                    <strong>{r.name}</strong> <Badge tone={r.status === 'requested' ? 'warn' : r.status === 'confirmed' || r.status === 'seated' ? 'ok' : undefined}>{r.status.replace('_', ' ')}</Badge>
                    <div class="p-small p-muted">{r.phone}{r.area && ` · prefers ${r.area}`}{r.notes && ` · “${r.notes}”`}</div>
                  </div>
                  <div class="p-row" style={{ flexWrap: 'wrap' }}>
                    {canEdit && !['cancelled', 'no_show', 'completed'].includes(r.status) && tables.data?.length ? (
                      <select class="p-input" aria-label="Table" value={r.table_id ?? ''} onChange={(e) => update(r, { table_id: (e.target as HTMLSelectElement).value || null }, 'Table set')} style={{ width: 'auto' }}>
                        <option value="">No table</option>
                        {tables.data.map((t) => <option key={t.id} value={t.id}>{t.label}{t.seats ? ` (${t.seats})` : ''}{t.area ? ` · ${t.area}` : ''}</option>)}
                      </select>
                    ) : null}
                    <a class="btn btn-ghost p-btn" href={wa(r.phone, `Hi ${r.name}, your table for ${r.party_size} on ${d(r.starts_at)} at ${time(r.starts_at)} is confirmed.`)} target="_blank" rel="noopener">WhatsApp</a>
                    {canEdit && (RESV_NEXT[r.status] ?? []).map(([s, l]) => <button key={s} class={`btn p-btn ${s === 'confirmed' || s === 'seated' ? 'btn-ink' : 'btn-ghost'}`} disabled={busy} onClick={() => update(r, { status: s }, `Marked ${s.replace('_', ' ')}`)}>{l}</button>)}
                  </div>
                </div>
              ))}
            </div>
          ) : !list.loading && <Empty>No reservations on {d(day)}.</Empty>}
        </>
      )}
    </>
  )
}

// ── Events ────────────────────────────────────────────────────────────────
export function Events() {
  return (
    <Portal title="Events" need="business" module="events" perm="orders.view">
      {(app) => <EventsBody app={app} />}
    </Portal>
  )
}

const local = (s?: string | null) => (s ? new Date(new Date(s).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
function EventsBody({ app }: { app: App }) {
  const bizId = app.bizId!
  const { busy, run } = useAction()
  const [edit, setEdit] = useState<any>(null)
  const [guests, setGuests] = useState<any>(null)
  const canManage = app.isAdmin || app.biz!.role === 'owner' || app.biz!.permissions.includes('settings.manage')
  const list = useLoad(async () => {
    const ev = check(await sb().from('events').select('*').eq('business_id', bizId).order('starts_at', { ascending: false }).limit(200)) as any[]
    const rs = ev.length ? check(await sb().from('event_rsvps').select('event_id, guests, status').in('event_id', ev.map((e) => e.id))) as any[] : []
    return ev.map((e) => ({ ...e, going: rs.filter((r) => r.event_id === e.id && r.status !== 'cancelled').reduce((a, r) => a + r.guests, 0), inside: rs.filter((r) => r.event_id === e.id && r.status === 'checked_in').reduce((a, r) => a + r.guests, 0) }))
  }, [bizId])
  const upcoming = (list.data ?? []).filter((e) => new Date(e.ends_at ?? e.starts_at) >= new Date()).reverse()
  const past = (list.data ?? []).filter((e) => new Date(e.ends_at ?? e.starts_at) < new Date())
  const card = (e: any) => (
    <div class="p-card" key={e.id}>
      <div class="p-row"><h3 style={{ margin: 0 }}>{e.title}</h3>{!e.published && <Badge>draft</Badge>}{!e.rsvp_open && <Badge>RSVP closed</Badge>}</div>
      <p class="p-small p-muted">{dt(e.starts_at)}{e.location && ` · ${e.location}`}</p>
      <p><strong>{e.going}</strong>{e.capacity ? ` / ${e.capacity}` : ''} going · {e.inside} checked in</p>
      {e.capacity && <div class="p-meter" role="meter" aria-valuemin={0} aria-valuemax={e.capacity} aria-valuenow={e.going} aria-label="Spots taken"><span style={{ width: `${Math.min(100, (e.going / e.capacity) * 100)}%` }} /></div>}
      <div class="p-row" style={{ marginTop: '0.75rem' }}>
        <button class="btn btn-ink p-btn" onClick={() => setGuests(e)}>Guests & check-in</button>
        {canManage && <button class="btn btn-ghost p-btn" onClick={() => setEdit(e)}>Edit</button>}
      </div>
    </div>
  )
  return (
    <>
      <PageHead title="Events" sub="Publish events on your website, take RSVPs and check guests in at the door.">
        {canManage && <button class="btn btn-ink p-btn" onClick={() => setEdit({ published: true, rsvp_open: true })}>New event</button>}
      </PageHead>
      {upcoming.length ? <div class="p-grid">{upcoming.map(card)}</div> : !list.loading && <Empty>No upcoming events.</Empty>}
      {past.length > 0 && <details style={{ marginTop: '1.5rem' }}><summary class="p-muted">Past events ({past.length})</summary><div class="p-grid" style={{ marginTop: '1rem' }}>{past.map(card)}</div></details>}
      <Embed bizId={bizId} tag={'<div data-tw="events"></div>'} />
      {edit && (
        <Modal title={edit.id ? 'Edit event' : 'New event'} onClose={() => setEdit(null)}>
          <form class="p-form" onSubmit={(e) => {
            const f = formData(e)
            run(async () => {
              const row = { business_id: bizId, title: f.title.trim(), description: f.description.trim() || null, location: f.location.trim() || null,
                starts_at: new Date(f.starts).toISOString(), ends_at: f.ends ? new Date(f.ends).toISOString() : null, capacity: f.capacity ? Number(f.capacity) : null, published: !!f.published, rsvp_open: !!f.rsvp_open }
              if (edit.id) check(await sb().from('events').update(row).eq('id', edit.id))
              else check(await sb().from('events').insert(row))
              setEdit(null); await list.reload()
            }, 'Event saved')
          }}>
            <Field label="Title"><input name="title" required maxLength={120} defaultValue={edit.title ?? ''} /></Field>
            <div class="p-grid-2">
              <Field label="Starts"><input type="datetime-local" name="starts" required defaultValue={local(edit.starts_at)} /></Field>
              <Field label="Ends (optional)"><input type="datetime-local" name="ends" defaultValue={local(edit.ends_at)} /></Field>
              <Field label="Location (optional)"><input name="location" maxLength={200} defaultValue={edit.location ?? ''} /></Field>
              <Field label="Capacity (optional)" hint="Leave empty for no limit."><input type="number" name="capacity" min={1} defaultValue={edit.capacity ?? ''} /></Field>
            </div>
            <Field label="Description"><textarea name="description" rows={3} maxLength={2000} defaultValue={edit.description ?? ''} /></Field>
            <label class="p-check"><input type="checkbox" name="published" defaultChecked={edit.published} /> Show on the website</label>
            <label class="p-check"><input type="checkbox" name="rsvp_open" defaultChecked={edit.rsvp_open} /> Accept RSVPs</label>
            <div class="p-row">
              <button class="btn btn-ink p-btn" disabled={busy}>Save event</button>
              {edit.id && <button type="button" class="btn btn-ghost p-btn p-btn-danger" disabled={busy} onClick={() => confirm('Delete this event and its RSVPs?') && run(async () => { check(await sb().from('events').delete().eq('id', edit.id)); setEdit(null); await list.reload() }, 'Event deleted')}>Delete</button>}
            </div>
          </form>
        </Modal>
      )}
      {guests && <GuestList bizId={bizId} event={guests} onClose={() => { setGuests(null); list.reload() }} />}
    </>
  )
}

function GuestList({ bizId, event, onClose }: { bizId: string; event: any; onClose: () => void }) {
  const { busy, run } = useAction()
  const [code, setCode] = useState('')
  const [last, setLast] = useState<any>(null)
  const rs = useLoad(async () => check(await sb().from('event_rsvps').select('*').eq('event_id', event.id).order('created_at')) as any[], [event.id])
  return (
    <Modal title={event.title} onClose={onClose}>
      <form class="p-row" style={{ marginBottom: '1rem' }} onSubmit={(e) => {
        e.preventDefault()
        run(async () => { const r = check(await sb().rpc('event_check_in', { p_business: bizId, p_code: code })) as any; setLast(r); setCode(''); await rs.reload() })
      }}>
        <input class="p-input" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} placeholder="Check-in code" aria-label="Check-in code" autoFocus maxLength={8} style={{ fontFamily: 'var(--f-mono)', letterSpacing: '0.12em' }} />
        <button class="btn btn-ink p-btn" disabled={busy || code.length < 4}>Check in</button>
      </form>
      {last && <div class="p-notice" data-tone={last.ok ? 'ok' : 'warn'} role="status">{last.ok ? `✓ ${last.name} — ${last.guests} guest${last.guests > 1 ? 's' : ''} welcome!` : `${last.name} is already ${String(last.status).replace('_', ' ')}.`}</div>}
      <div class="p-row"><strong>{(rs.data ?? []).filter((r) => r.status !== 'cancelled').reduce((a, r) => a + r.guests, 0)} going</strong><span class="p-spacer" />
        <button class="btn btn-ghost p-btn" disabled={!rs.data?.length} onClick={() => downloadCsv(`${event.title}-guests.csv`, (rs.data ?? []).map((r) => ({ name: r.name, phone: r.phone, email: r.email, guests: r.guests, status: r.status, code: r.code })))}>Export</button></div>
      {rs.data?.length ? (
        <div class="p-table-wrap"><table class="p-table">
          <thead><tr><th>Name</th><th>Contact</th><th class="num">Guests</th><th>Code</th><th>Status</th></tr></thead>
          <tbody>{rs.data.map((r) => <tr key={r.id}><td>{r.name}</td><td class="p-small">{r.phone ?? r.email}</td><td class="num">{r.guests}</td><td><code>{r.code}</code></td><td>{r.status === 'checked_in' ? <Badge tone="ok">in</Badge> : r.status}</td></tr>)}</tbody>
        </table></div>
      ) : <Empty>No RSVPs yet.</Empty>}
    </Modal>
  )
}

// ── Loyalty ───────────────────────────────────────────────────────────────
export function Loyalty() {
  return (
    <Portal title="Loyalty" need="business" module="loyalty" perm="settings.manage">
      {(app) => <LoyaltyBody bizId={app.bizId!} />}
    </Portal>
  )
}

function LoyaltyBody({ bizId }: { bizId: string }) {
  const { busy, run } = useAction()
  const s = useLoad(async () => check(await sb().from('loyalty_settings').select('*').eq('business_id', bizId).maybeSingle()) as any, [bizId])
  const top = useLoad(async () => check(await sb().from('customers').select('id, name, phone, points').eq('business_id', bizId).gt('points', 0).order('points', { ascending: false }).limit(20)) as any[], [bizId])
  const ledger = useLoad(async () => check(await sb().from('loyalty_ledger').select('*, customers(name)').eq('business_id', bizId).order('created_at', { ascending: false }).limit(30)) as any[], [bizId])
  const v = s.data ?? { points_per_100: 1, rupees_per_point: 1, min_redeem: 50 }
  return (
    <>
      <PageHead title="Loyalty points" sub="Customers earn points on every completed, paid order with their phone number on it." />
      <div class="p-grid-2">
        <form class="p-card p-form" onSubmit={(e) => {
          const f = formData(e)
          run(async () => { check(await sb().from('loyalty_settings').upsert({ business_id: bizId, points_per_100: Number(f.earn), rupees_per_point: Number(f.value), min_redeem: Number(f.min) })); await s.reload() }, 'Loyalty settings saved')
        }}>
          <h2>Rules</h2>
          <Field label="Points earned per ₹100 spent"><input type="number" name="earn" min={0} max={100} step="0.5" defaultValue={v.points_per_100} required /></Field>
          <Field label="Each point is worth (₹)"><input type="number" name="value" min={0.01} max={100} step="0.01" defaultValue={v.rupees_per_point} required /></Field>
          <Field label="Minimum points to redeem"><input type="number" name="min" min={1} defaultValue={v.min_redeem} required /></Field>
          <p class="p-small p-muted">Example: with these rules a ₹1,000 order earns {Math.floor(10 * Number(v.points_per_100))} points worth {inr(Math.floor(10 * Number(v.points_per_100)) * Number(v.rupees_per_point))}. Redeem points from a customer’s card in <a href="/portal/customers/">Customers</a>; it creates a one-use discount code for the till.</p>
          <div><button class="btn btn-ink p-btn" disabled={busy}>Save</button></div>
        </form>
        <div class="p-card">
          <h2>Top members</h2>
          {top.data?.length ? <ul class="p-plain">{top.data.map((c) => <li key={c.id} class="p-row"><span>{c.name ?? c.phone}</span><span class="p-spacer" /><strong>{c.points}</strong>&nbsp;pts</li>)}</ul> : <p class="p-muted">No points earned yet.</p>}
        </div>
      </div>
      <div class="p-card">
        <h2>Recent activity</h2>
        {ledger.data?.length ? (
          <div class="p-table-wrap"><table class="p-table">
            <thead><tr><th>When</th><th>Customer</th><th>What</th><th class="num">Points</th></tr></thead>
            <tbody>{ledger.data.map((l) => <tr key={l.id}><td class="p-small">{dt(l.created_at)}</td><td>{l.customers?.name ?? '—'}</td><td>{l.reason === 'earn' ? 'Earned on an order' : l.reason === 'redeem' ? <>Redeemed · <code>{l.discount_code}</code></> : l.reason === 'reverse' ? 'Order refunded' : 'Adjusted'}</td><td class="num" style={{ color: l.points > 0 ? 'var(--ok, inherit)' : undefined }}>{l.points > 0 ? `+${l.points}` : l.points}</td></tr>)}</tbody>
          </table></div>
        ) : <p class="p-muted">Nothing yet.</p>}
      </div>
    </>
  )
}

// ── Website kit ───────────────────────────────────────────────────────────
export function WebsiteKit() {
  return (
    <Portal title="Website kit" need="business">
      {(app) => (isOwner(app) ? <KitBody app={app} /> : <div class="p-notice" data-tone="warn">Only the business owner can see the website kit.</div>)}
    </Portal>
  )
}

const WIDGETS: [string, string, string][] = [
  ['booking_requests', 'Online booking', '<div data-tw="booking"></div>'],
  ['enquiries', 'A form (use its short name)', '<div data-tw="form" data-form="enquiry"></div>'],
  ['reviews', 'Reviews', '<div data-tw="reviews" data-limit="6"></div>'],
  ['reservations', 'Table reservations', '<div data-tw="reservation"></div>'],
  ['events', 'Events & RSVP', '<div data-tw="events"></div>'],
]
const SCHEMA_TYPES = ['LocalBusiness', 'Restaurant', 'CafeOrCoffeeShop', 'BeautySalon', 'HairSalon', 'ClothingStore', 'Store', 'SportsActivityLocation', 'EducationalOrganization', 'MedicalClinic', 'Dentist', 'HealthClub']
function KitBody({ app }: { app: App }) {
  const bizId = app.bizId!
  const site = useSite(bizId)
  const [ld, setLd] = useState({ type: 'LocalBusiness', name: app.biz!.business_name, phone: '', street: '', city: 'Pune', pin: '', opens: '10:00', closes: '20:00', days: 'Mo,Tu,We,Th,Fr,Sa', url: '' })
  const json = useMemo(() => JSON.stringify({
    '@context': 'https://schema.org', '@type': ld.type, name: ld.name, ...(ld.url || site.data?.url ? { url: ld.url || site.data?.url } : {}), ...(ld.phone ? { telephone: ld.phone } : {}),
    address: { '@type': 'PostalAddress', ...(ld.street ? { streetAddress: ld.street } : {}), addressLocality: ld.city, ...(ld.pin ? { postalCode: ld.pin } : {}), addressCountry: 'IN' },
    openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ld.days.split(',').map((x) => ({ Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday', Su: 'Sunday' } as any)[x.trim()]).filter(Boolean), opens: ld.opens, closes: ld.closes }],
  }, null, 2), [ld, site.data])
  const set = (k: string) => (e: Event) => setLd((x) => ({ ...x, [k]: (e.target as HTMLInputElement).value }))
  return (
    <>
      <PageHead title="Website kit" sub="Everything your website needs to connect to this dashboard — free, no monthly fees." />
      <ErrorNote error={site.error} />
      {site.data ? (
        <div class="p-stack">
          <div class="p-card">
            <h2>1. Add the kit once</h2>
            <p class="p-muted p-small">Paste before <code>&lt;/body&gt;</code> on every page of <strong>{site.data.url ?? site.data.name}</strong>. It turns on cookie-free analytics straight away.</p>
            <CopyBox value={`<script src="${KIT_SRC()}" data-site="${site.data.public_key}" defer></script>`} />
          </div>
          <div class="p-card">
            <h2>2. Place the features you use</h2>
            <div class="p-table-wrap"><table class="p-table">
              <tbody>{WIDGETS.map(([m, label, tag]) => (
                <tr key={m}><td>{label}{!app.biz!.modules.includes(m) && <> <Badge>not switched on</Badge></>}</td><td style={{ minWidth: '18rem' }}><CopyBox value={tag} /></td></tr>
              ))}</tbody>
            </table></div>
          </div>
          <div class="p-card">
            <h2>3. Show up on Google Maps searches</h2>
            <p class="p-muted p-small">Structured data tells Google your address, phone and opening hours. Fill this in and paste the result into the page’s <code>&lt;head&gt;</code>.</p>
            <div class="p-grid-2">
              <Field label="Type of business"><select value={ld.type} onChange={set('type')}>{SCHEMA_TYPES.map((t) => <option key={t} value={t}>{t.replace(/([a-z])([A-Z])/g, '$1 $2')}</option>)}</select></Field>
              <Field label="Name"><input value={ld.name} onInput={set('name')} /></Field>
              <Field label="Phone (with +91)"><input value={ld.phone} onInput={set('phone')} placeholder="+91 98…" /></Field>
              <Field label="Street address"><input value={ld.street} onInput={set('street')} /></Field>
              <Field label="City"><input value={ld.city} onInput={set('city')} /></Field>
              <Field label="PIN code"><input value={ld.pin} onInput={set('pin')} inputMode="numeric" maxLength={6} /></Field>
              <Field label="Opens"><input type="time" value={ld.opens} onInput={set('opens')} /></Field>
              <Field label="Closes"><input type="time" value={ld.closes} onInput={set('closes')} /></Field>
              <Field label="Open days" hint="Mo,Tu,We,Th,Fr,Sa,Su"><input value={ld.days} onInput={set('days')} /></Field>
            </div>
            <CopyBox value={`<script type="application/ld+json">${json}</script>`} />
          </div>
        </div>
      ) : !site.loading && <div class="p-notice" data-tone="warn">This business doesn’t have a website registered yet. Ask Tomorrow Web to add it.</div>}
    </>
  )
}
