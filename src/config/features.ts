// What the Tomorrow Web platform can do for a client business, with honest statuses.
// Shown on /features/. Keep statuses truthful: "available" only when it works end to end.
export type FeatureStatus = 'available' | 'optional' | 'building'

export interface Feature {
  name: string
  description: string
  status: FeatureStatus
  /** Third-party account or cost involved, if any. */
  note?: string
}

export interface FeatureGroup {
  title: string
  intro: string
  items: Feature[]
}

export const featureGroups: FeatureGroup[] = [
  {
    title: 'Your website, after launch',
    intro: 'A private dashboard for the business owner. We handle the website itself; you see how it’s doing.',
    items: [
      { name: 'Owner dashboard', description: 'Today’s sales, open orders, new enquiries, bookings and reviews at a glance.', status: 'available' },
      { name: 'Visitor analytics', description: 'Visits, top pages and where people came from. Cookie-free, so no consent banner, and only the owner sees it.', status: 'available' },
      { name: 'Staff accounts', description: 'Create logins for your team and choose exactly what each person can see and do.', status: 'available' },
      { name: 'Change requests', description: 'Ask us for a change, see the price, approve it and track progress.', status: 'available' },
    ],
  },
  {
    title: 'Bring customers in',
    intro: 'Drop-in widgets for the website, all managed from the same dashboard. No monthly fees.',
    items: [
      { name: 'Online booking', description: 'Customers pick a service and a free time slot; you confirm with one tap.', status: 'available' },
      { name: 'Forms & inbox', description: 'Enquiry, admission or catering forms with spam protection and a shared inbox.', status: 'available' },
      { name: 'Reviews', description: 'Collect reviews on your site, approve the ones to show and reply publicly.', status: 'available' },
      { name: 'Table reservations', description: 'Guests request a table by time and party size; seats are never overbooked.', status: 'available' },
      { name: 'Events & RSVP', description: 'Publish events, take RSVPs with a capacity limit and check guests in by code.', status: 'available' },
      { name: 'Loyalty points', description: 'Customers earn points on every paid order and redeem them as a discount.', status: 'available' },
      { name: 'Customer CRM', description: 'Every order, booking, form and RSVP lands on one customer timeline, with tags and CSV import.', status: 'available' },
    ],
  },
  {
    title: 'AI assistant',
    intro: 'A chat assistant for your visitors that answers from your own information.',
    items: [
      { name: 'FAQ answers', description: 'Answers common questions from your FAQs instantly — works even with AI switched off.', status: 'available' },
      { name: 'AI replies', description: 'Natural answers grounded in your business facts, with a hand-off to WhatsApp or your contact page.', status: 'optional', note: 'Needs an AI server we run, or OpenRouter’s free models (limits can change).' },
    ],
  },
  {
    title: 'Run your business',
    intro: 'Switch on only what you need. Each part works on phones, tablets and computers.',
    items: [
      { name: 'Point of sale', description: 'Fast counter sales with cash and UPI QR, receipts and GST-aware invoices.', status: 'available' },
      { name: 'Orders board', description: 'New orders appear live for your staff, who accept, prepare and complete them.', status: 'available' },
      { name: 'Inventory', description: 'Stock levels that update with every sale, with low-stock alerts.', status: 'available' },
      { name: 'Restaurant tools', description: 'Tables, takeaway, menu management and a live kitchen display.', status: 'available' },
      { name: 'Appointments', description: 'Services, bookings and staff assignments for salons, studios and academies, managed by you and your staff.', status: 'available' },
    ],
  },
  {
    title: 'Sell online',
    intro: 'For clothing brands and shops that want to take orders on their own website.',
    items: [
      { name: 'Online store', description: 'Products with sizes and colours, stock, coupons, checkout and order tracking.', status: 'available' },
      { name: 'Razorpay payments', description: 'Card, UPI and net-banking payments through your own Razorpay account.', status: 'optional', note: 'Razorpay charges a fee per transaction.' },
      { name: 'Printify fulfilment', description: 'Print-on-demand products made and shipped by Printify.', status: 'optional', note: 'Needs your Printify account; Printify charges production and shipping.' },
    ],
  },
]

/** Third-party costs a client may pay directly to another company (never to Tomorrow Web). */
export const thirdPartyCosts = [
  { service: 'Razorpay', when: 'Only if you take online payments', cost: 'A fee on each payment, charged by Razorpay' },
  { service: 'Printify', when: 'Only for print-on-demand products', cost: 'Product, printing and shipping costs; optional Printify plan' },
  { service: 'Domain name', when: 'If you want your own .com / .in address', cost: 'Yearly fee to the domain registrar' },
]
