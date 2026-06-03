import { useState, useEffect, useCallback, useRef } from 'react'
import Plotly from 'plotly.js-dist-min'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import UserManagement from './pages/UserManagement'
import ProjectReport from './pages/ProjectReport'
import SkillManager from './pages/SkillManager'
import KnowledgeStats from './pages/KnowledgeStats'
import VocDashboard from './pages/VocDashboard'
import FaultTree from './pages/FaultTree'
import UpgradeDashboard from './pages/UpgradeDashboard'
import TicketRateDashboard from './pages/TicketRateDashboard'
import WeeklyReport from './pages/WeeklyReport'
import AuditLog from './pages/AuditLog'
import VersionManager from './pages/VersionManager'
import InfraUpload from './pages/InfraUpload'
import { getNotification } from './api'
import logoImg from './assets/logo.png'
import { WEEKLY_REPORT_WHITELIST } from './utils/weeklyReportMembers'
import './App.css'

const BASE_URL = import.meta.env.BASE_URL  // '/' in dev, '/ticket-analysis/' in prod

const TAB_TO_PATH = {
  dashboard_v2: 'dashboard',
  voc: 'voc',
  fault_tree: 'fault-tree',
  report: 'report',
  knowledge: 'knowledge',
  skill: 'skill',
  users: 'users',
  upgrade: 'upgrade',
  ticket_rate: 'ticket-rate',
  weekly_report: 'weekly-report',
  audit_log: 'audit-log',
  version_mgr: 'version-mgr',
  deepseek_dashboard: 'deepseek',
  infra: 'infra',
}
const PATH_TO_TAB = Object.fromEntries(Object.entries(TAB_TO_PATH).map(([k, v]) => [v, k]))

// sub-tab key → URL slug (shared: sa/nsa for all three tab groups)
const SUBTAB_TO_SLUG = {
  sa_v2: 'sa', nsa_v2: 'nsa',
  sa_deepseek: 'sa', nsa_deepseek: 'nsa',
}

function parseUrl() {
  const base = BASE_URL === '/' ? '' : BASE_URL.replace(/\/$/, '')
  const parts = window.location.pathname.slice(base.length).replace(/^\/+|\/+$/g, '').split('/')
  return { tab: PATH_TO_TAB[parts[0]] || null, subSlug: parts[1] || '' }
}

function buildUrl(tab, subSlug) {
  const slug = TAB_TO_PATH[tab] || 'dashboard'
  return subSlug ? `${BASE_URL}${slug}/${subSlug}` : `${BASE_URL}${slug}`
}

const VALID_TABS = new Set(Object.keys(TAB_TO_PATH))

const NavIcon = ({ children }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

const AiBadge = ({ onClick }) => (
  <span
    className="nav-ai-badge"
    title="跳转到 AI 问答"
    role="button"
    tabIndex={0}
    onClick={e => { e.stopPropagation(); onClick && onClick() }}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onClick && onClick() } }}
  >
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 8V4H8"/>
      <rect x="4" y="8" width="16" height="12" rx="2"/>
      <path d="M2 14h2"/>
      <path d="M20 14h2"/>
      <path d="M15 13v2"/>
      <path d="M9 13v2"/>
    </svg>
  </span>
)

