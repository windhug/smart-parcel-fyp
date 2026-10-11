import { useState } from 'react'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, PieChart, Pie, Cell
} from 'recharts'

// ─── Types ────────────────────────────────────────────────────────────────────
type Page =
  | 'login' | 'dashboard' | 'registration' | 'expected'
  | 'monitoring' | 'verification' | 'notifications' | 'collection'
  | 'history' | 'profile' | 'settings' | 'mobile'
  | 'courier-dashboard' | 'courier-deposit' | 'courier-profile'

type UserRole = 'resident' | 'courier'

type ParcelStatus = 'Pending' | 'Verified' | 'Ready for Collection' | 'Collected'

// ─── Mock Data ─────────────────────────────────────────────────────────────────
const weeklyData = [
  { day: 'Mon', parcels: 4, collected: 3 },
  { day: 'Tue', parcels: 7, collected: 5 },
  { day: 'Wed', parcels: 5, collected: 5 },
  { day: 'Thu', parcels: 9, collected: 7 },
  { day: 'Fri', parcels: 12, collected: 10 },
  { day: 'Sat', parcels: 6, collected: 6 },
  { day: 'Sun', parcels: 3, collected: 2 },
]

const statusData = [
  { name: 'Collected', value: 68, color: '#22c55e' },
  { name: 'Ready for Collection', value: 21, color: '#f59e0b' },
  { name: 'Verified', value: 11, color: '#3b82f6' },
]

const recentParcels: { id: string; sender: string; courier: string; date: string; status: ParcelStatus }[] = [
  { id: 'TRK-2024-0891', sender: 'Shopee Express', courier: 'J&T Express', date: '2 Aug 2026', status: 'Ready for Collection' },
  { id: 'TRK-2024-0890', sender: 'Lazada Logistics', courier: 'Pos Laju', date: '2 Aug 2026', status: 'Collected' },
  { id: 'TRK-2024-0889', sender: 'Amazon MY', courier: 'DHL Express', date: '1 Aug 2026', status: 'Verified' },
  { id: 'TRK-2024-0888', sender: 'Zalora', courier: 'GDex', date: '1 Aug 2026', status: 'Collected' },
  { id: 'TRK-2024-0887', sender: 'Taobao Direct', courier: 'Ninja Van', date: '31 Jul 2026', status: 'Ready for Collection' },
]

const expectedParcels: { id: string; sender: string; courier: string; regDate: string; expected: string; status: ParcelStatus }[] = [
  { id: 'TRK-2024-0895', sender: 'Shopee Express', courier: 'J&T Express', regDate: '1 Aug 2026', expected: '3 Aug 2026', status: 'Pending' },
  { id: 'TRK-2024-0894', sender: 'Amazon MY', courier: 'DHL Express', regDate: '1 Aug 2026', expected: '2 Aug 2026', status: 'Ready for Collection' },
  { id: 'TRK-2024-0893', sender: 'Lazada Logistics', courier: 'Pos Laju', regDate: '31 Jul 2026', expected: '2 Aug 2026', status: 'Collected' },
  { id: 'TRK-2024-0892', sender: 'Zalora', courier: 'GDex', regDate: '30 Jul 2026', expected: '1 Aug 2026', status: 'Collected' },
  { id: 'TRK-2024-0891', sender: 'Ninja Van HQ', courier: 'Ninja Van', regDate: '29 Jul 2026', expected: '31 Jul 2026', status: 'Ready for Collection' },
]

const historyData = [
  { id: 'TRK-2024-0890', sender: 'Lazada Logistics', courier: 'Pos Laju', delivered: '2 Aug 2026', collected: '2 Aug 2026, 2:32 PM', status: 'Collected' as ParcelStatus },
  { id: 'TRK-2024-0886', sender: 'Zalora Fashion', courier: 'GDex', delivered: '30 Jul 2026', collected: '30 Jul 2026, 6:05 PM', status: 'Collected' as ParcelStatus },
  { id: 'TRK-2024-0882', sender: 'Amazon MY', courier: 'DHL Express', delivered: '28 Jul 2026', collected: '29 Jul 2026, 9:11 AM', status: 'Collected' as ParcelStatus },
  { id: 'TRK-2024-0878', sender: 'Shopee Express', courier: 'J&T Express', delivered: '25 Jul 2026', collected: '25 Jul 2026, 9:44 PM', status: 'Collected' as ParcelStatus },
  { id: 'TRK-2024-0874', sender: 'Taobao Direct', courier: 'Ninja Van', delivered: '22 Jul 2026', collected: '23 Jul 2026, 10:30 AM', status: 'Collected' as ParcelStatus },
]

const notifications = [
  { id: 1, type: 'delivery', title: 'Parcel Ready for Collection', msg: 'Parcel TRK-2024-0894 from Amazon MY has been deposited into the Parcel Guardian Box and is ready for collection.', time: '10 min ago', read: false },
  { id: 2, type: 'collection', title: 'Collection Reminder', msg: 'Parcel TRK-2024-0891 has been in the Parcel Guardian Box for 6 hours. Please collect at your earliest convenience.', time: '1 hr ago', read: false },
  { id: 3, type: 'security', title: 'Parcel Verification Failed', msg: 'An invalid QR code was presented at the Parcel Guardian Box at 1:42 PM. No unauthorised access was granted.', time: '2 hr ago', read: false },
  { id: 4, type: 'system', title: 'Parcel Registered', msg: 'Expected parcel TRK-2024-0895 from Shopee Express has been registered successfully. Status: Pending.', time: '3 hr ago', read: true },
  { id: 5, type: 'collection', title: 'Parcel Collection Confirmed', msg: 'Parcel TRK-2024-0890 was successfully collected at 2:32 PM. Status updated to Collected.', time: 'Yesterday', read: true },
  { id: 6, type: 'security', title: 'Unauthorised Unlock Attempt', msg: 'An unauthorised unlock attempt was detected at the Parcel Guardian Box at 11:20 AM.', time: 'Yesterday', read: true },
]

const activityLog = [
  { time: '2 Aug 2026, 2:32 PM', action: 'Parcel Collection Confirmed', user: 'Resident One' },
  { time: '2 Aug 2026, 1:42 PM', action: 'Parcel Verification Failed — Invalid QR', user: 'System' },
  { time: '2 Aug 2026, 11:15 AM', action: 'Parcel Deposited to Parcel Guardian Box', user: 'Courier (J&T Express)' },
  { time: '2 Aug 2026, 9:03 AM', action: 'Parcel Registered — Status: Pending', user: 'Resident One' },
  { time: '1 Aug 2026, 9:44 PM', action: 'Parcel Collection Confirmed', user: 'Resident One' },
  { time: '1 Aug 2026, 6:30 PM', action: 'Parcel Deposited to Parcel Guardian Box', user: 'Courier (Pos Laju)' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────
function statusColor(s: ParcelStatus): 'green' | 'amber' | 'blue' | 'gray' {
  if (s === 'Collected') return 'green'
  if (s === 'Ready for Collection') return 'amber'
  if (s === 'Verified') return 'blue'
  return 'gray'
}

// ─── Shared UI Components ──────────────────────────────────────────────────────
function Badge({ label, color }: { label: string; color: 'green' | 'amber' | 'blue' | 'red' | 'gray' }) {
  const cls = {
    green: 'bg-green-50 text-green-700 ring-green-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200',
    blue: 'bg-blue-50 text-blue-700 ring-blue-200',
    red: 'bg-red-50 text-red-700 ring-red-200',
    gray: 'bg-slate-50 text-slate-600 ring-slate-200',
  }[color]
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ring-1 ring-inset ${cls}`}>
      {label}
    </span>
  )
}

function StatCard({ icon, label, value, sub, color }: { icon: string; label: string; value: string | number; sub?: string; color: string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-start gap-4 shadow-sm hover:shadow-md transition-shadow">
      <div className={`w-11 h-11 rounded-lg flex items-center justify-center text-xl flex-shrink-0 ${color}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-sm text-slate-500 font-medium">{label}</p>
        <p className="text-2xl font-bold text-slate-900 mt-0.5">{value}</p>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}

function SectionHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

function Btn({ children, variant = 'primary', onClick, className = '', small }: {
  children: React.ReactNode; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; onClick?: () => void; className?: string; small?: boolean
}) {
  const base = `inline-flex items-center gap-2 font-semibold rounded-lg transition-all cursor-pointer border ${small ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm'}`
  const variants = {
    primary: 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700 shadow-sm',
    secondary: 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 shadow-sm',
    ghost: 'bg-transparent text-slate-600 border-transparent hover:bg-slate-100',
    danger: 'bg-red-600 text-white border-red-600 hover:bg-red-700 shadow-sm',
  }
  return <button className={`${base} ${variants[variant]} ${className}`} onClick={onClick}>{children}</button>
}

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer flex-shrink-0 ${on ? 'bg-blue-600' : 'bg-slate-200'}`}>
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  )
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────
const residentNav = [
  {
    group: 'Main Menu',
    items: [
      { id: 'dashboard', icon: '⊞', label: 'Dashboard' },
      { id: 'registration', icon: '📦', label: 'Parcel Registration' },
      { id: 'expected', icon: '🕐', label: 'Expected Parcels' },
      { id: 'monitoring', icon: '📡', label: 'Parcel Monitoring' },
      { id: 'history', icon: '📋', label: 'Parcel History' },
      { id: 'notifications', icon: '🔔', label: 'Notifications' },
      { id: 'verification', icon: '🔍', label: 'Verification Records' },
      { id: 'collection', icon: '🗳️', label: 'Parcel Collection' },
    ],
  },
  {
    group: 'Account',
    items: [
      { id: 'profile', icon: '👤', label: 'User Profile' },
      { id: 'settings', icon: '⚙️', label: 'Settings' },
    ],
  },
]

const courierNav = [
  {
    group: 'Courier Tools',
    items: [
      { id: 'courier-dashboard', icon: '⊞', label: 'Dashboard' },
      { id: 'courier-deposit', icon: '📦', label: 'Parcel Deposit' },
    ],
  },
  {
    group: 'Account',
    items: [
      { id: 'courier-profile', icon: '👤', label: 'My Profile' },
    ],
  },
]

function Sidebar({ page, setPage, role, onLogout }: {
  page: Page; setPage: (p: Page) => void; role: UserRole; onLogout: () => void
}) {
  const nav = role === 'courier' ? courierNav : residentNav
  const unreadCount = notifications.filter(n => !n.read).length

  return (
    <aside className="w-60 bg-white border-r border-slate-200 flex flex-col h-screen sticky top-0 flex-shrink-0">
      <div className="px-5 py-5 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-blue-600 rounded-lg flex items-center justify-center">
            <span className="text-white text-lg">📬</span>
          </div>
          <div>
            <p className="text-xs font-bold text-slate-900 leading-tight">SPDGS</p>
            <p className="text-xs text-slate-400 leading-tight">Parcel &amp; Guardian System</p>
          </div>
        </div>
      </div>

      <div className="px-5 py-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${role === 'courier' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}>
            {role === 'courier' ? 'HC' : 'R1'}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-800 truncate">{role === 'courier' ? 'Hafiz Courier' : 'Resident One'}</p>
            <p className="text-xs text-slate-400 truncate">{role === 'courier' ? 'Courier · J&T Express' : 'Resident · Block C'}</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 py-3 overflow-y-auto">
        {nav.map(group => (
          <div key={group.group} className="mb-4">
            <p className="px-5 text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">{group.group}</p>
            {group.items.map(item => (
              <button key={item.id} onClick={() => setPage(item.id as Page)}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${page === item.id ? 'bg-blue-50 text-blue-700 border-r-2 border-blue-600' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}>
                <span className="text-base w-5 text-center">{item.icon}</span>
                <span className="flex-1 text-left">{item.label}</span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="text-xs bg-red-500 text-white rounded-full px-1.5 py-0.5 font-bold leading-none">{unreadCount}</span>
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-100 space-y-1">
        {role === 'resident' && (
          <button onClick={() => setPage('mobile')}
            className={`w-full text-left flex items-center gap-2 px-3 py-2 text-xs rounded-lg cursor-pointer transition-colors ${page === 'mobile' ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}>
            <span>📱</span> Mobile Preview
          </button>
        )}
        <button onClick={onLogout}
          className="w-full text-left flex items-center gap-2 px-3 py-2 text-xs text-red-500 hover:bg-red-50 rounded-lg cursor-pointer transition-colors">
          <span>🚪</span> Logout
        </button>
      </div>
    </aside>
  )
}

