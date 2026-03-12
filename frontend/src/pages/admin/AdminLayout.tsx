import { NavLink, Outlet, useNavigate, useParams } from 'react-router-dom'
import { Layers, Radio, Settings, LogOut, ArrowLeft, Braces, ShieldCheck } from 'lucide-react'
import { logout } from '../../lib/auth'

const navItems = [
  { to: 'groups', label: '分组管理', icon: Layers },
  { to: 'endpoints', label: '端点管理', icon: Radio },
  { to: 'metadata', label: '元数据管理', icon: Braces },
  { to: 'settings', label: '检测设置', icon: Settings },
]

export default function AdminLayout() {
  const navigate = useNavigate()
  const { adminBase } = useParams()
  const base = `/${adminBase ?? 'admin'}`

  const handleLogout = async () => {
    try {
      await logout()
    } finally {
      navigate(`${base}/login`)
    }
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--bg-page)]">
      {/* Dark Sidebar */}
      <aside className="flex h-full w-60 shrink-0 flex-col bg-[var(--sidebar-bg)] py-6">
        {/* Logo */}
        <div className="flex items-center gap-2.5 px-6 h-12">
          <ShieldCheck className="w-[22px] h-[22px] text-[var(--accent-teal)]" strokeWidth={2} />
          <span className="text-lg font-bold text-white">Check CX</span>
        </div>

        {/* Divider */}
        <div className="h-px bg-[var(--sidebar-active)] mx-0" />

        {/* Nav Section */}
        <nav className="flex-1 overflow-y-auto px-3 pt-4 space-y-1">
          <div className="px-3 mb-2">
            <span className="text-[10px] font-semibold tracking-[2px] text-[var(--text-tertiary)] font-mono">
              MANAGEMENT
            </span>
          </div>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 h-10 text-sm rounded-lg transition-colors ${
                  isActive
                    ? 'bg-[var(--sidebar-active)] text-white font-medium'
                    : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon className={`w-[18px] h-[18px] ${isActive ? 'text-[var(--accent-teal)]' : ''}`} strokeWidth={1.8} />
                  {item.label}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Footer */}
        <div className="shrink-0 px-3 space-y-1">
          <div className="h-px bg-[var(--sidebar-active)] mx-0 mb-2" />
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 px-3 h-10 text-sm text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-white rounded-lg w-full transition-colors"
          >
            <ArrowLeft className="w-[18px] h-[18px]" strokeWidth={1.8} />
            返回首页
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2.5 px-3 h-10 text-sm text-red-400 hover:bg-[var(--sidebar-hover)] hover:text-red-300 rounded-lg w-full transition-colors"
          >
            <LogOut className="w-[18px] h-[18px]" strokeWidth={1.8} />
            退出登录
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-h-0 min-w-0 overflow-hidden">
        <div className="h-full overflow-y-auto px-10 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
