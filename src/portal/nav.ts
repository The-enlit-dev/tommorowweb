// Portal navigation. Business items appear only when the module is switched on for the
// selected business AND the person has the permission. Admin items only for the administrator.
export interface NavItem {
  href: string
  label: string
  module?: string
  perm?: string
  ownerOnly?: boolean
  group?: string
}

export const adminNav: NavItem[] = [
  { href: '/portal/admin/', label: 'Overview' },
  { href: '/portal/admin/clients/', label: 'Clients & businesses' },
  { href: '/portal/admin/requests/', label: 'Change requests' },
  { href: '/portal/admin/leads/', label: 'Lead Finder' },
  { href: '/portal/admin/crm/', label: 'Sales CRM' },
  { href: '/portal/admin/ai/', label: 'AI infrastructure' },
  { href: '/portal/admin/audit/', label: 'Audit log' },
  { href: '/portal/admin/infrastructure/', label: 'Infrastructure & costs' },
]

export const businessNav: NavItem[] = [
  { href: '/portal/analytics/', label: 'Analytics', module: 'analytics', ownerOnly: true, group: 'Overview' },
  { href: '/portal/orders/', label: 'Orders', module: 'orders', perm: 'orders.view', group: 'Sell' },
  { href: '/portal/pos/', label: 'Point of sale', module: 'pos', perm: 'pos.sell', group: 'Sell' },
  { href: '/portal/kitchen/', label: 'Kitchen display', module: 'kitchen_display', perm: 'orders.view', group: 'Sell' },
  { href: '/portal/store/', label: 'Online store', module: 'ecommerce', perm: 'settings.manage', group: 'Sell' },
  { href: '/portal/fulfilment/', label: 'Printify', module: 'printify', perm: 'settings.manage', group: 'Sell' },
  { href: '/portal/bookings/', label: 'Online booking', module: 'booking_requests', perm: 'orders.view', group: 'Customers' },
  { href: '/portal/appointments/', label: 'Appointments', module: 'appointments', perm: 'orders.view', group: 'Customers' },
  { href: '/portal/reservations/', label: 'Reservations', module: 'reservations', perm: 'orders.view', group: 'Customers' },
  { href: '/portal/tables/', label: 'Tables', module: 'restaurant', perm: 'orders.view', group: 'Customers' },
  { href: '/portal/events/', label: 'Events', module: 'events', perm: 'orders.view', group: 'Customers' },
  { href: '/portal/inbox/', label: 'Inbox', module: 'enquiries', perm: 'customers.view', group: 'Customers' },
  { href: '/portal/customers/', label: 'Customers', perm: 'customers.view', group: 'Customers' },
  { href: '/portal/reviews/', label: 'Reviews', module: 'reviews', perm: 'settings.manage', group: 'Customers' },
  { href: '/portal/loyalty/', label: 'Loyalty', module: 'loyalty', perm: 'settings.manage', group: 'Customers' },
  { href: '/portal/products/', label: 'Products & menu', module: 'orders', perm: 'products.manage', group: 'Catalogue' },
  { href: '/portal/inventory/', label: 'Inventory', module: 'inventory', perm: 'inventory.manage', group: 'Catalogue' },
  { href: '/portal/discounts/', label: 'Discounts', module: 'orders', perm: 'discounts.manage', group: 'Catalogue' },
  { href: '/portal/reports/', label: 'Sales reports', module: 'orders', perm: 'reports.view', group: 'Catalogue' },
  { href: '/portal/forms/', label: 'Forms', module: 'enquiries', perm: 'settings.manage', group: 'Website' },
  { href: '/portal/website/', label: 'Website kit', ownerOnly: true, group: 'Website' },
  { href: '/portal/assistant/', label: 'AI assistant', module: 'ai_assistant', perm: 'settings.manage', group: 'Website' },
  { href: '/portal/requests/', label: 'Change requests', module: 'change_requests', group: 'Website' },
  { href: '/portal/team/', label: 'Team', ownerOnly: true, group: 'Business' },
  { href: '/portal/settings/', label: 'Business settings', perm: 'settings.manage', group: 'Business' },
]

/** Modules that create customers (any of them shows the Customers page). */
export const CRM_MODULES = ['orders', 'appointments', 'booking_requests', 'enquiries', 'reservations', 'events', 'loyalty']

/** Whether a business menu item is shown to this member. */
export function navVisible(biz: { role: string; modules: string[]; permissions: string[] } | null, n: NavItem) {
  if (!biz) return false
  if (n.ownerOnly && biz.role !== 'owner') return false
  if (n.module && !biz.modules.includes(n.module)) return false
  if (n.href === '/portal/customers/' && !CRM_MODULES.some((m) => biz.modules.includes(m))) return false
  if (n.perm && !(biz.role === 'owner' || biz.permissions.includes(n.perm))) return false
  return true
}