// ─── Page: Login ──────────────────────────────────────────────────────────────
function LoginPage({ onLogin }: { onLogin: (role: UserRole) => void }) {
  const [role, setRole] = useState<UserRole>('resident')
  return (
    <div className="min-h-screen bg-slate-50 flex">
      <div className="flex-1 flex items-center justify-center p-8 lg:p-16">
        <div className="w-full max-w-sm">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-11 h-11 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg">
              <span className="text-2xl">📬</span>
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 leading-tight">Smart Parcel Delivery</h1>
              <p className="text-xs text-slate-500">and Guardian System</p>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-slate-900 mb-1">Welcome back</h2>
          <p className="text-sm text-slate-500 mb-6">Sign in to your SPDGS account</p>

          <div className="flex gap-1 bg-slate-100 p-1 rounded-lg mb-6">
            {(['resident', 'courier'] as UserRole[]).map(r => (
              <button key={r} onClick={() => setRole(r)}
                className={`flex-1 py-2 text-xs font-semibold rounded-md transition-all cursor-pointer capitalize ${role === r ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {r === 'resident' ? '🏠 Resident' : '🚚 Courier'}
              </button>
            ))}
          </div>

          <div className={`mb-5 rounded-lg px-4 py-3 text-xs border ${role === 'resident' ? 'bg-blue-50 border-blue-100 text-blue-800' : 'bg-amber-50 border-amber-100 text-amber-800'}`}>
            {role === 'resident'
              ? '🏠 Parcel receivers who register expected parcels, monitor parcel status, and collect parcels from the Parcel Guardian Box.'
              : '🚚 Delivery personnel who scan parcel QR codes and deposit verified parcels into the Parcel Guardian Box.'}
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Email address</label>
              <input type="email" value={role === 'courier' ? 'courier@example.com' : 'resident@example.com'} readOnly
                className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
              <input type="password" defaultValue="••••••••"
                className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white" />
            </div>
          </div>

          <div className="flex items-center justify-between mt-4 mb-6">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" className="rounded text-blue-600" defaultChecked />
              <span className="text-sm text-slate-600">Remember me</span>
            </label>
            <button className="text-sm text-blue-600 hover:text-blue-700 font-medium cursor-pointer">Forgot password?</button>
          </div>

          <button onClick={() => onLogin(role)}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 rounded-lg transition-colors shadow-sm cursor-pointer">
            Sign In as {role === 'resident' ? 'Resident' : 'Courier'}
          </button>

          <p className="text-center text-xs text-slate-400 mt-6">
            Smart Parcel Delivery and Guardian System · FYP 2026<br />
            Faculty of Computing, UTM
          </p>
        </div>
      </div>

      <div className="hidden lg:flex flex-1 bg-gradient-to-br from-blue-600 to-blue-800 items-center justify-center p-12 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-blue-500 rounded-full opacity-30 -translate-y-1/3 translate-x-1/3" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-blue-700 rounded-full opacity-40 translate-y-1/3 -translate-x-1/4" />
        <div className="relative text-center">
          <div className="mx-auto mb-8 relative">
            <svg width="220" height="200" viewBox="0 0 220 200" className="mx-auto drop-shadow-2xl">
              <rect x="30" y="70" width="160" height="120" rx="8" fill="white" fillOpacity="0.95"/>
              <rect x="50" y="90" width="120" height="80" rx="6" fill="#e0f2fe" stroke="#3b82f6" strokeWidth="2"/>
              <rect x="75" y="110" width="40" height="40" rx="4" fill="#1d4ed8" fillOpacity="0.15"/>
              <rect x="80" y="115" width="10" height="10" rx="1" fill="#1d4ed8"/>
              <rect x="95" y="115" width="10" height="10" rx="1" fill="#1d4ed8"/>
              <rect x="80" y="130" width="10" height="10" rx="1" fill="#1d4ed8"/>
              <rect x="95" y="130" width="10" height="10" rx="1" fill="#1d4ed8"/>
              <rect x="130" y="120" width="24" height="20" rx="3" fill="#1d4ed8" fillOpacity="0.8"/>
              <path d="M135 120 v-5 a7 7 0 0 1 14 0 v5" fill="none" stroke="#1d4ed8" strokeWidth="3" strokeLinecap="round"/>
              <circle cx="165" cy="95" r="5" fill="#22c55e"/>
              <rect x="20" y="55" width="180" height="20" rx="6" fill="white" fillOpacity="0.9"/>
              <rect x="95" y="58" width="30" height="6" rx="3" fill="#3b82f6" fillOpacity="0.5"/>
              <rect x="55" y="100" width="12" height="8" rx="2" fill="#f59e0b" fillOpacity="0.7"/>
              <path d="M100 45 q10-10 20 0" stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round"/>
              <path d="M95 38 q15-18 30 0" stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeOpacity="0.6"/>
            </svg>
            <div className="absolute -top-2 -right-4 bg-white rounded-xl px-3 py-2 shadow-lg flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span className="w-2 h-2 bg-green-500 rounded-full" />Guardian Box Online
            </div>
            <div className="absolute -bottom-2 -left-6 bg-white rounded-xl px-3 py-2 shadow-lg flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span>📦</span> 2 Parcels Inside
            </div>
          </div>
          <h2 className="text-white text-xl font-bold mb-3">Smart Parcel Delivery<br />and Guardian System</h2>
          <p className="text-blue-200 text-sm max-w-xs leading-relaxed">
            IoT-integrated secure parcel collection with QR verification, sensor detection, and Telegram notifications.
          </p>
          <div className="flex justify-center gap-6 mt-8">
            {[{ icon: '🔒', label: 'Secure' }, { icon: '📡', label: 'Real-time' }, { icon: '💬', label: 'Telegram' }].map(f => (
              <div key={f.label} className="text-center">
                <div className="w-10 h-10 bg-white bg-opacity-20 rounded-xl flex items-center justify-center mx-auto mb-1"><span>{f.icon}</span></div>
                <p className="text-xs text-blue-200">{f.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Page: Dashboard ──────────────────────────────────────────────────────────
function DashboardPage() {
  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-8">
        <p className="text-sm text-slate-500 mb-1">Sunday, 3 Aug 2026</p>
        <h1 className="text-2xl font-bold text-slate-900">Good morning, Resident One 👋</h1>
        <p className="text-sm text-slate-500 mt-1">Here is your parcel status overview for today.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard icon="📦" label="Pending" value={1} sub="Registered, awaiting delivery" color="bg-slate-100" />
        <StatCard icon="✔️" label="Verified" value={1} sub="Courier verified QR" color="bg-blue-50" />
        <StatCard icon="⏳" label="Ready for Collection" value={2} sub="In Parcel Guardian Box" color="bg-amber-50" />
        <StatCard icon="✅" label="Collected" value={68} sub="All time" color="bg-green-50" />
      </div>

      <div className="grid grid-cols-3 gap-5 mb-5">
        <div className="col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <SectionHeader title="Weekly Parcel Activity" subtitle="Deliveries vs Collections" />
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={weeklyData}>
              <defs>
                <linearGradient id="pGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="cGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#22c55e" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
              <Area type="monotone" dataKey="parcels" stroke="#3b82f6" strokeWidth={2} fill="url(#pGrad)" name="Delivered" />
              <Area type="monotone" dataKey="collected" stroke="#22c55e" strokeWidth={2} fill="url(#cGrad)" name="Collected" />
            </AreaChart>
          </ResponsiveContainer>
          <div className="flex gap-5 mt-3 justify-center">
            <div className="flex items-center gap-1.5 text-xs text-slate-600"><span className="w-3 h-0.5 bg-blue-500 inline-block rounded" />Delivered</div>
            <div className="flex items-center gap-1.5 text-xs text-slate-600"><span className="w-3 h-0.5 bg-green-500 inline-block rounded" />Collected</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <SectionHeader title="Status Overview" />
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie data={statusData} cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3} dataKey="value">
                {statusData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Pie>
              <Tooltip formatter={(v) => [`${v}%`, '']} contentStyle={{ border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
          <div className="space-y-1.5 mt-2">
            {statusData.map(d => (
              <div key={d.name} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: d.color }} />
                  <span className="text-slate-600">{d.name}</span>
                </div>
                <span className="font-semibold text-slate-800">{d.value}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Guardian Box Connection Status */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm mb-5 flex items-center gap-5">
        <div className="w-10 h-10 bg-green-50 rounded-xl flex items-center justify-center text-xl flex-shrink-0">📦</div>
        <div className="flex-1">
          <p className="text-sm font-bold text-slate-900">Parcel Guardian Box</p>
          <p className="text-xs text-slate-400 mt-0.5">Connection and parcel detection status</p>
        </div>
        <div className="flex items-center gap-6 text-xs">
          <div className="flex items-center gap-1.5"><span className="w-2 h-2 bg-green-500 rounded-full" /><span className="text-slate-600 font-medium">Online</span></div>
          <div><span className="text-slate-400">Parcel Detected: </span><span className="font-semibold text-slate-800">Yes — 2 parcels</span></div>
          <div><span className="text-slate-400">Door: </span><span className="font-semibold text-green-700">Locked</span></div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-5">
        <div className="col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Latest Parcel Status</h3>
              <p className="text-xs text-slate-400 mt-0.5">Recent parcel activity</p>
            </div>
            <Btn variant="ghost" small>View all →</Btn>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50">
                {['Tracking ID', 'Sender', 'Date', 'Status'].map(h => (
                  <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentParcels.map(p => (
                <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-5 py-3 font-mono text-xs text-blue-700 font-medium">{p.id}</td>
                  <td className="px-5 py-3 text-slate-700">{p.sender}</td>
                  <td className="px-5 py-3 text-slate-500 text-xs">{p.date}</td>
                  <td className="px-5 py-3"><Badge label={p.status} color={statusColor(p.status)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-sm">Notifications</h3>
            <span className="text-xs bg-red-500 text-white rounded-full px-1.5 py-0.5 font-bold">3</span>
          </div>
          <div className="divide-y divide-slate-100">
            {notifications.slice(0, 4).map(n => (
              <div key={n.id} className={`px-5 py-3.5 ${!n.read ? 'bg-blue-50/40' : ''}`}>
                <div className="flex items-start gap-2.5">
                  <span className="text-base mt-0.5 flex-shrink-0">
                    {n.type === 'delivery' ? '📦' : n.type === 'collection' ? '🔔' : n.type === 'system' ? 'ℹ️' : '⚠️'}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-slate-800">{n.title}</p>
                      {!n.read && <span className="w-1.5 h-1.5 bg-blue-500 rounded-full flex-shrink-0" />}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed line-clamp-2">{n.msg}</p>
                    <p className="text-xs text-slate-400 mt-1">{n.time}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Page: Registration ────────────────────────────────────────────────────────
function RegistrationPage() {
  const [submitted, setSubmitted] = useState(false)
  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Parcel Registration</h1>
        <p className="text-sm text-slate-500 mt-1">Register an expected parcel before its delivery to the Parcel Guardian Box.</p>
      </div>

      <div className="grid grid-cols-3 gap-6">
        <div className="col-span-2 bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <h2 className="font-bold text-slate-900 mb-5 flex items-center gap-2"><span className="text-blue-600">📦</span> New Parcel Registration</h2>
          {submitted && (
            <div className="mb-5 bg-green-50 border border-green-200 rounded-lg p-4 flex items-center gap-3">
              <span className="text-green-500 text-xl">✓</span>
              <div>
                <p className="text-sm font-semibold text-green-800">Parcel registered successfully!</p>
                <p className="text-xs text-green-600 mt-0.5">Tracking ID TRK-2024-0896 has been created. Status: Pending.</p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Tracking Number *</label>
              <input type="text" placeholder="e.g. MY1234567890" defaultValue="MY9988776655"
                className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Sender Name *</label>
              <input type="text" placeholder="Sender or store name" defaultValue="Shopee Express"
                className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Courier Service *</label>
              <select className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white">
                {['J&T Express', 'Pos Laju', 'DHL Express', 'GDex', 'Ninja Van', 'ABX Express', 'Skynet'].map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Parcel Category *</label>
              <select className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white">
                {['Electronics', 'Clothing & Apparel', 'Books & Stationery', 'Food & Groceries', 'Fragile Items', 'Documents', 'Others'].map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Expected Delivery Date *</label>
              <input type="date" defaultValue="2026-08-05"
                className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Estimated Weight</label>
              <input type="text" placeholder="e.g. 1.5 kg" defaultValue="0.8 kg"
                className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div className="col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Additional Notes</label>
              <textarea rows={3} placeholder="Any special handling instructions..."
                defaultValue="Please handle with care — contains fragile electronics."
                className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none" />
            </div>
          </div>
          <div className="flex gap-3 mt-6">
            <Btn variant="primary" onClick={() => setSubmitted(true)}>📦 Register Parcel</Btn>
            <Btn variant="secondary" onClick={() => setSubmitted(false)}>↺ Reset Form</Btn>
          </div>
        </div>

        <div className="space-y-5">
          <div className="bg-blue-50 border border-blue-100 rounded-xl p-5">
            <h3 className="font-semibold text-blue-900 text-sm mb-2">Registration Guidelines</h3>
            <ul className="space-y-2 text-xs text-blue-800">
              {[
                'Register your parcel before the expected delivery date.',
                'Ensure the tracking number matches your order confirmation.',
                'Parcel information will be verified before access to the Parcel Guardian Box is granted.',
                'Collect your parcel promptly after it is ready for collection.',
              ].map((t, i) => (
                <li key={i} className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">→</span>{t}</li>
              ))}
            </ul>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-semibold text-slate-900 text-sm mb-3">Parcel Status Workflow</h3>
            <ol className="space-y-2 text-xs text-slate-600">
              {[
                { label: 'Pending', sub: 'Parcel registered, awaiting courier' },
                { label: 'Verified', sub: 'Courier scans parcel QR code' },
                { label: 'Ready for Collection', sub: 'Parcel deposited and detected' },
                { label: 'Collected', sub: 'Resident confirms collection' },
              ].map((s, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="w-5 h-5 bg-blue-600 text-white rounded-full flex items-center justify-center text-xs flex-shrink-0 mt-0.5">{i + 1}</span>
                  <div><p className="font-semibold text-slate-800">{s.label}</p><p className="text-slate-500">{s.sub}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      <div className="mt-6 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm">Registered Parcels</h3>
          <span className="text-xs text-slate-400">Showing 5 of 12</span>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50">
              {['Tracking Number', 'Sender', 'Courier', 'Category', 'Expected Date', 'Status'].map(h => (
                <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {expectedParcels.map(p => (
              <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-5 py-3 font-mono text-xs text-blue-700 font-medium">{p.id}</td>
                <td className="px-5 py-3 text-slate-700">{p.sender}</td>
                <td className="px-5 py-3 text-slate-600">{p.courier}</td>
                <td className="px-5 py-3 text-slate-500 text-xs">Electronics</td>
                <td className="px-5 py-3 text-slate-500 text-xs">{p.expected}</td>
                <td className="px-5 py-3"><Badge label={p.status} color={statusColor(p.status)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Page: Expected Parcels ────────────────────────────────────────────────────
function ExpectedPage() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')
  const filters: (ParcelStatus | 'All')[] = ['All', 'Pending', 'Verified', 'Ready for Collection', 'Collected']
  const filtered = expectedParcels.filter(p =>
    (filter === 'All' || p.status === filter) &&
    (p.id.toLowerCase().includes(search.toLowerCase()) || p.sender.toLowerCase().includes(search.toLowerCase()))
  )

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Expected Parcels</h1>
          <p className="text-sm text-slate-500 mt-1">All registered incoming parcels and their statuses.</p>
        </div>
        <Btn variant="primary">+ Register New</Btn>
      </div>

      <div className="grid grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Pending', count: 1, color: 'bg-slate-50 border-slate-200 text-slate-700' },
          { label: 'Verified', count: 0, color: 'bg-blue-50 border-blue-200 text-blue-800' },
          { label: 'Ready for Collection', count: 2, color: 'bg-amber-50 border-amber-200 text-amber-800' },
          { label: 'Collected', count: 2, color: 'bg-green-50 border-green-200 text-green-800' },
        ].map(s => (
          <div key={s.label} className={`rounded-xl border p-4 flex items-center gap-3 ${s.color}`}>
            <span className="text-2xl font-bold">{s.count}</span>
            <span className="text-xs font-medium">{s.label}</span>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-4 flex-wrap">
          <input type="text" placeholder="Search tracking number or sender..."
            value={search} onChange={e => setSearch(e.target.value)}
            className="flex-1 min-w-48 px-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <div className="flex gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
            {filters.map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${filter === f ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {f}
              </button>
            ))}
          </div>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50">
              {['Tracking Number', 'Sender', 'Courier', 'Registration Date', 'Expected Arrival', 'Status', 'Actions'].map(h => (
                <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map(p => (
              <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-5 py-3.5 font-mono text-xs text-blue-700 font-medium">{p.id}</td>
                <td className="px-5 py-3.5 text-slate-700 font-medium">{p.sender}</td>
                <td className="px-5 py-3.5 text-slate-600">{p.courier}</td>
                <td className="px-5 py-3.5 text-slate-500 text-xs">{p.regDate}</td>
                <td className="px-5 py-3.5 text-slate-500 text-xs">{p.expected}</td>
                <td className="px-5 py-3.5"><Badge label={p.status} color={statusColor(p.status)} /></td>
                <td className="px-5 py-3.5">
                  <button className="text-xs text-blue-600 hover:text-blue-800 font-medium cursor-pointer">View →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="py-12 text-center text-slate-400">
            <p className="text-3xl mb-2">📭</p>
            <p className="text-sm">No parcels match your search.</p>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Page: Monitoring ──────────────────────────────────────────────────────────
function MonitoringPage() {
  const [door, setDoor] = useState(false)
  const currentStatus: ParcelStatus = 'Ready for Collection'
  const timelineSteps = [
    { label: 'Registered', done: true, time: '2 Aug 2026, 9:03 AM' },
    { label: 'Verified', done: true, time: '2 Aug 2026, 11:10 AM' },
    { label: 'Ready for Collection', done: true, time: '2 Aug 2026, 11:15 AM' },
    { label: 'Collected', done: false, time: 'Pending' },
  ]

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Parcel Monitoring</h1>
        <p className="text-sm text-slate-500 mt-1">Real-time tracking and Parcel Guardian Box status for TRK-2024-0894.</p>
      </div>

      <div className="grid grid-cols-3 gap-5 mb-5">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-slate-900 text-sm mb-4 flex items-center gap-2"><span className="text-blue-600">📦</span> Parcel Information</h3>
          <div className="space-y-3">
            {[
              { label: 'Tracking Number', value: 'TRK-2024-0894', mono: true },
              { label: 'Sender', value: 'Amazon MY' },
              { label: 'Courier Service', value: 'DHL Express' },
              { label: 'Deposit Time', value: '2 Aug 2026, 11:15 AM' },
              { label: 'Destination', value: 'Parcel Guardian Box' },
              { label: 'Category', value: 'Electronics' },
            ].map(f => (
              <div key={f.label}>
                <p className="text-xs text-slate-400 mb-0.5">{f.label}</p>
                <p className={`text-sm font-semibold text-slate-800 ${f.mono ? 'font-mono text-blue-700' : ''}`}>{f.value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-4 border-t border-slate-100">
            <Badge label={currentStatus} color={statusColor(currentStatus)} />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-slate-900 text-sm mb-5 flex items-center gap-2"><span className="text-blue-600">📍</span> Parcel Progress</h3>
          {timelineSteps.map((step, i) => (
            <div key={i} className="flex gap-4">
              <div className="flex flex-col items-center">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${step.done ? 'bg-blue-600' : 'bg-slate-200'}`}>
                  {step.done ? <span className="text-white text-xs">✓</span> : <span className="text-slate-400 text-xs">{i + 1}</span>}
                </div>
                {i < timelineSteps.length - 1 && (
                  <div className={`w-0.5 h-12 mt-1 ${step.done && timelineSteps[i + 1].done ? 'bg-blue-600' : 'bg-slate-200'}`} />
                )}
              </div>
              <div className="pb-2 min-w-0">
                <p className={`text-sm font-semibold ${step.done ? 'text-slate-900' : 'text-slate-400'}`}>{step.label}</p>
                <p className="text-xs text-slate-400 mt-0.5">{step.time}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-slate-900 text-sm mb-4 flex items-center gap-2"><span className="text-blue-600">📡</span> Guardian Box Status</h3>
          <div className="bg-gradient-to-br from-blue-50 to-slate-100 rounded-xl p-4 mb-4 flex items-center justify-center">
            <svg width="100" height="90" viewBox="0 0 100 90">
              <rect x="10" y="25" width="80" height="60" rx="6" fill="white" stroke="#e2e8f0" strokeWidth="1.5"/>
              <rect x="20" y="35" width="60" height="40" rx="4" fill={door ? '#dcfce7' : '#eff6ff'} stroke={door ? '#22c55e' : '#3b82f6'} strokeWidth="1.5"/>
              <circle cx="75" cy="40" r="4" fill={door ? '#22c55e' : '#f59e0b'}/>
              <rect x="10" y="18" width="80" height="12" rx="4" fill="white" stroke="#e2e8f0" strokeWidth="1.5"/>
              <path d="M68 5 q5-5 10 0" stroke="#3b82f6" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeOpacity="0.8"/>
              <rect x="30" y="50" width="20" height="15" rx="2" fill="#f59e0b" fillOpacity="0.7"/>
            </svg>
          </div>
          <div className="space-y-2">
            {[
              { label: 'Door', value: door ? 'Unlocked' : 'Locked', ok: !door, icon: door ? '🔓' : '🔒' },
              { label: 'Parcel Detected', value: 'Yes — 1 item', ok: true, icon: '📦' },
              { label: 'QR Verification', value: 'Verified', ok: true, icon: '✔️' },
              { label: 'Connectivity', value: 'Online (Wi-Fi)', ok: true, icon: '📡' },
            ].map(s => (
              <div key={s.label} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50">
                <div className="flex items-center gap-2 text-xs"><span>{s.icon}</span><span className="text-slate-600">{s.label}</span></div>
                <span className={`text-xs font-semibold ${s.ok ? 'text-green-600' : 'text-amber-600'}`}>{s.value}</span>
              </div>
            ))}
          </div>
          <button onClick={() => setDoor(!door)} disabled={currentStatus !== 'Ready for Collection'}
            className={`mt-4 w-full py-2.5 rounded-lg text-sm font-semibold transition-all ${door ? 'bg-red-100 text-red-700 hover:bg-red-200 cursor-pointer' : currentStatus === 'Ready for Collection' ? 'bg-blue-600 text-white hover:bg-blue-700 cursor-pointer' : 'bg-slate-100 text-slate-400 cursor-not-allowed'}`}>
            {door ? '🔒 Lock Guardian Box' : '🔓 Unlock Guardian Box'}
          </button>
          {currentStatus !== 'Ready for Collection' && !door && (
            <p className="text-xs text-slate-400 text-center mt-2">Available when parcel is Ready for Collection</p>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="font-bold text-slate-900 text-sm">Activity Log</h3>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50">
              {['Timestamp', 'Action', 'Actor'].map(h => (
                <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {activityLog.map((log, i) => (
              <tr key={i} className="hover:bg-slate-50">
                <td className="px-5 py-3 font-mono text-xs text-slate-500">{log.time}</td>
                <td className="px-5 py-3 text-slate-700 text-sm">{log.action}</td>
                <td className="px-5 py-3 text-slate-500 text-sm">{log.user}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Page: Verification Records (read-only) ────────────────────────────────────
function VerificationPage() {
  const records = [
    { id: '1', trackingNo: 'TRK-2024-0894', datetime: '2 Aug 2026, 11:10 AM', result: 'Successful', attempts: 1, sender: 'Amazon MY', courier: 'DHL Express' },
    { id: '2', trackingNo: 'TRK-2024-0890', datetime: '2 Aug 2026, 9:52 AM', result: 'Successful', attempts: 1, sender: 'Lazada Logistics', courier: 'Pos Laju' },
    { id: '3', trackingNo: 'TRK-2024-0891', datetime: '2 Aug 2026, 1:42 PM', result: 'Failed', attempts: 2, sender: 'Shopee Express', courier: 'J&T Express' },
    { id: '4', trackingNo: 'TRK-2024-0888', datetime: '1 Aug 2026, 5:10 PM', result: 'Successful', attempts: 1, sender: 'Zalora', courier: 'GDex' },
    { id: '5', trackingNo: 'TRK-2024-0887', datetime: '31 Jul 2026, 10:30 AM', result: 'Successful', attempts: 1, sender: 'Taobao Direct', courier: 'Ninja Van' },
  ]

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Verification Records</h1>
        <p className="text-sm text-slate-500 mt-1">Read-only log of all parcel QR verification events at the Parcel Guardian Box.</p>
      </div>

      <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 mb-5 flex items-start gap-3">
        <span className="text-lg mt-0.5">ℹ️</span>
        <div>
          <p className="text-sm font-semibold text-blue-900">About Verification Records</p>
          <p className="text-xs text-blue-800 mt-0.5 leading-relaxed">
            This page is a read-only record of parcel QR code verification events performed by the courier at the Parcel Guardian Box.
            You are not required to scan any QR code — the courier handles verification during parcel delivery.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-5">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center gap-3">
          <span className="text-2xl">✔️</span>
          <div><p className="text-xs text-slate-500">Successful Verifications</p><p className="text-xl font-bold text-green-700">4</p></div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center gap-3">
          <span className="text-2xl">❌</span>
          <div><p className="text-xs text-slate-500">Failed Attempts</p><p className="text-xl font-bold text-red-600">2</p></div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center gap-3">
          <span className="text-2xl">📋</span>
          <div><p className="text-xs text-slate-500">Total Events This Month</p><p className="text-xl font-bold text-slate-900">6</p></div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="font-bold text-slate-900 text-sm">All Verification Events</h3>
          <p className="text-xs text-slate-400 mt-0.5">Read-only · Updated automatically when the courier presents a parcel QR code</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50">
              {['Tracking Number', 'Verification Date & Time', 'Sender', 'Courier Service', 'Failed Attempts', 'Result'].map(h => (
                <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {records.map(r => (
              <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-5 py-3.5 font-mono text-xs text-blue-700 font-medium">{r.trackingNo}</td>
                <td className="px-5 py-3.5 text-slate-600 text-xs">{r.datetime}</td>
                <td className="px-5 py-3.5 text-slate-700">{r.sender}</td>
                <td className="px-5 py-3.5 text-slate-600">{r.courier}</td>
                <td className="px-5 py-3.5 text-center">
                  <span className={`text-xs font-semibold ${r.attempts > 1 ? 'text-red-600' : 'text-slate-400'}`}>{r.attempts}</span>
                </td>
                <td className="px-5 py-3.5">
                  <Badge label={r.result} color={r.result === 'Successful' ? 'green' : 'red'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Page: Notifications ────────────────────────────────────────────────────────
function NotificationsPage() {
  const [notifs, setNotifs] = useState(notifications)
  const [filter, setFilter] = useState('All')

  const typeIcon = (t: string) => ({ delivery: '📦', collection: '🔔', security: '⚠️', system: 'ℹ️' }[t] ?? '📌')

  const filtered = notifs.filter(n => {
    if (filter === 'Unread') return !n.read
    if (filter === 'All') return true
    return n.type === filter.toLowerCase()
  })

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-500 mt-1">{notifs.filter(n => !n.read).length} unread · Alerts are also sent via Telegram.</p>
        </div>
        <Btn variant="secondary" onClick={() => setNotifs(n => n.map(x => ({ ...x, read: true })))}>✓ Mark All as Read</Btn>
      </div>

      <div className="flex gap-1 bg-white border border-slate-200 p-1 rounded-xl mb-5 w-fit shadow-sm">
        {['All', 'System', 'Delivery', 'Collection', 'Security', 'Unread'].map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer ${filter === f ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}>
            {f}
            {f === 'Unread' && notifs.filter(n => !n.read).length > 0 && (
              <span className="ml-1.5 bg-red-500 text-white text-xs rounded-full px-1.5 py-0.5">{notifs.filter(n => !n.read).length}</span>
            )}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map(n => (
          <div key={n.id} className={`rounded-xl border border-slate-200 p-4 shadow-sm flex items-start gap-4 ${!n.read ? 'bg-blue-50/50' : 'bg-white'}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0 ${n.type === 'delivery' ? 'bg-blue-100' : n.type === 'collection' ? 'bg-amber-100' : n.type === 'system' ? 'bg-slate-100' : 'bg-red-100'}`}>
              {typeIcon(n.type)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className={`text-sm font-semibold ${n.read ? 'text-slate-700' : 'text-slate-900'}`}>{n.title}</p>
                  <p className="text-sm text-slate-500 mt-0.5 leading-relaxed">{n.msg}</p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {!n.read && <span className="w-2 h-2 bg-blue-500 rounded-full" />}
                  <span className="text-xs text-slate-400 whitespace-nowrap">{n.time}</span>
                </div>
              </div>
              <div className="flex gap-2 mt-3">
                <Badge label={n.type.charAt(0).toUpperCase() + n.type.slice(1)} color={n.type === 'delivery' ? 'blue' : n.type === 'collection' ? 'amber' : n.type === 'security' ? 'red' : 'gray'} />
                {!n.read && (
                  <button onClick={() => setNotifs(ns => ns.map(x => x.id === n.id ? { ...x, read: true } : x))}
                    className="text-xs text-slate-500 hover:text-blue-600 cursor-pointer">Mark as read</button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Page: Collection ──────────────────────────────────────────────────────────
function CollectionPage() {
  const [step, setStep] = useState<'info' | 'unlock' | 'confirm' | 'done'>('info')

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Parcel Collection</h1>
        <p className="text-sm text-slate-500 mt-1">Unlock the Parcel Guardian Box and confirm collection of your parcel.</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm mb-6">
        <div className="flex items-center justify-between">
          {[
            { id: 'info', label: '1. Parcel Info', icon: '📦' },
            { id: 'unlock', label: '2. Unlock Box', icon: '🔓' },
            { id: 'confirm', label: '3. Confirm', icon: '✓' },
            { id: 'done', label: '4. Complete', icon: '🎉' },
          ].map((s, i, arr) => {
            const steps = ['info', 'unlock', 'confirm', 'done']
            const active = steps.indexOf(step) >= i
            return (
              <div key={s.id} className="flex items-center flex-1">
                <div className={`flex items-center gap-2 ${active ? 'text-blue-700' : 'text-slate-400'}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm ${active ? 'bg-blue-600 text-white' : 'bg-slate-100'}`}>{s.icon}</div>
                  <span className="text-xs font-medium hidden sm:block">{s.label}</span>
                </div>
                {i < arr.length - 1 && <div className={`flex-1 h-0.5 mx-3 ${active ? 'bg-blue-300' : 'bg-slate-200'}`} />}
              </div>
            )
          })}
        </div>
      </div>

      {step === 'done' ? (
        <div className="max-w-md mx-auto bg-white rounded-2xl border border-green-200 p-8 shadow-sm text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-5 text-4xl">✅</div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">Parcel Collected!</h2>
          <p className="text-slate-500 text-sm mb-5">Parcel TRK-2024-0894 status has been updated to Collected.</p>
          <div className="bg-green-50 rounded-xl p-4 mb-5 text-left">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><p className="text-slate-400">Collection Time</p><p className="font-semibold text-slate-800">3 Aug 2026, 2:32 PM</p></div>
              <div><p className="text-slate-400">Destination</p><p className="font-semibold text-slate-800">Parcel Guardian Box</p></div>
              <div><p className="text-slate-400">Sender</p><p className="font-semibold text-slate-800">Amazon MY</p></div>
              <div><p className="text-slate-400">Final Status</p><p className="font-semibold text-green-700">Collected</p></div>
            </div>
          </div>
          <button onClick={() => setStep('info')} className="w-full bg-blue-600 text-white py-3 rounded-xl font-semibold text-sm cursor-pointer hover:bg-blue-700 transition-colors">
            Done
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-6 max-w-3xl">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 text-sm mb-4">📦 Parcel Details</h3>
            <div className="space-y-3 mb-5">
              {[
                { label: 'Tracking Number', value: 'TRK-2024-0894', mono: true },
                { label: 'Sender', value: 'Amazon MY' },
                { label: 'Courier Service', value: 'DHL Express' },
                { label: 'Destination', value: 'Parcel Guardian Box' },
                { label: 'Deposited At', value: '2 Aug 2026, 11:15 AM' },
              ].map(f => (
                <div key={f.label}>
                  <p className="text-xs text-slate-400">{f.label}</p>
                  <p className={`text-sm font-semibold text-slate-800 ${f.mono ? 'font-mono text-blue-700' : ''}`}>{f.value}</p>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-100 pt-4 flex items-center gap-2 flex-wrap">
              <Badge label="Ready for Collection" color="amber" />
              <Badge label="QR Verified by Courier ✓" color="green" />
            </div>
            <p className="text-xs text-slate-400 mt-2">The QR Verified badge confirms the courier verified the parcel QR during delivery. You do not need to scan any QR code.</p>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col gap-4">
            <h3 className="font-bold text-slate-900 text-sm">Collection Actions</h3>
            {step === 'info' && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 leading-relaxed">
                Review the parcel details above. Press <strong>Unlock Guardian Box</strong> to remotely unlock the Parcel Guardian Box door and retrieve your parcel.
              </div>
            )}
            {step === 'unlock' && (
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
                <p className="text-sm font-semibold text-blue-900 mb-1">🔓 Parcel Guardian Box is now unlocked</p>
                <p className="text-xs text-blue-700">Open the box, retrieve your parcel, then press <strong>Confirm Collection</strong> to complete.</p>
              </div>
            )}
            {step === 'confirm' && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                <p className="text-sm font-semibold text-amber-900 mb-1">Confirm you have retrieved your parcel</p>
                <p className="text-xs text-amber-700">The parcel status will only update to <strong>Collected</strong> after you confirm. The Guardian Box door will then relock automatically.</p>
              </div>
            )}
            <button
              onClick={() => setStep(step === 'info' ? 'unlock' : step === 'unlock' ? 'confirm' : 'done')}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 rounded-xl text-sm cursor-pointer transition-colors">
              {step === 'info' ? '🔓 Unlock Guardian Box' : step === 'unlock' ? '📦 Confirm Parcel Retrieved' : '✅ Confirm Collection'}
            </button>
            {step !== 'info' && (
              <p className="text-xs text-slate-400 text-center">
                The parcel status changes to <strong>Collected</strong> only after you confirm.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Page: History ─────────────────────────────────────────────────────────────
function HistoryPage() {
  const [search, setSearch] = useState('')
  const filtered = historyData.filter(p =>
    p.id.toLowerCase().includes(search.toLowerCase()) || p.sender.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Parcel History</h1>
        <p className="text-sm text-slate-500 mt-1">Complete record of all collected parcels.</p>
      </div>

      <div className="grid grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Total Collected', value: '74', icon: '📦' },
          { label: 'This Month', value: '12', icon: '📅' },
          { label: 'Avg. Collection Time', value: '4.2 hrs', icon: '⏱' },
          { label: 'On-Time Collection', value: '94%', icon: '✅' },
        ].map(s => (
          <div key={s.label} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center gap-3">
            <span className="text-2xl">{s.icon}</span>
            <div>
              <p className="text-xs text-slate-500">{s.label}</p>
              <p className="text-xl font-bold text-slate-900">{s.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-4">
          <input type="text" placeholder="Search by tracking number or sender..."
            value={search} onChange={e => setSearch(e.target.value)}
            className="flex-1 px-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <input type="date" defaultValue="2026-08-01" className="px-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <input type="date" defaultValue="2026-08-03" className="px-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50">
              {['Tracking Number', 'Sender', 'Courier', 'Delivery Date', 'Collection Date & Time', 'Final Status'].map(h => (
                <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map(p => (
              <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-5 py-3.5 font-mono text-xs text-blue-700 font-medium">{p.id}</td>
                <td className="px-5 py-3.5 text-slate-700">{p.sender}</td>
                <td className="px-5 py-3.5 text-slate-600">{p.courier}</td>
                <td className="px-5 py-3.5 text-slate-500 text-xs">{p.delivered}</td>
                <td className="px-5 py-3.5 text-slate-700 text-xs">{p.collected}</td>
                <td className="px-5 py-3.5"><Badge label={p.status} color="green" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Page: Profile ─────────────────────────────────────────────────────────────
function ProfilePage({ role }: { role: UserRole }) {
  const [editing, setEditing] = useState(false)
  const [notifPrefs, setNotifPrefs] = useState({ delivery: true, collection: true, security: true, telegram: false })
  const isCourier = role === 'courier'

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">User Profile</h1>
        <p className="text-sm text-slate-500 mt-1">Manage your account information and preferences.</p>
      </div>

      <div className="grid grid-cols-3 gap-6">
        <div className="col-span-2 space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <div className="flex items-start justify-between mb-5">
              <div className="flex items-center gap-4">
                <div className={`w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-bold text-white ${isCourier ? 'bg-amber-500' : 'bg-blue-600'}`}>
                  {isCourier ? 'HC' : 'R1'}
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-lg">{isCourier ? 'Hafiz Courier' : 'Resident One'}</h3>
                  <p className="text-sm text-slate-500">{isCourier ? 'Courier · J&T Express' : 'Resident · Block C'}</p>
                  <div className="mt-1 flex gap-2">
                    <Badge label="Active" color="green" />
                    <Badge label={isCourier ? 'Courier' : 'Resident'} color={isCourier ? 'amber' : 'blue'} />
                  </div>
                </div>
              </div>
              <Btn variant={editing ? 'primary' : 'secondary'} onClick={() => setEditing(!editing)}>
                {editing ? '💾 Save Changes' : '✏️ Edit Profile'}
              </Btn>
            </div>

            <div className="grid grid-cols-2 gap-5">
              {[
                { label: 'Full Name', value: isCourier ? 'Hafiz Courier' : 'Resident One', field: 'text', editable: true },
                { label: 'Email Address', value: isCourier ? 'courier@example.com' : 'resident@example.com', field: 'email', editable: true },
                { label: 'Phone Number', value: isCourier ? '+60 11-000 0001' : '+60 12-000 0000', field: 'tel', editable: true },
                { label: isCourier ? 'Employee ID' : 'Resident ID', value: isCourier ? 'EMP-JT-0042' : 'RES-C-001', field: 'text', editable: false },
                { label: isCourier ? 'Company' : 'Unit Address', value: isCourier ? 'J&T Express Sdn Bhd' : 'Block C, Unit 12-04', field: 'text', editable: true },
                { label: 'Member Since', value: 'January 2026', field: 'text', editable: false },
              ].map(f => (
                <div key={f.label}>
                  <label className="block text-xs font-medium text-slate-500 mb-1">{f.label}</label>
                  {editing && f.editable ? (
                    <input type={f.field} defaultValue={f.value} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  ) : (
                    <p className="text-sm font-semibold text-slate-800">{f.value}</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <h3 className="font-bold text-slate-900 text-sm mb-4">🔒 Security Settings</h3>
            <div className="space-y-4">
              {[
                { label: 'Change Password', desc: 'Last changed 30 days ago', action: 'Change', disabled: false },
                { label: 'Two-Factor Authentication', desc: 'Future Enhancement — not available in this prototype', action: 'Unavailable', disabled: true },
                { label: 'Login Activity', desc: 'View recent login sessions', action: 'View', disabled: false },
              ].map(s => (
                <div key={s.label} className="flex items-center justify-between py-3 border-b border-slate-100 last:border-0">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{s.label}</p>
                    <p className={`text-xs mt-0.5 ${s.disabled ? 'text-amber-600' : 'text-slate-400'}`}>{s.desc}</p>
                  </div>
                  <Btn variant={s.disabled ? 'ghost' : 'secondary'} small className={s.disabled ? 'opacity-50 cursor-not-allowed' : ''}>{s.action}</Btn>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 text-sm mb-4">🔔 Notification Preferences</h3>
            <div className="space-y-4">
              {[
                { key: 'delivery', label: 'Delivery Alerts', desc: 'When parcel is ready for collection' },
                { key: 'collection', label: 'Collection Reminders', desc: 'Remind to collect waiting parcels' },
                { key: 'security', label: 'Security Alerts', desc: 'Failed verifications and access attempts' },
                { key: 'telegram', label: 'Telegram Notifications', desc: 'Receive alerts via Telegram bot' },
              ].map(pref => (
                <div key={pref.key} className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{pref.label}</p>
                    <p className="text-xs text-slate-400">{pref.desc}</p>
                  </div>
                  <Toggle on={notifPrefs[pref.key as keyof typeof notifPrefs]} onToggle={() => setNotifPrefs(p => ({ ...p, [pref.key]: !p[pref.key as keyof typeof p] }))} />
                </div>
              ))}
            </div>
          </div>

          {!isCourier && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <h3 className="font-bold text-slate-900 text-sm mb-4">📊 Parcel Activity Summary</h3>
              <div className="space-y-3">
                {[
                  { label: 'Total Parcels', value: '74' },
                  { label: 'This Month', value: '12' },
                  { label: 'Avg Collection Time', value: '4.2 hrs' },
                  { label: 'On-time Rate', value: '94%' },
                ].map(s => (
                  <div key={s.label} className="flex justify-between items-center py-2 border-b border-slate-50 last:border-0">
                    <span className="text-xs text-slate-500">{s.label}</span>
                    <span className="text-sm font-bold text-slate-900">{s.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isCourier && (
            <div className="bg-amber-50 border border-amber-100 rounded-xl p-5">
              <h3 className="font-bold text-amber-900 text-sm mb-3">🚚 Deposit Activity</h3>
              <div className="space-y-3">
                {[
                  { label: 'Total Deposits', value: '312' },
                  { label: 'This Month', value: '47' },
                  { label: 'Verification Success Rate', value: '99.1%' },
                ].map(s => (
                  <div key={s.label} className="flex justify-between items-center py-2 border-b border-amber-100 last:border-0">
                    <span className="text-xs text-amber-700">{s.label}</span>
                    <span className="text-sm font-bold text-amber-900">{s.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Page: Settings ────────────────────────────────────────────────────────────
function SettingsPage() {
  const [notif, setNotif] = useState({ email: true, telegram: false, push: true })
  const [twofa, setTwofa] = useState(false)

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-500 mt-1">Manage Parcel Guardian Box configuration, notifications, and security.</p>
      </div>

      <div className="max-w-3xl space-y-6">
        {/* Notification Settings */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center text-lg">🔔</div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Notification Settings</h3>
              <p className="text-xs text-slate-400">Control how and when you receive alerts.</p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {[
              { key: 'email', icon: '✉️', label: 'Email Notifications', desc: 'Receive parcel alerts via email at resident@example.com' },
              { key: 'telegram', icon: '💬', label: 'Telegram Notifications', desc: 'Receive real-time alerts via Telegram bot. Connect your Telegram account to activate.' },
              { key: 'push', icon: '📱', label: 'Push Notifications', desc: 'Receive real-time push notifications on your mobile device' },
            ].map(n => (
              <div key={n.key} className="px-6 py-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-lg">{n.icon}</span>
                  <div>
                    <p className="text-sm font-medium text-slate-800">{n.label}</p>
                    <p className="text-xs text-slate-400 mt-0.5">{n.desc}</p>
                  </div>
                </div>
                <Toggle on={notif[n.key as keyof typeof notif]} onToggle={() => setNotif(p => ({ ...p, [n.key]: !p[n.key as keyof typeof p] }))} />
              </div>
            ))}
          </div>
        </div>

        {/* Parcel Guardian Box Settings */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-3">
            <div className="w-8 h-8 bg-green-50 rounded-lg flex items-center justify-center text-lg">📦</div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Parcel Guardian Box Settings</h3>
              <p className="text-xs text-slate-400">Live status and configuration of the Parcel Guardian Box.</p>
            </div>
          </div>
          <div className="px-6 py-5">
            <div className="grid grid-cols-2 gap-4 mb-5">
              {[
                { icon: '🟢', label: 'Box Status', value: 'Online', sub: 'Parcel Guardian Box', ok: true },
                { icon: '🔒', label: 'Door Lock Status', value: 'Locked', sub: 'Secure', ok: true },
                { icon: '📶', label: 'Wi-Fi Connectivity', value: 'Connected', sub: 'SSID: UTM-ResNet · -42 dBm', ok: true },
                { icon: '📦', label: 'Parcel Detection', value: 'Parcel Present', sub: 'Detected by ultrasonic sensor', ok: true },
              ].map(s => (
                <div key={s.label} className="rounded-xl p-4 border bg-green-50 border-green-100">
                  <div className="flex items-center gap-2 mb-1">
                    <span>{s.icon}</span>
                    <span className="text-xs font-semibold text-slate-700">{s.label}</span>
                  </div>
                  <p className="text-sm font-bold text-green-800">{s.value}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{s.sub}</p>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold text-slate-700 mb-3 uppercase tracking-wider">Device Information</p>
              <div className="grid grid-cols-2 gap-x-8 gap-y-2">
                {[
                  { label: 'Device ID', value: 'SPDGS-BOX-001' },
                  { label: 'Firmware Version', value: 'v2.4.1' },
                  { label: 'Control Unit', value: 'ESP32' },
                  { label: 'MAC Address', value: 'A4:C3:F0:85:1D:2E' },
                  { label: 'Proposed Dimensions', value: '25 cm × 20 cm × 15 cm' },
                  { label: 'Location', value: 'Block C, UTM Residence' },
                ].map(d => (
                  <div key={d.label} className="flex justify-between py-1.5 border-b border-slate-50">
                    <span className="text-xs text-slate-400">{d.label}</span>
                    <span className="text-xs font-mono font-medium text-slate-700">{d.value}</span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-400 mt-2">Proposed prototype dimensions — not final manufactured measurements.</p>
            </div>
          </div>
        </div>

        {/* Security Settings */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-3">
            <div className="w-8 h-8 bg-red-50 rounded-lg flex items-center justify-center text-lg">🔒</div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Security Settings</h3>
              <p className="text-xs text-slate-400">Manage your account password and authentication methods.</p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            <div className="px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-800">Change Password</p>
                <p className="text-xs text-slate-400 mt-0.5">Last changed 30 days ago.</p>
              </div>
              <Btn variant="secondary" small>Change Password</Btn>
            </div>
            <div className="px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-800">Two-Factor Authentication (2FA)</p>
                <p className="text-xs text-amber-600 mt-0.5">Future Enhancement — not available in this prototype version.</p>
              </div>
              <div className="flex items-center gap-3">
                <Toggle on={twofa} onToggle={() => setTwofa(!twofa)} />
                <span className={`text-xs font-semibold ${twofa ? 'text-green-600' : 'text-slate-400'}`}>{twofa ? 'Enabled' : 'Disabled'}</span>
              </div>
            </div>
            <div className="px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-800">Active Sessions</p>
                <p className="text-xs text-slate-400 mt-0.5">Currently logged in on 1 device.</p>
              </div>
              <Btn variant="secondary" small>View Sessions</Btn>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 pb-4">
          <Btn variant="secondary">Discard Changes</Btn>
          <Btn variant="primary">💾 Save All Settings</Btn>
        </div>
      </div>
    </div>
  )
}

// ─── Page: Courier Dashboard ───────────────────────────────────────────────────
const courierActivities = [
  { id: 'TRK-2024-0901', recipient: 'Resident One', address: 'Block C, Unit 12-04', status: 'Deposit Complete', color: 'green' as const },
  { id: 'TRK-2024-0900', recipient: 'Resident Two', address: 'Block B, Unit 05-12', status: 'Deposit Complete', color: 'green' as const },
  { id: 'TRK-2024-0899', recipient: 'Resident Three', address: 'Block A, Unit 08-03', status: 'Verification Failed', color: 'red' as const },
  { id: 'TRK-2024-0898', recipient: 'Resident Four', address: 'Block D, Unit 14-07', status: 'Pending Deposit', color: 'amber' as const },
]

function CourierDashboardPage({ setPage }: { setPage: (p: Page) => void }) {
  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-8">
        <p className="text-sm text-slate-500 mb-1">Sunday, 3 Aug 2026</p>
        <h1 className="text-2xl font-bold text-slate-900">Good morning, Hafiz Courier 🚚</h1>
        <p className="text-sm text-slate-500 mt-1">Recent parcel verification and deposit activities.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard icon="📦" label="Successful Deposits" value={2} sub="Parcel deposited today" color="bg-green-50" />
        <StatCard icon="✔️" label="Successful Verifications" value={3} sub="QR verified today" color="bg-blue-50" />
        <StatCard icon="❌" label="Failed Verifications" value={1} sub="Invalid QR presented" color="bg-red-50" />
        <StatCard icon="📊" label="This Month" value={47} sub="Total deposits" color="bg-indigo-50" />
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <button onClick={() => setPage('courier-deposit')}
          className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl p-5 flex items-center gap-4 shadow-sm transition-colors cursor-pointer text-left">
          <div className="w-12 h-12 bg-white bg-opacity-20 rounded-xl flex items-center justify-center text-2xl flex-shrink-0">📦</div>
          <div>
            <p className="font-bold text-base">New Parcel Deposit</p>
            <p className="text-blue-200 text-sm mt-0.5">Scan parcel QR and deposit into Guardian Box</p>
          </div>
        </button>
        <button onClick={() => setPage('courier-profile')}
          className="bg-white hover:bg-slate-50 border border-slate-200 rounded-xl p-5 flex items-center gap-4 shadow-sm transition-colors cursor-pointer text-left">
          <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center text-2xl flex-shrink-0">👤</div>
          <div>
            <p className="font-bold text-base text-slate-900">My Profile</p>
            <p className="text-slate-500 text-sm mt-0.5">View account and deposit activity</p>
          </div>
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="font-bold text-slate-900 text-sm">Recent Delivery Activities</h3>
          <p className="text-xs text-slate-400 mt-0.5">Parcel QR verification and deposit events — 3 Aug 2026</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50">
              {['Tracking ID', 'Recipient', 'Address', 'Status', 'Action'].map(h => (
                <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {courierActivities.map(d => (
              <tr key={d.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-5 py-3.5 font-mono text-xs text-blue-700 font-medium">{d.id}</td>
                <td className="px-5 py-3.5 text-slate-800 font-medium">{d.recipient}</td>
                <td className="px-5 py-3.5 text-slate-500 text-xs">{d.address}</td>
                <td className="px-5 py-3.5"><Badge label={d.status} color={d.color} /></td>
                <td className="px-5 py-3.5">
                  {d.color === 'amber' ? (
                    <button onClick={() => setPage('courier-deposit')} className="text-xs text-blue-600 hover:text-blue-800 font-semibold cursor-pointer">Deposit →</button>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Page: Courier Parcel Deposit ──────────────────────────────────────────────
function CourierDepositPage() {
  const [step, setStep] = useState<'scan' | 'verify' | 'deposit' | 'done'>('scan')
  const [qrState, setQrState] = useState<'idle' | 'verified' | 'invalid' | 'unreadable'>('idle')

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Parcel Deposit</h1>
        <p className="text-sm text-slate-500 mt-1">Verify and deposit a parcel into the Parcel Guardian Box.</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm mb-6">
        <div className="flex items-center justify-between">
          {[
            { id: 'scan', label: '1. Scan Parcel QR', icon: '📲' },
            { id: 'verify', label: '2. Verify Parcel', icon: '✔️' },
            { id: 'deposit', label: '3. Deposit Parcel', icon: '📦' },
            { id: 'done', label: '4. Complete', icon: '✅' },
          ].map((s, i, arr) => {
            const steps = ['scan', 'verify', 'deposit', 'done']
            const active = steps.indexOf(step) >= i
            return (
              <div key={s.id} className="flex items-center flex-1">
                <div className={`flex items-center gap-2 ${active ? 'text-blue-700' : 'text-slate-400'}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm ${active ? 'bg-blue-600 text-white' : 'bg-slate-100'}`}>{s.icon}</div>
                  <span className="text-xs font-medium hidden sm:block">{s.label}</span>
                </div>
                {i < arr.length - 1 && <div className={`flex-1 h-0.5 mx-3 ${active ? 'bg-blue-300' : 'bg-slate-200'}`} />}
              </div>
            )
          })}
        </div>
      </div>

      {step === 'done' ? (
        <div className="max-w-md mx-auto bg-white rounded-2xl border border-green-200 p-8 shadow-sm text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-5 text-4xl">✅</div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">Deposit Complete!</h2>
          <p className="text-slate-500 text-sm mb-5">The parcel has been deposited. The system has updated the parcel status and notified the resident via Telegram.</p>
          <div className="bg-green-50 rounded-xl p-4 mb-5 text-left space-y-2 text-xs">
            {[
              { label: 'Tracking Number', value: 'TRK-2024-0901' },
              { label: 'Deposit Time', value: '3 Aug 2026, 11:32 AM' },
              { label: 'Destination', value: 'Parcel Guardian Box' },
              { label: 'Parcel Sensor', value: 'Parcel Detected' },
              { label: 'Parcel Status', value: 'Ready for Collection' },
              { label: 'Telegram Notification', value: 'Sent to Resident' },
            ].map(d => (
              <div key={d.label} className="flex justify-between">
                <span className="text-slate-400">{d.label}</span>
                <span className="font-semibold text-slate-800">{d.value}</span>
              </div>
            ))}
          </div>
          <button onClick={() => { setStep('scan'); setQrState('idle') }}
            className="w-full bg-blue-600 text-white py-3 rounded-xl font-semibold text-sm cursor-pointer hover:bg-blue-700 transition-colors">
            Next Deposit
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-6 max-w-3xl">
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            {step === 'scan' && (
              <>
                <h3 className="font-bold text-slate-900 text-sm mb-4">📲 Scan Parcel QR Code</h3>
                <div
                  className={`rounded-xl border-2 border-dashed flex flex-col items-center justify-center h-52 cursor-pointer transition-all mb-4 ${qrState === 'verified' ? 'border-green-400 bg-green-50' : qrState === 'invalid' || qrState === 'unreadable' ? 'border-red-300 bg-red-50' : 'border-slate-300 bg-slate-50 hover:bg-slate-100'}`}
                  onClick={() => setQrState(qrState === 'idle' ? 'verified' : qrState)}
                >
                  {qrState === 'idle' && (
                    <>
                      <div className="w-14 h-14 bg-slate-200 rounded-xl flex items-center justify-center mb-2 text-2xl">📷</div>
                      <p className="text-sm font-medium text-slate-700">Present the parcel QR to the scanner</p>
                      <p className="text-xs text-slate-400 mt-1 text-center px-4">Scan the parcel QR code to verify the expected parcel before deposit</p>
                    </>
                  )}
                  {qrState === 'verified' && (
                    <>
                      <div className="w-14 h-14 bg-green-500 rounded-full flex items-center justify-center mb-2 text-2xl text-white">✓</div>
                      <p className="text-sm font-semibold text-green-800">Parcel Verified</p>
                      <p className="text-xs text-green-600 mt-1">TRK-2024-0901 · J&T Express</p>
                    </>
                  )}
                  {(qrState === 'invalid' || qrState === 'unreadable') && (
                    <>
                      <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mb-2 text-2xl">✗</div>
                      <p className="text-sm font-semibold text-red-700">{qrState === 'invalid' ? 'Invalid QR Code' : 'Unreadable QR Code'}</p>
                      <p className="text-xs text-red-500 mt-1">{qrState === 'invalid' ? 'No matching parcel registered' : 'QR code could not be decoded'}</p>
                    </>
                  )}
                </div>
                <Btn variant="primary" className="w-full mb-3" onClick={() => { setQrState('verified'); setStep('verify') }}>
                  ✓ Scan and Verify Parcel
                </Btn>

                {/* Prototype Simulation Controls */}
                <div className="border border-slate-200 rounded-xl p-3">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Prototype Simulation Controls</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { label: '✓ Valid QR', action: () => { setQrState('verified'); setStep('verify') }, cls: 'text-green-700 bg-green-50 border-green-200' },
                      { label: '✗ Invalid QR', action: () => setQrState('invalid'), cls: 'text-red-600 bg-red-50 border-red-200' },
                      { label: '◌ Unreadable QR', action: () => setQrState('unreadable'), cls: 'text-amber-600 bg-amber-50 border-amber-200' },
                      { label: '⊘ Box Unavailable', action: () => setQrState('idle'), cls: 'text-slate-600 bg-slate-50 border-slate-200' },
                    ].map(b => (
                      <button key={b.label} onClick={b.action}
                        className={`px-2 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-all ${b.cls}`}>
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {step === 'verify' && (
              <>
                <h3 className="font-bold text-slate-900 text-sm mb-4">✔️ Verify Parcel Details</h3>
                <div className="bg-green-50 border border-green-200 rounded-xl p-3 mb-4 flex items-center gap-2">
                  <span className="text-green-600">✓</span>
                  <span className="text-xs font-semibold text-green-800">Parcel Verified</span>
                </div>
                <div className="space-y-3 mb-4">
                  {[
                    { label: 'Tracking Number', value: 'TRK-2024-0901', mono: true },
                    { label: 'Sender Name', value: 'Resident One' },
                    { label: 'Courier Service', value: 'J&T Express' },
                    { label: 'Verification Status', value: 'Verified' },
                    { label: 'Guardian Box', value: 'Available — Unlocked' },
                    { label: 'Destination', value: 'Parcel Guardian Box' },
                  ].map(f => (
                    <div key={f.label}>
                      <p className="text-xs text-slate-400">{f.label}</p>
                      <p className={`text-sm font-semibold ${f.mono ? 'font-mono text-blue-700' : f.value === 'Verified' ? 'text-green-700' : f.value.includes('Available') ? 'text-blue-700' : 'text-slate-800'}`}>{f.value}</p>
                    </div>
                  ))}
                </div>
                <Btn variant="primary" className="w-full" onClick={() => setStep('deposit')}>
                  Proceed to Deposit Parcel
                </Btn>
              </>
            )}

            {step === 'deposit' && (
              <>
                <h3 className="font-bold text-slate-900 text-sm mb-4">📦 Deposit Parcel</h3>
                <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 mb-4">
                  <p className="text-sm font-semibold text-blue-900 mb-1">🔓 Parcel Guardian Box is now unlocked</p>
                  <p className="text-xs text-blue-700">Place the parcel inside and close the door. The sensor will detect the parcel and the box will relock automatically.</p>
                </div>
                <div className="space-y-2 mb-4">
                  {[
                    { icon: '🔓', label: 'Guardian Box', value: 'Unlocked', blue: true },
                    { icon: '📦', label: 'Parcel Sensor', value: 'Detecting...', blue: false },
                    { icon: '🔒', label: 'Auto-Relock', value: 'After detection', blue: false },
                  ].map(s => (
                    <div key={s.label} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 text-xs">
                      <div className="flex items-center gap-2"><span>{s.icon}</span><span className="text-slate-600">{s.label}</span></div>
                      <span className={`font-semibold ${s.blue ? 'text-blue-600' : 'text-amber-600'}`}>{s.value}</span>
                    </div>
                  ))}
                </div>
                <Btn variant="primary" className="w-full" onClick={() => setStep('done')}>
                  ✅ Confirm Parcel Deposited
                </Btn>
              </>
            )}
          </div>

          {/* Right summary panel */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 text-sm mb-4">📋 Deposit Summary</h3>
            <div className="space-y-3 mb-5">
              {[
                { label: 'QR Scan', done: step !== 'scan', text: step !== 'scan' ? '✓ Parcel QR scanned' : 'Pending scan' },
                { label: 'Verification', done: step === 'deposit' || step === 'done', text: step === 'deposit' || step === 'done' ? '✓ TRK-2024-0901 verified' : 'Pending verification' },
                { label: 'Parcel Deposit', done: step === 'done', text: step === 'done' ? '✓ Deposited into Guardian Box' : 'Pending deposit' },
                { label: 'Sensor Detection', done: step === 'done', text: step === 'done' ? '✓ Parcel detected' : 'Pending detection' },
              ].map(s => (
                <div key={s.label} className={`rounded-xl p-3 border text-xs ${s.done ? 'bg-green-50 border-green-200' : 'bg-slate-50 border-slate-200'}`}>
                  <p className="font-semibold text-slate-800 mb-0.5">{s.label}</p>
                  <p className={s.done ? 'text-green-700' : 'text-slate-500'}>{s.text}</p>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold text-slate-500 mb-2 uppercase tracking-wider">Automatic System Actions After Deposit</p>
              <ul className="space-y-1.5 text-xs text-slate-500">
                {[
                  'Ultrasonic sensor detects parcel inside Guardian Box',
                  'Parcel status updates to Ready for Collection',
                  'Telegram notification sent to resident',
                  'Guardian Box relocks automatically',
                ].map((t, i) => (
                  <li key={i} className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">→</span>{t}</li>
                ))}
              </ul>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col items-center">
              <svg width="90" height="80" viewBox="0 0 100 90">
                <rect x="10" y="25" width="80" height="60" rx="6" fill="white" stroke="#e2e8f0" strokeWidth="1.5"/>
                <rect x="20" y="35" width="60" height="40" rx="4" fill="#eff6ff" stroke="#3b82f6" strokeWidth="1.5"/>
                <circle cx="75" cy="40" r="4" fill="#f59e0b"/>
                <rect x="10" y="18" width="80" height="12" rx="4" fill="white" stroke="#e2e8f0" strokeWidth="1.5"/>
                <path d="M68 5 q5-5 10 0" stroke="#3b82f6" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeOpacity="0.8"/>
              </svg>
              <p className="text-xs text-slate-500 mt-1 font-medium">Parcel Guardian Box</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Page: Mobile Preview ──────────────────────────────────────────────────────
function MobilePage() {
  const [mobileTab, setMobileTab] = useState<'login' | 'dashboard' | 'monitoring' | 'notifications'>('dashboard')

  const Phone = ({ children }: { children: React.ReactNode }) => (
    <div className="mx-auto" style={{ width: 320 }}>
      <div className="bg-slate-800 rounded-[36px] p-3 shadow-2xl">
        <div className="bg-white rounded-[28px] overflow-hidden" style={{ height: 620 }}>
          <div className="bg-blue-600 px-5 pt-3 pb-2 flex justify-between items-center">
            <span className="text-white text-xs font-semibold">9:41</span>
            <div className="flex gap-1.5 items-center">
              <span className="text-white text-xs">📶</span>
              <span className="text-white text-xs">🔋</span>
            </div>
          </div>
          <div className="flex flex-col" style={{ height: 'calc(100% - 32px)' }}>{children}</div>
        </div>
      </div>
    </div>
  )

  const BottomNav = ({ active }: { active: string }) => (
    <div className="border-t border-slate-100 bg-white px-2 py-2 flex justify-around flex-shrink-0 mt-auto">
      {[
        { id: 'dashboard', icon: '⊞', label: 'Home' },
        { id: 'monitoring', icon: '📡', label: 'Track' },
        { id: 'notifications', icon: '🔔', label: 'Alerts' },
        { id: 'profile', icon: '👤', label: 'Profile' },
      ].map(n => (
        <button key={n.id} onClick={() => setMobileTab(n.id as typeof mobileTab)}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl transition-all cursor-pointer ${active === n.id ? 'text-blue-600' : 'text-slate-400'}`}>
          <span className="text-lg">{n.icon}</span>
          <span className="text-[10px] font-medium">{n.label}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Mobile Responsive View</h1>
        <p className="text-sm text-slate-500 mt-1">Preview mobile layouts for key screens.</p>
      </div>

      <div className="flex gap-2 mb-8 flex-wrap">
        {[
          { id: 'login', label: '🔐 Login' },
          { id: 'dashboard', label: '⊞ Dashboard' },
          { id: 'monitoring', label: '📡 Monitoring' },
          { id: 'notifications', label: '🔔 Notifications' },
        ].map(s => (
          <button key={s.id} onClick={() => setMobileTab(s.id as typeof mobileTab)}
            className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all cursor-pointer ${mobileTab === s.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
            {s.label}
          </button>
        ))}
      </div>

      <div className="flex justify-center">
        {mobileTab === 'login' && (
          <Phone>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="flex flex-col items-center mb-5 mt-2">
                <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center shadow-lg mb-3 text-2xl">📬</div>
                <h1 className="text-xs font-bold text-slate-900 text-center">Smart Parcel Delivery<br />and Guardian System</h1>
              </div>
              <div className="flex gap-1 bg-slate-100 p-1 rounded-lg mb-4">
                {['🏠 Resident', '🚚 Courier'].map((r, i) => (
                  <button key={r} className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${i === 0 ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500'}`}>{r}</button>
                ))}
              </div>
              <div className="space-y-3 mb-5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input type="email" defaultValue="resident@example.com" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                  <input type="password" defaultValue="••••••••" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs focus:outline-none" />
                </div>
              </div>
              <button className="w-full bg-blue-600 text-white font-semibold py-3 rounded-xl text-sm cursor-pointer">Sign In as Resident</button>
            </div>
          </Phone>
        )}

        {mobileTab === 'dashboard' && (
          <Phone>
            <div className="flex-1 overflow-y-auto">
              <div className="bg-blue-600 px-4 pt-3 pb-6">
                <p className="text-blue-200 text-xs">Sunday, 3 Aug 2026</p>
                <h1 className="text-white font-bold text-base mt-0.5">Good morning, Resident One 👋</h1>
              </div>
              <div className="px-4 -mt-3 mb-4">
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { icon: '📦', label: 'Pending', value: '1', color: 'bg-slate-50' },
                    { icon: '✔️', label: 'Verified', value: '1', color: 'bg-blue-50' },
                    { icon: '⏳', label: 'Ready', value: '2', color: 'bg-amber-50' },
                    { icon: '✅', label: 'Collected', value: '68', color: 'bg-green-50' },
                  ].map(s => (
                    <div key={s.label} className={`${s.color} rounded-xl p-3 shadow-sm border border-white`}>
                      <span className="text-lg">{s.icon}</span>
                      <p className="text-xl font-bold text-slate-900 mt-0.5">{s.value}</p>
                      <p className="text-xs text-slate-500">{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="px-4 mb-4">
                <h3 className="text-sm font-bold text-slate-900 mb-3">Recent Parcels</h3>
                <div className="space-y-2">
                  {recentParcels.slice(0, 3).map(p => (
                    <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-3 flex items-center justify-between shadow-sm">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center text-sm">📦</div>
                        <div>
                          <p className="text-xs font-mono text-blue-700 font-semibold">{p.id.slice(-4)}</p>
                          <p className="text-xs text-slate-500">{p.sender}</p>
                        </div>
                      </div>
                      <Badge label={p.status} color={statusColor(p.status)} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <BottomNav active="dashboard" />
          </Phone>
        )}

        {mobileTab === 'monitoring' && (
          <Phone>
            <div className="flex-1 overflow-y-auto">
              <div className="bg-blue-600 px-4 pt-3 pb-4">
                <h1 className="text-white font-bold text-base">Parcel Monitoring</h1>
                <p className="text-blue-200 text-xs mt-0.5">TRK-2024-0894</p>
              </div>
              <div className="p-4 space-y-3">
                <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
                  <p className="text-xs font-semibold text-slate-700 mb-2">📦 Parcel Info</p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div><p className="text-slate-400">Sender</p><p className="font-semibold">Amazon MY</p></div>
                    <div><p className="text-slate-400">Courier</p><p className="font-semibold">DHL Express</p></div>
                    <div><p className="text-slate-400">Destination</p><p className="font-semibold text-xs">Guardian Box</p></div>
                    <div><p className="text-slate-400">Status</p><Badge label="Ready" color="amber" /></div>
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
                  <p className="text-xs font-semibold text-slate-700 mb-3">📍 Parcel Progress</p>
                  {['Registered', 'Verified', 'Ready for Collection', 'Collected'].map((s, i) => (
                    <div key={i} className="flex items-center gap-2 mb-2">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center text-xs flex-shrink-0 ${i < 3 ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-400'}`}>
                        {i < 3 ? '✓' : i + 1}
                      </div>
                      <span className={`text-xs ${i < 3 ? 'text-slate-800 font-medium' : 'text-slate-400'}`}>{s}</span>
                    </div>
                  ))}
                </div>
                <button className="w-full bg-blue-600 text-white font-semibold py-3 rounded-xl text-sm cursor-pointer">🔓 Unlock Guardian Box</button>
              </div>
            </div>
            <BottomNav active="monitoring" />
          </Phone>
        )}

        {mobileTab === 'notifications' && (
          <Phone>
            <div className="flex-1 overflow-y-auto">
              <div className="bg-blue-600 px-4 pt-3 pb-4 flex items-center justify-between">
                <h1 className="text-white font-bold text-base">Notifications</h1>
                <span className="bg-white text-blue-600 text-xs font-bold px-2 py-0.5 rounded-full">3</span>
              </div>
              <div className="p-4 space-y-2 overflow-y-auto">
                {notifications.map(n => (
                  <div key={n.id} className={`rounded-xl border p-3 shadow-sm ${!n.read ? 'bg-blue-50 border-blue-100' : 'bg-white border-slate-200'}`}>
                    <div className="flex items-start gap-2.5">
                      <span className="text-base flex-shrink-0">{n.type === 'delivery' ? '📦' : n.type === 'collection' ? '🔔' : n.type === 'system' ? 'ℹ️' : '⚠️'}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-semibold text-slate-800 truncate">{n.title}</p>
                          {!n.read && <span className="w-1.5 h-1.5 bg-blue-500 rounded-full flex-shrink-0" />}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{n.msg}</p>
                        <p className="text-xs text-slate-400 mt-1">{n.time}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <BottomNav active="notifications" />
          </Phone>
        )}
      </div>
    </div>
  )
}

// ─── App Layout ────────────────────────────────────────────────────────────────
function AppLayout({ page, setPage, role, onLogout }: { page: Page; setPage: (p: Page) => void; role: UserRole; onLogout: () => void }) {
  const content: Partial<Record<Page, React.ReactNode>> = {
    dashboard: <DashboardPage />,
    registration: <RegistrationPage />,
    expected: <ExpectedPage />,
    monitoring: <MonitoringPage />,
    history: <HistoryPage />,
    notifications: <NotificationsPage />,
    profile: <ProfilePage role={role} />,
    settings: <SettingsPage />,
    verification: <VerificationPage />,
    collection: <CollectionPage />,
    mobile: <MobilePage />,
    'courier-dashboard': <CourierDashboardPage setPage={setPage} />,
    'courier-deposit': <CourierDepositPage />,
    'courier-profile': <ProfilePage role="courier" />,
  }

  const defaultPage: Page = role === 'courier' ? 'courier-dashboard' : 'dashboard'

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50">
      <Sidebar page={page} setPage={setPage} role={role} onLogout={onLogout} />
      {content[page] ?? content[defaultPage]}
    </div>
  )
}

// ─── Root ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [page, setPage] = useState<Page>('login')
  const [role, setRole] = useState<UserRole>('resident')

  const handleLogin = (r: UserRole) => {
    setRole(r)
    setPage(r === 'courier' ? 'courier-dashboard' : 'dashboard')
  }

  const handleLogout = () => setPage('login')

  if (page === 'login') return <LoginPage onLogin={handleLogin} />
  return <AppLayout page={page} setPage={setPage} role={role} onLogout={handleLogout} />
}
