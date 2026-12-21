/**
 * Free demo website generator: turns a few choices into a complete, self-contained one-page
 * website (HTML + inline CSS, no scripts, no external files). Used for the live preview (in a
 * sandboxed iframe) and for the downloadable file. All content is clearly sample content.
 */
export type DemoKind = 'restaurant' | 'cafe' | 'salon' | 'tutor' | 'clothing' | 'gym' | 'clinic' | 'studio'
export type DemoStyle = 'bold' | 'clean' | 'warm'
export interface DemoOptions {
  kind: DemoKind
  name: string
  tagline: string
  city: string
  phone: string
  accent: string
  style: DemoStyle
  booking: boolean
  whatsapp: boolean
  hours: boolean
}

interface Kind {
  label: string
  hero: (o: DemoOptions) => string
  section: string
  items: { name: string; desc: string; price?: string }[]
  cta: string
  perks: string[]
  emoji: string
}

export const KINDS: Record<DemoKind, Kind> = {
  restaurant: { label: 'Restaurant', emoji: '🍛', hero: (o) => `Food worth the trip${o.city ? ` across ${o.city}` : ''}.`, section: 'On the menu', cta: 'Book a table', perks: ['Fresh every day', 'Family seating', 'Takeaway & delivery'],
    items: [{ name: 'House special thali', desc: 'Seasonal vegetables, dal, rice and breads', price: '₹280' }, { name: 'Paneer tikka', desc: 'Char-grilled with mint chutney', price: '₹240' }, { name: 'Chef’s biryani', desc: 'Slow-cooked, served with raita', price: '₹320' }, { name: 'Gulab jamun', desc: 'Two pieces, warm', price: '₹90' }] },
  cafe: { label: 'Café', emoji: '☕', hero: (o) => `Good coffee, slow mornings${o.city ? ` in ${o.city}` : ''}.`, section: 'Today at the counter', cta: 'Order ahead', perks: ['Single-origin beans', 'Fresh bakes', 'Wi-Fi & long tables'],
    items: [{ name: 'Flat white', desc: 'Double shot, silky milk', price: '₹180' }, { name: 'Cardamom bun', desc: 'Baked this morning', price: '₹120' }, { name: 'Cold brew', desc: 'Steeped for 18 hours', price: '₹200' }, { name: 'Avocado toast', desc: 'Sourdough, chilli flakes', price: '₹260' }] },
  salon: { label: 'Salon', emoji: '✂️', hero: () => 'Look good. Feel better. Book in seconds.', section: 'Services', cta: 'Book an appointment', perks: ['Trained stylists', 'Hygienic tools', 'On-time appointments'],
    items: [{ name: 'Haircut & styling', desc: '45 minutes', price: '₹600' }, { name: 'Hair spa', desc: '60 minutes', price: '₹1,200' }, { name: 'Facial', desc: '50 minutes', price: '₹1,500' }, { name: 'Manicure', desc: '30 minutes', price: '₹500' }] },
  tutor: { label: 'Tutor / coaching', emoji: '📚', hero: () => 'Clear teaching. Real progress. Small batches.', section: 'Courses', cta: 'Book a free trial class', perks: ['Small batches', 'Weekly progress notes', 'Online & offline'],
    items: [{ name: 'Maths — Class 9 & 10', desc: 'Concepts, practice and exam prep' }, { name: 'Science — Class 9 & 10', desc: 'Physics, chemistry and biology' }, { name: 'English speaking', desc: 'Confidence through conversation' }, { name: 'Weekend doubt sessions', desc: 'Bring any question' }] },
  clothing: { label: 'Clothing brand', emoji: '👕', hero: () => 'Made to be worn, again and again.', section: 'New this season', cta: 'Shop the collection', perks: ['Free shipping above ₹1,499', 'Easy 7-day returns', 'Made in India'],
    items: [{ name: 'Everyday cotton tee', desc: 'Five colours · S–XXL', price: '₹799' }, { name: 'Linen shirt', desc: 'Breathable, relaxed fit', price: '₹1,499' }, { name: 'Relaxed chinos', desc: 'Stretch twill', price: '₹1,899' }, { name: 'Canvas tote', desc: 'Heavy cotton', price: '₹499' }] },
  gym: { label: 'Gym / fitness', emoji: '🏋️', hero: () => 'Stronger every week. Start with a free session.', section: 'Memberships', cta: 'Book a free trial', perks: ['Certified trainers', 'Open 6 am – 10 pm', 'Personal plans'],
    items: [{ name: 'Monthly', desc: 'Full gym access', price: '₹1,500' }, { name: 'Quarterly', desc: 'Includes one PT session', price: '₹4,000' }, { name: 'Yoga batch', desc: 'Mornings, 3 days a week', price: '₹1,200' }, { name: 'Personal training', desc: '12 sessions', price: '₹6,000' }] },
  clinic: { label: 'Clinic', emoji: '🩺', hero: () => 'Caring, unhurried consultations close to home.', section: 'Services', cta: 'Book a consultation', perks: ['Experienced doctors', 'Short waiting times', 'Digital prescriptions'],
    items: [{ name: 'General consultation', desc: '20 minutes' }, { name: 'Health check-up', desc: 'Basic blood panel included' }, { name: 'Follow-up visit', desc: 'Within 14 days' }, { name: 'Teleconsultation', desc: 'Video call' }] },
  studio: { label: 'Photography studio', emoji: '📷', hero: () => 'Portraits and events, captured the way they felt.', section: 'Packages', cta: 'Check availability', perks: ['Edited in 7 days', 'Online gallery', 'Studio & on location'],
    items: [{ name: 'Portrait session', desc: '1 hour · 15 edited photos', price: '₹4,000' }, { name: 'Product shoot', desc: 'Up to 20 products', price: '₹6,500' }, { name: 'Event coverage', desc: 'Half day', price: '₹15,000' }, { name: 'Family session', desc: 'Outdoors, 90 minutes', price: '₹5,500' }] },
}