export default function App() {
  const [user, setUser] = useState(() => {
    try {
      const u = localStorage.getItem('auth_user')
      if (!u) return null
      const parsed = JSON.parse(u)
      // Use the role from the JWT as the authoritative source — auth_user.role
      // can be stale if a token refresh hasn't happened yet, which causes the
      // admin tab to appear before the new token is stored (race condition).
      const token = localStorage.getItem('auth_token')
      if (token) {
        try {
          const payload = JSON.parse(atob(token.split('.')[1]))
          if (payload.role) parsed.role = payload.role
        } catch { /* malformed token, fall back to stored role */ }
      }
      return parsed
    } catch { return null }
  })

  const [activeTab, setActiveTab] = useState(() => {
    const { tab: urlTab } = parseUrl()
    const saved = urlTab || localStorage.getItem('activeTab')
    if (!saved || !VALID_TABS.has(saved)) return 'dashboard_v2'
    if (saved === 'weekly_report') {
      try {
        const u = localStorage.getItem('auth_user')
        const email = u ? JSON.parse(u).email : null
        if (!WEEKLY_REPORT_WHITELIST.has(email)) return 'dashboard_v2'
      } catch { return 'dashboard_v2' }
    }
    return saved
  })

  const [dashboardV2SubTab, setDashboardV2SubTab] = useState(() => {
    const { tab, subSlug } = parseUrl()
    return (tab === 'dashboard_v2' && subSlug === 'nsa') ? 'nsa_v2' : 'sa_v2'
  })
  const [nsaV2Mounted, setNsaV2Mounted] = useState(() => {
    const { tab, subSlug } = parseUrl()
    return tab === 'dashboard_v2' && subSlug === 'nsa'
  })

  const [deepseekDashboardSubTab, setDeepseekDashboardSubTab] = useState(() => {
    const { tab, subSlug } = parseUrl()
    return (tab === 'deepseek_dashboard' && subSlug === 'nsa') ? 'nsa_deepseek' : 'sa_deepseek'
  })
  const [nsaDeepseekMounted, setNsaDeepseekMounted] = useState(() => {
    const { tab, subSlug } = parseUrl()
    return tab === 'deepseek_dashboard' && subSlug === 'nsa'
  })

  const [reportSubTab, setReportSubTab] = useState(() => {
    const { tab, subSlug } = parseUrl()
    return (tab === 'report' && subSlug === 'nsa') ? 'nsa_v2' : 'sa_v2'
  })

  // Refs so changeTab can read current sub-tab values without stale closure issues
  const dashboardSubRef = useRef(null)
  const reportSubRef = useRef(null)
  const deepseekSubRef = useRef(null)
  // Seed refs from initial state (useState initializers have already run)
  if (dashboardSubRef.current === null) dashboardSubRef.current = dashboardV2SubTab
  if (reportSubRef.current === null) reportSubRef.current = reportSubTab
  if (deepseekSubRef.current === null) deepseekSubRef.current = deepseekDashboardSubTab

  const [roleNotification, setRoleNotification] = useState(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [navTooltip, setNavTooltip] = useState(null)

  // Tab switching uses display:none/block (components stay mounted). Plotly's
  // useResizeHandler only listens to window resize, so charts initialized while
  // hidden — or whose container width changed while hidden — keep stale dimensions
  // and overflow on the way back. Fix: explicitly call Plotly.Plots.resize on every
  // plotly graph that's currently visible. Run twice across animation frames to
  // catch the case where the parent's width is still being computed in the first
  // frame after display:none is removed.
  useEffect(() => {
    let cancelled = false
    function resizeAllPlots() {
      if (cancelled) return
      document.querySelectorAll('.js-plotly-plot').forEach(el => {
        if (el.offsetWidth > 0 && el.offsetParent !== null) {
          try { Plotly.Plots.resize(el) } catch (_) { /* chart may have been torn down */ }
        }
      })
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resizeAllPlots()
        // Second pass after another frame in case layout was still settling
        requestAnimationFrame(resizeAllPlots)
        // Window resize event for any third-party listeners
        window.dispatchEvent(new Event('resize'))
      })
    })
    return () => { cancelled = true }
  }, [activeTab, dashboardV2SubTab, sidebarCollapsed])

  function subSlugForTab(tab, d, r, ds) {
    if (tab === 'dashboard_v2') return SUBTAB_TO_SLUG[d] || 'sa'
    if (tab === 'report') return SUBTAB_TO_SLUG[r] || 'sa'
    if (tab === 'deepseek_dashboard') return SUBTAB_TO_SLUG[ds] || 'sa'
    return ''
  }

  const changeTab = useCallback((key) => {
    setActiveTab(key)
    localStorage.setItem('activeTab', key)
    const subSlug = subSlugForTab(key, dashboardSubRef.current, reportSubRef.current, deepseekSubRef.current)
    window.history.pushState({ tab: key, subSlug }, '', buildUrl(key, subSlug))
  }, [])

  const changeDashboardSubTab = useCallback((key) => {
    setDashboardV2SubTab(key)
    dashboardSubRef.current = key
    if (key === 'nsa_v2') setNsaV2Mounted(true)
    const subSlug = SUBTAB_TO_SLUG[key] || 'sa'
    window.history.pushState({ tab: 'dashboard_v2', subSlug }, '', buildUrl('dashboard_v2', subSlug))
  }, [])

  const changeReportSubTab = useCallback((key) => {
    setReportSubTab(key)
    reportSubRef.current = key
    const subSlug = SUBTAB_TO_SLUG[key] || 'sa'
    window.history.pushState({ tab: 'report', subSlug }, '', buildUrl('report', subSlug))
  }, [])

  const changeDeepseekSubTab = useCallback((key) => {
    setDeepseekDashboardSubTab(key)
    deepseekSubRef.current = key
    if (key === 'nsa_deepseek') setNsaDeepseekMounted(true)
    const subSlug = SUBTAB_TO_SLUG[key] || 'sa'
    window.history.pushState({ tab: 'deepseek_dashboard', subSlug }, '', buildUrl('deepseek_dashboard', subSlug))
  }, [])

  // Normalize URL on first load (e.g. /ticket-analysis/ → /ticket-analysis/dashboard/sa)
  useEffect(() => {
    const subSlug = subSlugForTab(activeTab, dashboardV2SubTab, reportSubTab, deepseekDashboardSubTab)
    window.history.replaceState({ tab: activeTab, subSlug }, '', buildUrl(activeTab, subSlug))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Back/forward button support
  useEffect(() => {
    const handlePopState = (e) => {
      const { tab: urlTab, subSlug } = parseUrl()
      const tab = e.state?.tab || urlTab || 'dashboard_v2'
      const sub = e.state?.subSlug ?? subSlug
      if (!VALID_TABS.has(tab)) return
      setActiveTab(tab)
      localStorage.setItem('activeTab', tab)
      if (tab === 'dashboard_v2') {
        const key = sub === 'nsa' ? 'nsa_v2' : 'sa_v2'
        setDashboardV2SubTab(key)
        if (key === 'nsa_v2') setNsaV2Mounted(true)
      }
      if (tab === 'report') {
        setReportSubTab(sub === 'nsa' ? 'nsa_v2' : 'sa_v2')
      }
      if (tab === 'deepseek_dashboard') {
        const key = sub === 'nsa' ? 'nsa_deepseek' : 'sa_deepseek'
        setDeepseekDashboardSubTab(key)
        if (key === 'nsa_deepseek') setNsaDeepseekMounted(true)
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    if (!user) return
    getNotification().then(data => {
      if (data.notification) {
        setRoleNotification(data.notification)
      }
      if (data.role) {
        const updated = { ...user, role: data.role }
        setUser(updated)
        localStorage.setItem('auth_user', JSON.stringify(updated))
      }
      if (data.token) {
        localStorage.setItem('auth_token', data.token)
      }
    }).catch(() => {})
  }, [])

  const handleLogin = (userData) => {
    setUser(userData)
    localStorage.setItem('auth_user', JSON.stringify(userData))
  }

  const handleLogout = () => {
    localStorage.removeItem('auth_token')
    localStorage.removeItem('auth_user')
    setUser(null)
  }

  if (!user) return <Login onLogin={handleLogin} />

  const navGroups = [
    {
      title: '工单分析',
      accent: 'blue',
      items: [
        { key: 'dashboard_v2', label: '工单看板',
          icon: <NavIcon><rect x="18" y="3" width="4" height="18"/><rect x="10" y="8" width="4" height="13"/><rect x="2" y="13" width="4" height="8"/></NavIcon> },
        { key: 'report', label: '项目工单分析报告', child: true,
          icon: <NavIcon><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></NavIcon> },
        ...(user.role === 'admin' || user.role === 'super_admin' ? [{ key: 'skill', label: '工单分析提示词管理', child: true,
          icon: <NavIcon><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></NavIcon> }] : []),
        { key: 'voc', label: 'VOC 看板',
          icon: <NavIcon><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></NavIcon> },
        { key: 'fault_tree', label: '故障排查树', child: true, ai: true,
          icon: <NavIcon><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></NavIcon> },
        { key: 'deepseek_dashboard', label: 'DeepSeek 工单看板',
          icon: <NavIcon><rect x="18" y="3" width="4" height="18"/><rect x="10" y="8" width="4" height="13"/><rect x="2" y="13" width="4" height="8"/><circle cx="22" cy="5" r="3" fill="currentColor"/></NavIcon> },
      ],
    },
    {
      title: '运维监控',
      accent: 'teal',
      items: [
        { key: 'upgrade', label: '系统升级看板',
          icon: <NavIcon><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></NavIcon> },
        { key: 'ticket_rate', label: '工单率看板',
          icon: <NavIcon><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></NavIcon> },
        { key: 'version_mgr', label: '版本管理', ai: true,
          icon: <NavIcon><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></NavIcon> },
        { key: 'infra', label: '服务器巡检',
          icon: <NavIcon><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/><path d="M7 7h.01M11 7h6M7 11h.01M11 11h6"/></NavIcon> },
      ],
    },
    {
      title: '知识 & 协作',
      accent: 'amber',
      items: [
        { key: 'knowledge', label: '知识 & 问题',
          icon: <NavIcon><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></NavIcon> },
        ...(WEEKLY_REPORT_WHITELIST.has(user.email) ? [{ key: 'weekly_report', label: 'L2周报',
          icon: <NavIcon><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></NavIcon> }] : []),
      ],
    },
    {
      title: '系统管理',
      accent: 'slate',
      items: [
        ...(user.role === 'super_admin' ? [{ key: 'users', label: '用户管理',
          icon: <NavIcon><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></NavIcon> }] : []),
        ...(user.role === 'super_admin' ? [{ key: 'audit_log', label: '操作日志',
          icon: <NavIcon><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></NavIcon> }] : []),
      ],
    },
  ].filter(g => g.items.length > 0)
  const navItems = navGroups.flatMap(g => g.items)

  return (
    <div className="app-layout">
      {roleNotification && (
        <div className="modal-overlay">
          <div className="modal-box">
            <h4 className="modal-title">权限变更通知</h4>
            <p className="modal-body">{roleNotification}</p>
            <div className="modal-actions">
              <button className="btn-primary" onClick={() => setRoleNotification(null)}>我知道了</button>
            </div>
          </div>
        </div>
      )}

      <header className="top-nav">
        <div className="top-nav-brand">
          <img src={logoImg} alt="极智嘉" className="top-nav-logo" />
        </div>
        <div className="top-nav-right">
          <div className="top-nav-avatar">
            {(user.name || user.email).charAt(0).toUpperCase()}
          </div>
          <span className="top-nav-username">{user.name || user.email}</span>
          <button className="top-nav-logout" onClick={handleLogout} title="退出登录">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
          </button>
        </div>
      </header>

      <div className="body-layout">
        <aside className={`sidebar${sidebarCollapsed ? ' collapsed' : ''}`}>
          <div className="sidebar-content">
            <nav className="sidebar-nav">
              {navGroups.map((g, gi) => (
                <div key={g.title} className={`nav-group accent-${g.accent}`}>
                  <div className="nav-group-title">
                    <span className="nav-group-title-text">{g.title}</span>
                    <span className="nav-group-title-line" />
                  </div>
                  {g.items.map(t => (
                    <button key={t.key}
                      className={`nav-item${t.child ? ' nav-child' : ''}${t.ai ? ' has-ai' : ''} ${activeTab === t.key ? 'active' : ''}`}
                      onClick={() => changeTab(t.key)}
                      onMouseEnter={e => {
                        const rect = e.currentTarget.getBoundingClientRect()
                        setNavTooltip({ label: t.label, top: rect.top + rect.height / 2 })
                      }}
                      onMouseLeave={() => setNavTooltip(null)}>
                      <span className="nav-icon">{t.icon}</span>
                      <span className="nav-label">{t.label}</span>
                      {t.ai && <AiBadge onClick={() => {
                        changeTab(t.key)
                        // Replace (not push) so we keep just the tab nav as the single history entry
                        const newUrl = window.location.pathname + window.location.search + '#ai'
                        window.history.replaceState(window.history.state, '', newUrl)
                        window.dispatchEvent(new HashChangeEvent('hashchange'))
                      }} />}
                    </button>
                  ))}
                </div>
              ))}
            </nav>
          </div>
          <div className="sidebar-collapse-wrap">
            <button
              className="sidebar-collapse-btn"
              onClick={() => setSidebarCollapsed(c => !c)}
              title={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {sidebarCollapsed
                  ? <polyline points="9 18 15 12 9 6" />
                  : <polyline points="15 18 9 12 15 6" />}
              </svg>
              {!sidebarCollapsed && <span>收起侧边栏</span>}
            </button>
          </div>
        </aside>

        {navTooltip && sidebarCollapsed && (
          <div className="nav-tooltip-popup" style={{ top: navTooltip.top }}>
            <div className="nav-tooltip-arrow" />
            {navTooltip.label}
          </div>
        )}

        <main className="main-content">
          <div className="page-header">
            <h2 className="page-title">{navItems.find(t => t.key === activeTab)?.label}</h2>
          </div>
          <div className="page-body">
            <div style={{ display: activeTab === 'dashboard_v2' ? '' : 'none' }}>
              <div className="sub-tabs">
                <button className={dashboardV2SubTab === 'sa_v2' ? 'active' : ''} onClick={() => changeDashboardSubTab('sa_v2')}>SA</button>
                <button className={dashboardV2SubTab === 'nsa_v2' ? 'active' : ''} onClick={() => changeDashboardSubTab('nsa_v2')}>非SA</button>
              </div>
              <div style={{ display: dashboardV2SubTab === 'sa_v2' ? '' : 'none' }}>
                <Dashboard type="sa_v2" />
              </div>
              {nsaV2Mounted && (
                <div style={{ display: dashboardV2SubTab === 'nsa_v2' ? '' : 'none' }}>
                  <Dashboard type="nsa_v2" />
                </div>
              )}
            </div>
            {activeTab === 'report' && (
              <>
                <div className="sub-tabs">
                  <button className={reportSubTab === 'sa_v2' ? 'active' : ''} onClick={() => changeReportSubTab('sa_v2')}>SA</button>
                  <button className={reportSubTab === 'nsa_v2' ? 'active' : ''} onClick={() => changeReportSubTab('nsa_v2')}>非SA</button>
                </div>
                <ProjectReport type={reportSubTab} key={reportSubTab} />
              </>
            )}
            <div style={{ display: activeTab === 'voc' ? '' : 'none' }}><VocDashboard /></div>
            {activeTab === 'fault_tree' && <FaultTree />}
            {activeTab === 'upgrade' && <UpgradeDashboard />}
            {activeTab === 'ticket_rate' && <TicketRateDashboard />}
            {activeTab === 'skill' && <SkillManager />}
            {activeTab === 'weekly_report' && <WeeklyReport />}
            {activeTab === 'knowledge' && <KnowledgeStats />}
            {activeTab === 'users' && <UserManagement currentUser={user} />}
            {activeTab === 'audit_log' && <AuditLog />}
            {activeTab === 'version_mgr' && <VersionManager />}
            {activeTab === 'infra' && <InfraUpload />}
            <div style={{ display: activeTab === 'deepseek_dashboard' ? '' : 'none' }}>
              <div className="sub-tabs">
                <button className={deepseekDashboardSubTab === 'sa_deepseek' ? 'active' : ''} onClick={() => changeDeepseekSubTab('sa_deepseek')}>SA</button>
                <button className={deepseekDashboardSubTab === 'nsa_deepseek' ? 'active' : ''} onClick={() => changeDeepseekSubTab('nsa_deepseek')}>非SA</button>
              </div>
              <div style={{ display: deepseekDashboardSubTab === 'sa_deepseek' ? '' : 'none' }}>
                <Dashboard type="sa_deepseek" />
              </div>
              {nsaDeepseekMounted && (
                <div style={{ display: deepseekDashboardSubTab === 'nsa_deepseek' ? '' : 'none' }}>
                  <Dashboard type="nsa_deepseek" />
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