export const ACCENTS = ['#ff5a36', '#f5a623', '#1fb57a', '#2f7cf6', '#8b5cf6', '#e2487f', '#111111']

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Readable text colour on top of the accent. */
function onAccent(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 150 ? '#111' : '#fff'
}

const THEMES: Record<DemoStyle, { bg: string; ink: string; muted: string; card: string; line: string; font: string; head: string }> = {
  bold: { bg: '#0b0b0b', ink: '#f5f5f5', muted: '#a3a3a3', card: '#151515', line: '#262626', font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', head: '800' },
  clean: { bg: '#ffffff', ink: '#111111', muted: '#5f5f5f', card: '#f5f5f4', line: '#e7e5e4', font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', head: '750' },
  warm: { bg: '#f8f3ea', ink: '#2b2118', muted: '#6e5f50', card: '#fffaf2', line: '#e8dccb', font: 'Georgia, "Iowan Old Style", "Times New Roman", serif', head: '700' },
}

export function renderDemo(o: DemoOptions): string {
  const k = KINDS[o.kind]
  const t = THEMES[o.style]
  const name = esc(o.name.trim() || 'Your Business')
  const tagline = esc(o.tagline.trim() || k.hero(o))
  const city = esc(o.city.trim())
  const digits = o.phone.replace(/\D/g, '')
  const wa = digits.length >= 10 ? `https://wa.me/${digits.length === 10 ? '91' + digits : digits}` : '#'
  const accent = /^#[0-9a-f]{6}$/i.test(o.accent) ? o.accent : '#ff5a36'
  const fg = onAccent(accent)
  const items = k.items.map((i) => `<article class="item"><div><h3>${esc(i.name)}</h3><p>${esc(i.desc)}</p></div>${i.price ? `<span class="price">${esc(i.price)}</span>` : ''}</article>`).join('')
  const perks = k.perks.map((p) => `<li>${esc(p)}</li>`).join('')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}${city ? ` — ${city}` : ''}</title>
<meta name="description" content="${tagline}">
<style>
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:${t.bg};color:${t.ink};font:16px/1.6 ${t.font};-webkit-font-smoothing:antialiased}
a{color:inherit}.wrap{width:min(1080px,100% - 40px);margin:0 auto}
.demo-note{background:${accent};color:${fg};text-align:center;font:600 12px/1.4 system-ui,sans-serif;padding:7px 12px;letter-spacing:.02em}
header{position:sticky;top:0;z-index:5;background:${t.bg}e6;backdrop-filter:blur(10px);border-bottom:1px solid ${t.line}}
header .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0}
.logo{font-weight:${t.head};font-size:20px;letter-spacing:-.02em;text-decoration:none}.logo span{color:${accent}}
nav{display:flex;gap:22px;font-size:14px}nav a{text-decoration:none;color:${t.muted}}nav a:hover{color:${t.ink}}
.btn{display:inline-flex;align-items:center;gap:8px;padding:12px 22px;border-radius:999px;background:${accent};color:${fg};font-weight:700;text-decoration:none;border:2px solid ${accent};transition:transform .25s,box-shadow .25s}
.btn:hover{transform:translateY(-2px);box-shadow:0 12px 28px -12px ${accent}}
.btn.ghost{background:transparent;color:${t.ink};border-color:${t.line}}
.hero{padding:clamp(56px,11vw,120px) 0 clamp(48px,8vw,90px);position:relative;overflow:hidden}
.hero:before{content:"";position:absolute;width:520px;height:520px;right:-140px;top:-160px;border-radius:50%;background:radial-gradient(circle,${accent}55,transparent 65%);filter:blur(10px);animation:float 9s ease-in-out infinite}
@keyframes float{50%{transform:translate(-30px,30px) scale(1.05)}}
@keyframes rise{from{opacity:0;transform:translateY(18px)}}
.hero .eyebrow{display:inline-block;font:600 12px/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:${accent};margin-bottom:18px;animation:rise .7s both}
.hero h1{position:relative;margin:0 0 18px;font-size:clamp(38px,7vw,76px);line-height:1.02;font-weight:${t.head};letter-spacing:-.03em;max-width:15ch;animation:rise .8s .08s both}
.hero p{position:relative;max-width:46ch;font-size:clamp(17px,2vw,20px);color:${t.muted};margin:0 0 30px;animation:rise .8s .16s both}
.actions{position:relative;display:flex;flex-wrap:wrap;gap:12px;animation:rise .8s .24s both}
.perks{list-style:none;padding:0;margin:44px 0 0;display:flex;flex-wrap:wrap;gap:10px}
.perks li{padding:8px 14px;border:1px solid ${t.line};border-radius:999px;font-size:14px;background:${t.card}}
section{padding:clamp(48px,8vw,90px) 0}.alt{background:${t.card};border-block:1px solid ${t.line}}
h2{font-size:clamp(28px,4.5vw,44px);line-height:1.1;letter-spacing:-.02em;margin:0 0 28px;font-weight:${t.head}}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:14px}
.item{display:flex;justify-content:space-between;gap:16px;padding:20px;border:1px solid ${t.line};border-radius:18px;background:${t.bg};transition:transform .3s,border-color .3s}
.item:hover{transform:translateY(-3px);border-color:${accent}}
.item h3{margin:0 0 4px;font-size:18px}.item p{margin:0;color:${t.muted};font-size:15px}.price{font-weight:800;color:${accent};white-space:nowrap}
.split{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:28px;align-items:start}
.panel{padding:24px;border:1px solid ${t.line};border-radius:20px;background:${t.bg}}
.hours{width:100%;border-collapse:collapse}.hours td{padding:9px 0;border-bottom:1px solid ${t.line}}.hours td:last-child{text-align:right;color:${t.muted}}
.slots{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 18px}.slots span{padding:8px 12px;border:1px solid ${t.line};border-radius:10px;font-variant-numeric:tabular-nums}.slots .on{background:${accent};color:${fg};border-color:${accent}}
.reviews{display:grid;place-items:center;text-align:center;padding:34px;border:1px dashed ${t.line};border-radius:20px;color:${t.muted}}
.stars{color:#f5a623;font-size:24px;letter-spacing:4px}
footer{padding:40px 0;border-top:1px solid ${t.line};color:${t.muted};font-size:14px}footer .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px}
.wa{position:fixed;right:18px;bottom:18px;width:56px;height:56px;border-radius:50%;background:#25d366;color:#fff;display:grid;place-items:center;font-size:26px;text-decoration:none;box-shadow:0 10px 30px -10px #25d366;animation:rise .6s .6s both}
@media (max-width:640px){nav{display:none}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div class="demo-note">Free demo made with Tomorrow Web · sample content</div>
<header><div class="wrap"><a class="logo" href="#top">${name}<span>.</span></a><nav aria-label="Main"><a href="#offer">${esc(k.section)}</a>${o.hours ? '<a href="#visit">Visit</a>' : ''}<a href="#reviews">Reviews</a></nav><a class="btn" href="#${o.booking ? 'book' : 'visit'}">${esc(k.cta)}</a></div></header>
<main id="top">
<section class="hero"><div class="wrap">
<span class="eyebrow">${esc(k.label)}${city ? ` · ${city}` : ''}</span>
<h1>${tagline}</h1>
<p>Welcome to ${name}. Everything you need — ${esc(k.section.toLowerCase())}, ${o.hours ? 'opening hours, ' : ''}and an easy way to reach us — in one place.</p>
<div class="actions"><a class="btn" href="#${o.booking ? 'book' : 'offer'}">${esc(k.cta)} →</a>${o.phone ? `<a class="btn ghost" href="tel:${esc(o.phone)}">Call ${esc(o.phone)}</a>` : ''}</div>
<ul class="perks">${perks}</ul>
</div></section>
<section class="alt" id="offer"><div class="wrap"><h2>${esc(k.section)}</h2><div class="grid">${items}</div></div></section>
${o.booking || o.hours ? `<section id="${o.booking ? 'book' : 'visit'}"><div class="wrap split">
${o.booking ? `<div class="panel"><h2 style="font-size:28px">${esc(k.cta)}</h2><p style="color:${t.muted};margin:0">Pick a time that suits you — we’ll confirm on WhatsApp.</p><div class="slots"><span>10:00</span><span>11:30</span><span class="on">13:00</span><span>16:30</span><span>18:00</span></div><a class="btn" href="#">Request ${o.kind === 'restaurant' ? 'table' : 'booking'}</a></div>` : ''}
${o.hours ? `<div class="panel" id="visit"><h2 style="font-size:28px">Visit us</h2><table class="hours"><tbody><tr><td>Monday – Friday</td><td>10:00 – 20:00</td></tr><tr><td>Saturday</td><td>10:00 – 21:00</td></tr><tr><td>Sunday</td><td>11:00 – 18:00</td></tr></tbody></table><p style="color:${t.muted}">${city ? `${city} · ` : ''}Address and map go here</p></div>` : ''}
</div></section>` : ''}
<section class="alt" id="reviews"><div class="wrap"><h2>What customers say</h2><div class="reviews"><div class="stars" aria-hidden="true">★★★★★</div><p>Your real Google and website reviews appear here once customers leave them.</p></div></div></section>
</main>
<footer><div class="wrap"><span>© ${new Date().getFullYear()} ${name}</span><span>${o.phone ? esc(o.phone) + ' · ' : ''}${city || 'Your city'}</span><span>Demo by Tomorrow Web</span></div></footer>
${o.whatsapp && digits.length >= 10 ? `<a class="wa" href="${wa}" aria-label="Chat on WhatsApp">✆</a>` : ''}
</body>
</html>`
}
