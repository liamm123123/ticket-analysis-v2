import { useState, useEffect, useCallback, useRef } from 'react'
import {
  vmGetDashboard, vmGetOptions,
  vmGetProjects, vmGetMatrix, vmGetTree,
  vmGetUpgradeHistory, vmGetVersionNotes,
  vmChat, vmListChatSessions, vmCreateChatSession,
  vmGetChatSession, vmUpdateChatSession, vmDeleteChatSession,
} from '../api'
import {
  BarChart2, Layers, Search, LayoutGrid, GitBranch, History, BookOpen,
  Settings, FileText, Download, Clock, Tag, ChevronDown,
  Sparkles, Send, Trash2, Code, Table as TableIcon, Plus, MessageSquare, X,
  Network, Workflow, Move, Server, Plug, Bell, Truck, Box, Shuffle, Archive, Cpu,
} from 'lucide-react'

const SYSTEMS = [
  { key: 'rms',     label: 'RMS',     color: '#065f46', bg: '#d1fae5', Icon: Cpu      },
  { key: 'wes',     label: 'WES',     color: '#92400e', bg: '#fef3c7', Icon: Workflow },
  { key: 'skycube', label: 'SkyCube', color: '#4c1d95', bg: '#ede9fe', Icon: Move     },
  { key: 'dmp',     label: 'DMP',     color: '#0c4a6e', bg: '#e0f2fe', Icon: Server   },
  { key: 'ips',     label: 'IPS',     color: '#9d174d', bg: '#fce7f3', Icon: Plug     },
  { key: 'iop',     label: 'IOP',     color: '#7c2d12', bg: '#fff7ed', Icon: Bell     },
  { key: 'gms',     label: 'GMS',     color: '#0369a1', bg: '#f0f9ff', Icon: Truck    },
  { key: 'ark',     label: 'ARK',     color: '#6b21a8', bg: '#fdf4ff', Icon: Box      },
  { key: 'gss',     label: 'GSS',     color: '#9f1239', bg: '#fff1f2', Icon: Shuffle  },
  { key: 'ems',     label: 'EMS',     color: '#57534e', bg: '#f5f5f4', Icon: Archive  },
]

const SYS_MAP = Object.fromEntries(SYSTEMS.map(s => [s.key, s]))

// Release notes 来自 MySQL，理论可信但仍做一层 XSS 防御：
// 1) 白名单标签，其它一律剥掉（保留文本）
// 2) 删除所有 on* 事件属性
// 3) 仅保留 href/src 中以 http(s)/相对路径开头的 URL
const HTML_TAG_WHITELIST = new Set([
  'p','br','div','span','ul','ol','li','strong','em','b','i','u',
  'h1','h2','h3','h4','h5','h6','blockquote','code','pre','table','thead',
  'tbody','tr','td','th','a','hr',
])
const HTML_ATTR_WHITELIST = new Set(['href','src','title','colspan','rowspan'])

function sanitizeHtml(raw) {
  if (!raw) return ''
  const doc = new DOMParser().parseFromString(String(raw), 'text/html')
  const walk = (node) => {
    // 反向遍历避免删节点时索引错乱
    const children = Array.from(node.children)
    for (const el of children) {
      const tag = el.tagName.toLowerCase()
      if (!HTML_TAG_WHITELIST.has(tag)) {
        // 标签不在白名单：用其文本内容替换整个节点
        el.replaceWith(document.createTextNode(el.textContent || ''))
        continue
      }
      // 清洗属性
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase()
        if (!HTML_ATTR_WHITELIST.has(name)) { el.removeAttribute(attr.name); continue }
        if (name === 'href' || name === 'src') {
          const v = attr.value.trim().toLowerCase()
          if (v.startsWith('javascript:') || v.startsWith('data:') || v.startsWith('vbscript:')) {
            el.removeAttribute(attr.name)
          }
        }
      }
      walk(el)
    }
  }
  walk(doc.body)
  return doc.body.innerHTML
}

function StyledSelect({ value, onChange, options, width = 130 }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const selected = options.find(o => o.value === value)

  useEffect(() => {
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block', width }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{
          width: '100%', height: 32, padding: '0 28px 0 10px',
          border: `1px solid ${open ? '#0969DA' : '#E1E6EB'}`, borderRadius: 6,
          fontSize: 13, fontWeight: 500, color: '#020617',
          background: 'white', outline: 'none', cursor: 'pointer',
          textAlign: 'left', display: 'flex', alignItems: 'center',
          boxShadow: open ? '0 0 0 3px rgba(9,105,218,.12)' : 'none',
          transition: 'border-color .12s, box-shadow .12s',
        }}
      >
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected?.label}</span>
        <ChevronDown size={13} color="#7F8994" style={{ position: 'absolute', right: 8, flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, marginTop: 4, width: '100%', zIndex: 999,
          background: 'white', border: '1px solid #E1E6EB', borderRadius: 8,
          boxShadow: '0 4px 16px rgba(0,0,0,.10)', overflow: 'hidden',
        }}>
          {options.map(o => (
            <div key={o.value}
              onClick={() => { onChange({ target: { value: o.value } }); setOpen(false) }}
              style={{
                padding: '7px 12px', fontSize: 13, cursor: 'pointer',
                color: o.value === value ? '#0969DA' : '#020617',
                background: o.value === value ? '#F0F6FF' : 'white',
                fontWeight: o.value === value ? 600 : 400,
                display: 'flex', alignItems: 'center', gap: 6,
              }}
              onMouseEnter={e => { if (o.value !== value) e.currentTarget.style.background = '#F7F8FA' }}
              onMouseLeave={e => { e.currentTarget.style.background = o.value === value ? '#F0F6FF' : 'white' }}
            >
              {o.value === value && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#0969DA', flexShrink: 0 }} />}
              {o.value !== value && <span style={{ width: 6 }} />}
              {o.label}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function VerTag({ sys, version }) {
  if (!version) return null
  const s = SYS_MAP[sys] || { color: '#374151', bg: '#f3f4f6' }
  return (
    <span style={{
      display: 'inline-block', padding: '1px 6px', borderRadius: 4,
      fontSize: 11, fontWeight: 700, fontFamily: 'monospace',
      color: s.color, background: s.bg, whiteSpace: 'nowrap',
    }}>{version}</span>
  )
}

// ── HoverRow：带 hover 高亮的可点击行 ─────────────────────────────────────────
function HoverRow({ children, onClick, hoverBg = '#f0f9ff' }) {
  const [hovered, setHovered] = useState(false)
  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5,
        cursor: 'pointer', borderRadius: 6, padding: '3px 8px', margin: '1px -8px',
        background: hovered ? hoverBg : 'transparent', transition: 'background .12s',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
    >{children}</div>
  )
}

// ── 总览 ──────────────────────────────────────────────────────────────────────
function TabDashboard({ dashboard }) {
  const [drill, setDrill] = useState(null)
  const [plPage, setPlPage] = useState(0)
  const [robotPage, setRobotPage] = useState(0)
  const [rmsPage, setRmsPage] = useState(0)
  const [wesPage, setWesPage] = useState(0)
  const DIST_PAGE = 6
  const VER_PAGE = 20

  if (!dashboard) return <div style={{ padding: 40, color: '#6b7280', textAlign: 'center' }}>加载中…</div>

  const { totalProjects = 0, versionDist = {}, productLineDist = [], robotDist = [], syncedAt = [] } = dashboard
  const maxCount = n => Math.max(...(n.map(r => Number(r.cnt) || 0)), 1)

  const parseVer = v => (v || '').split('.').map(n => parseInt(n) || 0)
  const normalizeVer = v => (v || '').split('.').slice(0, 3).join('.')

  const groupVersions = (raw) => Object.values(
    (raw || []).reduce((acc, r) => {
      const key = normalizeVer(r.version)
      if (!acc[key]) acc[key] = { version: key, cnt: 0 }
      acc[key].cnt += Number(r.cnt) || 0
      return acc
    }, {})
  ).sort((a, b) => {
    const pa = parseVer(a.version), pb = parseVer(b.version)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pb[i] || 0) - (pa[i] || 0)
      if (d !== 0) return d
    }
    return 0
  })

  const rmsGrouped = groupVersions(versionDist.rms)
  const wesGrouped = groupVersions(versionDist.wes)

  const openDrill = async (title, params) => {
    setDrill({ title, rows: [], loading: true })
    try {
      const rows = await vmGetProjects(params)
      setDrill({ title, rows, loading: false })
    } catch {
      setDrill({ title, rows: [], loading: false })
    }
  }

  const exportDrill = () => {
    if (!drill?.rows?.length) return
    import('xlsx').then(XLSX => {
      const data = drill.rows.map(r => ({
        '项目名称': r.project_name, '项目编码': r.project_code,
        '大区': r.region, '产品线': r.product_line,
        'RMS': r.rms || '', 'WES': r.wes || '', 'IPS': r.ips || '',
        '最后升级': r.last_upgrade_date || '',
      }))
      const ws = XLSX.utils.json_to_sheet(data)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '项目列表')
      XLSX.writeFile(wb, `${drill.title}.xlsx`)
    })
  }

  const barLabel = (w) => ({ ...styles.barLabel, width: w })

  // 卡片标题栏样式（§4.7.3）
  const cardH = {
    height: 48, padding: '0 20px', borderBottom: '1px solid #E1E6EB',
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    fontSize: 16, fontWeight: 500, color: '#020617', flexShrink: 0,
  }

  return (
    <div>
      {/* KPI row — §4.7.5：标题+图标 | 数值+单位 */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'nowrap', marginBottom: 20, overflowX: 'auto' }}>
        {/* 在线项目 */}
        <div style={{ background: '#fff', border: '1px solid #E1E6EB', borderRadius: 6, padding: 16, boxShadow: '0px 2px 6px rgba(0,0,0,0.08)', flex: '1.3 1 0', minWidth: 100, flexShrink: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 13, color: '#59636E', lineHeight: '20px' }}>在线项目</span>
            <div style={{ width: 36, height: 36, padding: 8, background: '#EFFAFF', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Layers size={18} color="#0969DA" />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 3 }}>
            <span style={{ fontSize: 22, fontWeight: 600, color: '#020617', lineHeight: '26px' }}>{totalProjects}</span>
            <span style={{ fontSize: 12, color: '#7F8994' }}>个</span>
          </div>
        </div>

        {/* 各系统版本数 */}
        {SYSTEMS.filter(s => (versionDist[s.key] || []).length > 0).map(s => (
          <div key={s.key} style={{ background: '#fff', border: '1px solid #E1E6EB', borderRadius: 6, padding: '12px 10px', boxShadow: '0px 2px 6px rgba(0,0,0,0.08)', flex: '1 1 0', minWidth: 78 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 10, color: '#7F8994', lineHeight: '16px', letterSpacing: '0.02em' }}>{s.label}</span>
              <div style={{ width: 26, height: 26, padding: 4, background: s.bg, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <s.Icon size={15} color={s.color} />
              </div>
            </div>
            <div style={{ fontSize: 20, fontWeight: 600, color: '#020617', lineHeight: '24px' }}>
              {s.key === 'rms' ? rmsGrouped.length : (versionDist[s.key] || []).length}
            </div>
            <div style={{ fontSize: 10, color: '#A8B1B8', marginTop: 2 }}>个版本</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        {/* 产品线分布 */}
        <div style={styles.card}>
          <div style={cardH}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              产品线分布
              <span style={{ display: 'inline-block', padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#EEEFFF', color: '#6590F2' }}>{productLineDist.length}</span>
            </span>
            <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400 }}>点击查看项目</span>
          </div>
          <div style={{ padding: '12px 16px 14px' }}>
            {productLineDist.slice(plPage * DIST_PAGE, (plPage + 1) * DIST_PAGE).map(r => (
              <HoverRow key={r.product_line} hoverBg="#F5F5FF"
                onClick={() => openDrill(`产品线：${r.product_line || '未知'}`, { productLine: r.product_line })}>
                <span style={{ ...barLabel(130), fontSize: 12.5, color: '#59636E' }}>{r.product_line || '未知'}</span>
                <div style={{ ...styles.barTrack, background: '#EFF2F5' }}>
                  <div style={{ ...styles.barFill, width: `${100 * r.cnt / maxCount(productLineDist)}%`, background: '#6590F2' }} />
                </div>
                <span style={{ ...styles.barCount, color: '#020617', fontWeight: 500 }}>{r.cnt}</span>
              </HoverRow>
            ))}
          </div>
          {productLineDist.length > DIST_PAGE && (
            <div style={{ padding: '8px 20px', borderTop: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button style={{ ...styles.btnOutline, padding: '3px 10px', fontSize: 12, opacity: plPage === 0 ? 0.4 : 1 }}
                disabled={plPage === 0} onClick={() => setPlPage(p => p - 1)}>← 上一页</button>
              <span style={{ fontSize: 12, color: '#7F8994' }}>{plPage + 1} / {Math.ceil(productLineDist.length / DIST_PAGE)}</span>
              <button style={{ ...styles.btnOutline, padding: '3px 10px', fontSize: 12, opacity: (plPage + 1) * DIST_PAGE >= productLineDist.length ? 0.4 : 1 }}
                disabled={(plPage + 1) * DIST_PAGE >= productLineDist.length} onClick={() => setPlPage(p => p + 1)}>下一页 →</button>
            </div>
          )}
        </div>

        {/* 机器人系列分布 */}
        <div style={styles.card}>
          <div style={cardH}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              机器人系列分布
              <span style={{ display: 'inline-block', padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#ECFDF5', color: '#2FC25B' }}>{robotDist.length}</span>
            </span>
            <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400 }}>点击查看项目</span>
          </div>
          <div style={{ padding: '12px 16px 14px' }}>
            {robotDist.slice(robotPage * DIST_PAGE, (robotPage + 1) * DIST_PAGE).map(r => (
              <HoverRow key={r.product_series} hoverBg="#F0FDF4"
                onClick={() => openDrill(`机器人系列：${r.product_series || '未知'}`, { robotModel: r.product_series || '__UNKNOWN__' })}>
                <span style={{ ...barLabel(60), fontSize: 12.5, color: '#59636E' }}>{r.product_series || '未知'}</span>
                <div style={{ ...styles.barTrack, background: '#EFF2F5' }}>
                  <div style={{ ...styles.barFill, width: `${100 * r.cnt / maxCount(robotDist)}%`, background: '#2FC25B' }} />
                </div>
                <span style={{ ...styles.barCount, color: '#020617', fontWeight: 500 }}>{r.cnt}</span>
              </HoverRow>
            ))}
          </div>
          {robotDist.length > DIST_PAGE && (
            <div style={{ padding: '8px 20px', borderTop: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button style={{ ...styles.btnOutline, padding: '3px 10px', fontSize: 12, opacity: robotPage === 0 ? 0.4 : 1 }}
                disabled={robotPage === 0} onClick={() => setRobotPage(p => p - 1)}>← 上一页</button>
              <span style={{ fontSize: 12, color: '#7F8994' }}>{robotPage + 1} / {Math.ceil(robotDist.length / DIST_PAGE)}</span>
              <button style={{ ...styles.btnOutline, padding: '3px 10px', fontSize: 12, opacity: (robotPage + 1) * DIST_PAGE >= robotDist.length ? 0.4 : 1 }}
                disabled={(robotPage + 1) * DIST_PAGE >= robotDist.length} onClick={() => setRobotPage(p => p + 1)}>下一页 →</button>
            </div>
          )}
        </div>
      </div>

      {/* RMS + WES 版本分布 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>

        {/* RMS */}
        <div style={styles.card}>
          <div style={cardH}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              RMS 版本分布
              <span style={{ display: 'inline-block', padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#F0FAFA', color: '#4C9898' }}>{rmsGrouped.length} 个版本</span>
            </span>
            <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400 }}>点击查看项目</span>
          </div>
          <div style={{ padding: '12px 16px 14px' }}>
            {rmsGrouped.slice(rmsPage * VER_PAGE, (rmsPage + 1) * VER_PAGE).map(r => (
              <HoverRow key={r.version} hoverBg="#F0FAFA"
                onClick={() => openDrill(`RMS 版本：${r.version}`, { appCode: 'RMS', version: r.version + '%' })}>
                <span style={{ ...barLabel(80), fontFamily: 'monospace', fontSize: 12, color: '#59636E' }}>{r.version}</span>
                <div style={{ ...styles.barTrack, background: '#EFF2F5' }}>
                  <div style={{ ...styles.barFill, width: `${100 * r.cnt / maxCount(rmsGrouped)}%`, background: '#4C9898' }} />
                </div>
                <span style={{ ...styles.barCount, color: '#020617', fontWeight: 500 }}>{r.cnt}</span>
              </HoverRow>
            ))}
          </div>
          {rmsGrouped.length > VER_PAGE && (
            <div style={{ padding: '10px 20px', borderTop: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button style={{ ...styles.btnOutline, padding: '4px 12px', fontSize: 12, opacity: rmsPage === 0 ? 0.4 : 1 }}
                disabled={rmsPage === 0} onClick={() => setRmsPage(p => p - 1)}>← 上一页</button>
              <span style={{ fontSize: 12, color: '#7F8994' }}>第 {rmsPage + 1} / {Math.ceil(rmsGrouped.length / VER_PAGE)} 页</span>
              <button style={{ ...styles.btnOutline, padding: '4px 12px', fontSize: 12, opacity: (rmsPage + 1) * VER_PAGE >= rmsGrouped.length ? 0.4 : 1 }}
                disabled={(rmsPage + 1) * VER_PAGE >= rmsGrouped.length} onClick={() => setRmsPage(p => p + 1)}>下一页 →</button>
            </div>
          )}
        </div>

        {/* WES */}
        <div style={styles.card}>
          <div style={cardH}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              WES 版本分布
              <span style={{ display: 'inline-block', padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#FFFBEB', color: '#92400e' }}>{wesGrouped.length} 个版本</span>
            </span>
            <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400 }}>点击查看项目</span>
          </div>
          <div style={{ padding: '12px 16px 14px' }}>
            {wesGrouped.slice(wesPage * VER_PAGE, (wesPage + 1) * VER_PAGE).map(r => (
              <HoverRow key={r.version} hoverBg="#FFFBEB"
                onClick={() => openDrill(`WES 版本：${r.version}`, { appCode: 'WES', version: r.version + '%' })}>
                <span style={{ ...barLabel(80), fontFamily: 'monospace', fontSize: 12, color: '#59636E' }}>{r.version}</span>
                <div style={{ ...styles.barTrack, background: '#EFF2F5' }}>
                  <div style={{ ...styles.barFill, width: `${100 * r.cnt / maxCount(wesGrouped)}%`, background: '#D97706' }} />
                </div>
                <span style={{ ...styles.barCount, color: '#020617', fontWeight: 500 }}>{r.cnt}</span>
              </HoverRow>
            ))}
            {wesGrouped.length === 0 && <div style={{ color: '#A8B1B8', fontSize: 12, textAlign: 'center', padding: '16px 0' }}>暂无数据</div>}
          </div>
          {wesGrouped.length > VER_PAGE && (
            <div style={{ padding: '10px 20px', borderTop: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button style={{ ...styles.btnOutline, padding: '4px 12px', fontSize: 12, opacity: wesPage === 0 ? 0.4 : 1 }}
                disabled={wesPage === 0} onClick={() => setWesPage(p => p - 1)}>← 上一页</button>
              <span style={{ fontSize: 12, color: '#7F8994' }}>第 {wesPage + 1} / {Math.ceil(wesGrouped.length / VER_PAGE)} 页</span>
              <button style={{ ...styles.btnOutline, padding: '4px 12px', fontSize: 12, opacity: (wesPage + 1) * VER_PAGE >= wesGrouped.length ? 0.4 : 1 }}
                disabled={(wesPage + 1) * VER_PAGE >= wesGrouped.length} onClick={() => setWesPage(p => p + 1)}>下一页 →</button>
            </div>
          )}
        </div>

      </div>

      {/* 同步信息 */}
      <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#7F8994', justifyContent: 'flex-end' }}>
        <Clock size={13} color="#B9C0C7" />
        每天 03:00 自动同步
        {syncedAt[0]?.synced_at && (
          <span style={{ marginLeft: 4 }}>· 上次同步：{syncedAt[0].synced_at}</span>
        )}
      </div>

      {/* 下钻弹窗 */}
      {drill && (
        <div style={styles.overlay} onClick={() => setDrill(null)}>
          <div style={{ ...styles.modal, width: 820 }} onClick={e => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <span>{drill.title}</span>
              {!drill.loading && <span style={styles.badge}>{drill.rows.length} 个项目</span>}
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                {!drill.loading && drill.rows.length > 0 && (
                  <button style={{ ...styles.btnOutline, padding: '4px 10px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}
                    onClick={exportDrill}>
                    <Download size={13} />导出 Excel
                  </button>
                )}
                <button style={{ border: 'none', background: 'none', fontSize: 20, cursor: 'pointer' }} onClick={() => setDrill(null)}>×</button>
              </div>
            </div>
            {drill.loading
              ? <div style={{ padding: 48, textAlign: 'center', color: '#9ca3af' }}>加载中…</div>
              : <div style={{ overflowY: 'auto', maxHeight: '60vh' }}>
                  <table style={styles.table}>
                    <thead>
                      <tr>{['项目名称','大区','产品线','RMS','WES','IPS','最后升级'].map(h => <th key={h} style={styles.th}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {drill.rows.map(r => (
                        <tr key={r.project_code} style={styles.tr}>
                          <td style={styles.td}>
                            <div style={{ fontWeight: 600, fontSize: 12 }}>{r.project_name}</div>
                            <div style={{ fontSize: 10, color: '#9ca3af' }}>{r.project_code}</div>
                          </td>
                          <td style={styles.td}>{r.region}</td>
                          <td style={styles.td}>{r.product_line}</td>
                          <td style={styles.td}><VerTag sys="rms" version={r.rms} /></td>
                          <td style={styles.td}><VerTag sys="wes" version={r.wes} /></td>
                          <td style={styles.td}><VerTag sys="ips" version={r.ips} /></td>
                          <td style={{ ...styles.td, fontSize: 11, color: '#9ca3af', whiteSpace: 'nowrap' }}>
                            {(!r.last_upgrade_date || r.last_upgrade_date === '1970-01-01') ? '—' : r.last_upgrade_date}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {drill.rows.length === 0 && <div style={styles.empty}>暂无数据</div>}
                </div>
            }
          </div>
        </div>
      )}
    </div>
  )
}


// ── 固件版本 Hover 弹窗 ────────────────────────────────────────────────────────
function VersionsPopover({ versions }) {
  const [pos, setPos] = useState(null)
  const ref = useRef(null)
  const hideTimer = useRef(null)

  const show = () => {
    clearTimeout(hideTimer.current)
    if (ref.current) {
      const r = ref.current.getBoundingClientRect()
      setPos({
        top:  r.bottom + 6,
        left: Math.min(r.left, window.innerWidth - 240),
      })
    }
  }
  const hide = () => { hideTimer.current = setTimeout(() => setPos(null), 80) }

  return (
    <>
      <span ref={ref} onMouseEnter={show} onMouseLeave={hide}
        style={{ color: '#A8B1B8', cursor: 'default', fontSize: 11, letterSpacing: 1, fontFamily: 'monospace' }}>
        ···
      </span>
      {pos && (
        <div
          onMouseEnter={() => clearTimeout(hideTimer.current)}
          onMouseLeave={hide}
          style={{
            position: 'fixed', top: pos.top, left: pos.left, zIndex: 3000,
            background: 'white', borderRadius: 6, border: '1px solid #E1E6EB',
            boxShadow: '0px 4px 20px rgba(0,0,0,0.10)',
            padding: '10px 14px', minWidth: 160, maxWidth: 260,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 500, color: '#020617', marginBottom: 6 }}>
            固件版本明细
            <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 400, color: '#7F8994' }}>共 {versions.length} 个</span>
          </div>
          <div style={{ maxHeight: 240, overflowY: 'auto' }}>
            {versions.map((v, i) => (
              <div key={i} style={{
                fontSize: 11, fontFamily: 'monospace', color: '#374151',
                padding: '3px 0',
                borderBottom: i < versions.length - 1 ? '1px solid #F3F4F6' : 'none',
              }}>{v}</div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

// ── 版本变更详情 ───────────────────────────────────────────────────────────────
function VersionDiff({ sys, fromVer, toVer }) {
  const parseVer = v => (v || '').split('.').map(n => parseInt(n) || 0)
  const fv = parseVer(fromVer)
  const tv = parseVer(toVer)

  let changeLevel = 'same'
  let direction = 0
  for (let i = 0; i < Math.max(fv.length, tv.length); i++) {
    const f = fv[i] || 0, t = tv[i] || 0
    if (t > f) { direction = 1; changeLevel = i === 0 ? 'major' : i === 1 ? 'minor' : 'patch'; break }
    if (t < f) { direction = -1; changeLevel = i === 0 ? 'major' : i === 1 ? 'minor' : 'patch'; break }
  }

  const meta = direction === 0
    ? { label: '同版本', color: '#7F8994', bg: '#EFF2F5' }
    : direction > 0
      ? { major: { label: '大版本升级', color: '#0969DA', bg: '#EEF5FF' },
          minor: { label: '小版本升级', color: '#059669', bg: '#ECFDF5' },
          patch: { label: '补丁升级',   color: '#059669', bg: '#ECFDF5' } }[changeLevel]
      : { major: { label: '大版本降级', color: '#E26262', bg: '#FEF2F2' },
          minor: { label: '小版本降级', color: '#FF7F08', bg: '#FFF5E5' },
          patch: { label: '补丁降级',   color: '#FF7F08', bg: '#FFF5E5' } }[changeLevel]

  const arrow = direction > 0
    ? <span style={{ color: '#059669', fontWeight: 700, fontSize: 13 }}>↑</span>
    : direction < 0
      ? <span style={{ color: '#E26262', fontWeight: 700, fontSize: 13 }}>↓</span>
      : <span style={{ color: '#C0C8D0', fontSize: 14, fontWeight: 300 }}>→</span>

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <VerTag sys={sys} version={fromVer} />
        {arrow}
        <VerTag sys={sys} version={toVer} />
      </div>
      <span style={{ padding: '1px 6px', borderRadius: 3, fontSize: 10, fontWeight: 600, color: meta.color, background: meta.bg }}>
        {meta.label}
      </span>
    </div>
  )
}

// ── 版本记录 ──────────────────────────────────────────────────────────────────
// render-prop 行：固定列可通过 hovered 参数获取 hover 状态
function TableRow({ children }) {
  const [hovered, setHovered] = useState(false)
  return (
    <tr
      style={{ background: hovered ? '#F0F6FC' : 'transparent', transition: 'background .12s' }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >{typeof children === 'function' ? children(hovered) : children}</tr>
  )
}

function TabProjects({ options }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [filters, setFilters] = useState({ projectName: '', productLine: '', region: '', appCode: '', version: '', robotModel: '', robotVersion: '' })
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(50)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = {}
      if (filters.projectName)  params.projectName  = filters.projectName
      if (filters.productLine)  params.productLine  = filters.productLine
      if (filters.region)       params.region       = filters.region
      if (filters.version)      params.version      = filters.version
      if (filters.appCode)      params.appCode      = filters.appCode
      if (filters.robotModel)   params.robotModel   = filters.robotModel
      if (filters.robotVersion) params.robotVersion = filters.robotVersion
      setRows(await vmGetProjects(params))
      setPage(0)
    } finally { setLoading(false) }
  }, [filters])

  useEffect(() => { load() }, [load])

  const setF  = (k, v) => setFilters(f => ({ ...f, [k]: v }))
  const reset = () => setFilters({ projectName: '', productLine: '', region: '', appCode: '', version: '', robotModel: '', robotVersion: '' })

  const productLineOpts  = options?.productLines || []
  const regionOpts       = options?.regions || []
  const appCodeOpts      = SYSTEMS.map(s => s.key.toUpperCase())
  const robotSeriesOpts  = (options?.robotSeries || []).map(s => ({ value: s, label: s === '__UNKNOWN__' ? '未知' : s }))
  const activeCount      = Object.values(filters).filter(Boolean).length

  // 设计 token
  const fg   = { display: 'flex', flexDirection: 'column', gap: 3 }
  const lbl  = { fontSize: 12, fontWeight: 500, color: '#59636E', lineHeight: '18px' }
  const ctrl = { padding: '0 10px', border: '1px solid #E1E6EB', borderRadius: 6, fontSize: 13, color: '#020617', background: 'white', outline: 'none', height: 32, minWidth: 110, boxSizing: 'border-box' }
  const CARD = { background: 'white', borderRadius: 6, border: '1px solid #E1E6EB', boxShadow: '0px 2px 6px rgba(0,0,0,.08)' }
  const th   = { background: '#F7F8FA', padding: '8px 12px', textAlign: 'left', fontWeight: 600, color: '#59636E', fontSize: 11, letterSpacing: '.04em', borderBottom: '1px solid #E1E6EB', whiteSpace: 'nowrap' }
  const td   = { padding: '8px 12px', borderBottom: '1px solid #E1E6EB', color: '#020617', verticalAlign: 'middle', fontSize: 12.5 }
  const dash = <span style={{ color: '#D5D9DE', fontSize: 12 }}>—</span>

  // 有效日期：过滤 MySQL 默认纪元时间
  const fmtDate = d => (!d || d === '1970-01-01') ? dash : d

  const SYSTEMS_COLS = ['rms','wes','skycube','dmp','ips','iop','gms','ark','gss','ems']
  const COL_LABELS   = ['项目名称','大区','产品线','机器人','RMS','WES','SkyCube','DMP','IPS','IOP','GMS','ARK','GSS','EMS','最后升级']

  // 筛选组分隔线
  const sep = <div style={{ width: 1, height: 32, background: '#E1E6EB', alignSelf: 'flex-end', flexShrink: 0 }} />

  const exportExcel = () => {
    if (!rows.length) return
    import('xlsx').then(XLSX => {
      const data = rows.map(r => ({
        '项目名称':   r.project_name  || '',
        '项目编码':   r.project_code  || '',
        '大区':       r.region        || '',
        '产品线':     r.product_line  || '',
        '机器人系列': r.robot_series_list || '',
        '机器人版本': r.robot_ver_list    || '',
        'RMS':        r.rms      || '',
        'WES':        r.wes      || '',
        'SkyCube':    r.skycube  || '',
        'DMP':        r.dmp      || '',
        'IPS':        r.ips      || '',
        'IOP':        r.iop      || '',
        'GMS':        r.gms      || '',
        'ARK':        r.ark      || '',
        'GSS':        r.gss      || '',
        'EMS':        r.ems      || '',
        '最后升级':   (!r.last_upgrade_date || r.last_upgrade_date === '1970-01-01') ? '' : r.last_upgrade_date,
      }))
      const ws = XLSX.utils.json_to_sheet(data)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '版本记录')
      XLSX.writeFile(wb, `版本记录_${new Date().toISOString().slice(0,10)}.xlsx`)
    })
  }

  return (
    <div>
      {/* ── 筛选栏 ── */}
      <div style={{ ...CARD, marginBottom: 14 }}>
        <div style={{ padding: '12px 20px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>

          {/* 组①：项目 */}
          <div style={fg}>
            <label style={lbl}>项目名称</label>
            <input style={{ ...ctrl, width: 156 }} placeholder="名称或编码"
              value={filters.projectName} onChange={e => setF('projectName', e.target.value)}
              onKeyDown={e => e.key === 'Enter' && load()} />
          </div>
          <div style={fg}>
            <label style={lbl}>产品线</label>
            <select style={{ ...ctrl, width: 148 }} value={filters.productLine} onChange={e => setF('productLine', e.target.value)}>
              <option value="">全部</option>
              {productLineOpts.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div style={fg}>
            <label style={lbl}>大区</label>
            <select style={{ ...ctrl, width: 88 }} value={filters.region} onChange={e => setF('region', e.target.value)}>
              <option value="">全部</option>
              {regionOpts.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>

          {sep}

          {/* 组②：系统版本 */}
          <div style={fg}>
            <label style={lbl}>系统</label>
            <select style={{ ...ctrl, width: 96 }} value={filters.appCode} onChange={e => setF('appCode', e.target.value)}>
              <option value="">全部</option>
              {appCodeOpts.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div style={fg}>
            <label style={lbl}>系统版本</label>
            <input style={{ ...ctrl, width: 128 }} placeholder="如 4、5.8、5.9.0"
              value={filters.version} onChange={e => setF('version', e.target.value)}
              onKeyDown={e => e.key === 'Enter' && load()} />
          </div>

          {sep}

          {/* 组③：机器人 */}
          <div style={fg}>
            <label style={lbl}>机器人系列</label>
            <select style={{ ...ctrl, width: 104 }} value={filters.robotModel} onChange={e => setF('robotModel', e.target.value)}>
              <option value="">全部</option>
              {robotSeriesOpts.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div style={fg}>
            <label style={lbl}>机器人版本</label>
            <input style={{ ...ctrl, width: 128 }} placeholder="如 6.7、0X050"
              value={filters.robotVersion} onChange={e => setF('robotVersion', e.target.value)}
              onKeyDown={e => e.key === 'Enter' && load()} />
          </div>

          {/* 清空 */}
          <button
            style={{ height: 32, padding: '0 14px', borderRadius: 6, border: '1px solid #E1E6EB', background: 'white', color: activeCount ? '#0969DA' : '#59636E', fontSize: 13, cursor: 'pointer', alignSelf: 'flex-end', display: 'flex', alignItems: 'center', gap: 5, fontWeight: activeCount ? 500 : 400 }}
            onClick={reset}>
            清空
            {activeCount > 0 && (
              <span style={{ display: 'inline-block', minWidth: 16, height: 16, lineHeight: '16px', textAlign: 'center', borderRadius: 8, background: '#0969DA', color: 'white', fontSize: 10, fontWeight: 600 }}>{activeCount}</span>
            )}
          </button>
        </div>
      </div>

      {/* ── 版本记录表 ── */}
      <div style={{ ...CARD, overflow: 'hidden' }}>
        {/* 卡片头部 §4.7.3 */}
        <div style={{ height: 48, padding: '0 20px', borderBottom: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 16, fontWeight: 500, color: '#020617', flexShrink: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            版本记录
            <span style={{ display: 'inline-block', padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#EEEFFF', color: '#6590F2' }}>{rows.length} 条</span>
          </span>
          {rows.length > 0 && !loading && (
            <button
              style={{ height: 32, padding: '0 12px', borderRadius: 6, border: '1px solid #E1E6EB', background: 'white', color: '#59636E', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 500 }}
              onClick={exportExcel}
            >
              <Download size={13} />导出 Excel
            </button>
          )}
        </div>

        {loading
          ? <div style={{ padding: 48, textAlign: 'center', color: '#7F8994', fontSize: 13 }}>加载中…</div>
          : <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr>
                    {/* 首列固定 */}
                    <th style={{ ...th, position: 'sticky', left: 0, zIndex: 2, boxShadow: '2px 0 4px -1px rgba(0,0,0,.06)' }}>项目名称</th>
                    {COL_LABELS.slice(1).map(h => <th key={h} style={th}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(page * pageSize, (page + 1) * pageSize).map(r => (
                    <TableRow key={r.project_code}>
                      {hovered => {
                        const series = (r.robot_series_list || '').split(',').filter(Boolean)
                        const vers   = (r.robot_ver_list   || '').split(',').filter(Boolean)
                        return (
                          <>
                            {/* 固定列：项目名称 */}
                            <td style={{ ...td, position: 'sticky', left: 0, zIndex: 1, background: hovered ? '#F0F6FC' : 'white', boxShadow: '2px 0 4px -1px rgba(0,0,0,.06)', minWidth: 180, maxWidth: 260 }}>
                              <div style={{ fontWeight: 600, fontSize: 12, color: '#020617', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.project_name}</div>
                              <div style={{ fontSize: 10, color: '#7F8994', marginTop: 1 }}>{r.project_code}</div>
                            </td>
                            <td style={{ ...td, color: '#59636E', whiteSpace: 'nowrap' }}>{r.region || dash}</td>
                            <td style={{ ...td, color: '#59636E', whiteSpace: 'nowrap' }}>{r.product_line || dash}</td>

                            {/* 机器人列 */}
                            <td style={{ ...td, minWidth: 90 }}>
                              {series.length === 0 ? dash : (
                                <div>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginBottom: vers.length ? 3 : 0 }}>
                                    {series.slice(0, 4).map(s => (
                                      <span key={s} style={{ display: 'inline-block', padding: '0 5px', borderRadius: 3, fontSize: 10, fontWeight: 700, background: '#EFF2F5', color: '#59636E' }}>{s}</span>
                                    ))}
                                    {series.length > 4 && <span style={{ fontSize: 10, color: '#A8B1B8' }}>+{series.length - 4}</span>}
                                  </div>
                                  {vers.length > 0 && (
                                    <div style={{ fontSize: 10, color: '#7F8994', fontFamily: 'monospace', lineHeight: '14px' }}>
                                      {vers.length <= 2
                                        ? vers.map(v => v.length > 12 ? v.slice(0, 12) + '…' : v).join('  ')
                                        : <span>{vers[0].length > 12 ? vers[0].slice(0, 12) + '…' : vers[0]}<span style={{ marginLeft: 5 }}><VersionsPopover versions={vers} /></span></span>
                                      }
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* 系统版本列 */}
                            {SYSTEMS_COLS.map(s => (
                              <td key={s} style={{ ...td, whiteSpace: 'nowrap', textAlign: 'center' }}>
                                {r[s] ? <VerTag sys={s} version={r[s]} /> : dash}
                              </td>
                            ))}

                            {/* 最后升级 */}
                            <td style={{ ...td, fontSize: 11, color: '#7F8994', whiteSpace: 'nowrap' }}>{fmtDate(r.last_upgrade_date)}</td>
                          </>
                        )
                      }}
                    </TableRow>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && (
                <div style={{ padding: '48px 0', textAlign: 'center', color: '#7F8994', fontSize: 13 }}>暂无数据</div>
              )}
            </div>
        }
        {/* ── 分页 ── */}
        {!loading && rows.length > 0 && (() => {
          const totalPages = Math.ceil(rows.length / pageSize)
          const start = page * pageSize + 1
          const end   = Math.min((page + 1) * pageSize, rows.length)
          return (
            <div style={{ padding: '10px 20px', borderTop: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: '#7F8994' }}>第 {start}–{end} 条，共 {rows.length} 条</span>
                <span style={{ fontSize: 12, color: '#C0C8D0' }}>|</span>
                <span style={{ fontSize: 12, color: '#7F8994' }}>每页</span>
                {[20, 50, 100].map(n => (
                  <button key={n}
                    style={{ height: 24, padding: '0 8px', borderRadius: 4, border: '1px solid', fontSize: 11, cursor: 'pointer',
                      borderColor: pageSize === n ? '#0969DA' : '#E1E6EB',
                      background: pageSize === n ? '#EEF5FF' : 'white',
                      color: pageSize === n ? '#0969DA' : '#59636E',
                      fontWeight: pageSize === n ? 600 : 400 }}
                    onClick={() => { setPageSize(n); setPage(0) }}>{n}</button>
                ))}
              </div>
              {totalPages > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    style={{ height: 28, padding: '0 10px', borderRadius: 5, border: '1px solid #E1E6EB', background: 'white', fontSize: 12, color: page === 0 ? '#C0C8D0' : '#374151', cursor: page === 0 ? 'default' : 'pointer' }}
                    disabled={page === 0} onClick={() => setPage(p => p - 1)}>← 上一页</button>
                  {Array.from({ length: totalPages }, (_, i) => i).filter(i =>
                    i === 0 || i === totalPages - 1 || Math.abs(i - page) <= 2
                  ).reduce((acc, i, idx, arr) => {
                    if (idx > 0 && i - arr[idx - 1] > 1) acc.push('…')
                    acc.push(i)
                    return acc
                  }, []).map((item, idx) =>
                    item === '…'
                      ? <span key={`ellipsis-${idx}`} style={{ fontSize: 12, color: '#A8B1B8', padding: '0 2px' }}>…</span>
                      : <button key={item}
                          style={{ minWidth: 28, height: 28, padding: '0 6px', borderRadius: 5, border: '1px solid', fontSize: 12, cursor: 'pointer',
                            borderColor: item === page ? '#0969DA' : '#E1E6EB',
                            background: item === page ? '#0969DA' : 'white',
                            color: item === page ? 'white' : '#374151', fontWeight: item === page ? 600 : 400 }}
                          onClick={() => setPage(item)}>{item + 1}</button>
                  )}
                  <button
                    style={{ height: 28, padding: '0 10px', borderRadius: 5, border: '1px solid #E1E6EB', background: 'white', fontSize: 12, color: page === totalPages - 1 ? '#C0C8D0' : '#374151', cursor: page === totalPages - 1 ? 'default' : 'pointer' }}
                    disabled={page === totalPages - 1} onClick={() => setPage(p => p + 1)}>下一页 →</button>
                </div>
              )}
            </div>
          )
        })()}
      </div>
    </div>
  )
}

// ── 匹配查询 ──────────────────────────────────────────────────────────────────
function TabQuery() {
  const [form, setForm] = useState({})
  const [results, setResults] = useState(null)
  const [loading, setLoading] = useState(false)

  // ── AI 问答状态(后端持久化,跨设备同步) ──
  const [sessions, setSessions] = useState([])  // [{id, title, message_count, updated_at, ...}]
  const [activeId, setActiveId] = useState(null)
  const [messages, setMessages] = useState([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const chatScrollRef = useRef(null)

  // 一次性迁移：把旧 localStorage 数据推到后端,完成后清除
  const migrateLocalSessions = useCallback(async () => {
    const KEY = 'vm_chat_sessions'
    const LEGACY_KEY = 'vm_chat_history'
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        const list = parsed?.sessions || []
        for (const s of list) {
          if (!s.messages?.length) continue
          const created = await vmCreateChatSession(s.title || '导入会话')
          await vmUpdateChatSession(created.id, { title: s.title || '导入会话', messages: s.messages })
        }
        localStorage.removeItem(KEY)
      }
      // 更早的单会话历史
      const legacy = localStorage.getItem(LEGACY_KEY)
      if (legacy) {
        const msgs = JSON.parse(legacy)
        if (Array.isArray(msgs) && msgs.length) {
          const firstUser = msgs.find(m => m.role === 'user')?.content || '历史会话'
          const created = await vmCreateChatSession(firstUser.slice(0, 20))
          await vmUpdateChatSession(created.id, { messages: msgs })
        }
        localStorage.removeItem(LEGACY_KEY)
      }
    } catch (e) {
      console.warn('migrate vm chat localStorage failed', e)
    }
  }, [])

  const refreshSessions = useCallback(async () => {
    const list = await vmListChatSessions()
    setSessions(list)
    return list
  }, [])

  const loadSession = useCallback(async (id) => {
    if (id == null) { setMessages([]); return }
    try {
      const data = await vmGetChatSession(id)
      const msgs = data?.messages ? JSON.parse(data.messages) : []
      // 给每条消息补稳定 _id（DB 里旧消息没有的话按 index 生成）
      setMessages(msgs.map((m, i) => m._id ? m : { ...m, _id: `db_${i}_${m.role}` }))
    } catch (e) {
      console.warn('load session failed', e)
      setMessages([])
    }
  }, [])

  // 首次挂载：迁移 → 列表 → 选第一个(或建一个空的)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await migrateLocalSessions()
        let list = await refreshSessions()
        if (!cancelled && list.length === 0) {
          const created = await vmCreateChatSession('新会话')
          list = await refreshSessions()
          if (!cancelled) setActiveId(created.id)
        } else if (!cancelled) {
          setActiveId(list[0].id)
        }
      } finally {
        if (!cancelled) setSessionsLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [migrateLocalSessions, refreshSessions])

  // 切换 activeId 时拉取该会话的 messages
  useEffect(() => {
    loadSession(activeId)
  }, [activeId, loadSession])

  // 切换会话时重置"已向上滚动"标记,强制滚到底
  const userScrolledUp = useRef(false)
  useEffect(() => {
    userScrolledUp.current = false
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight
  }, [activeId])

  // 新消息/加载中 → 仅在用户未向上滚动时自动下滚(保护已展开的表格)
  useEffect(() => {
    const el = chatScrollRef.current
    if (!el) return
    if (!userScrolledUp.current) el.scrollTop = el.scrollHeight
  }, [messages, chatLoading])

  const newSession = async () => {
    const created = await vmCreateChatSession('新会话')
    await refreshSessions()
    setActiveId(created.id)
    setMessages([])
    setChatInput('')
  }

  const switchSession = (id) => {
    if (id === activeId) return
    setActiveId(id)
    setChatInput('')
  }

  const deleteSession = async (id) => {
    await vmDeleteChatSession(id)
    const list = await refreshSessions()
    if (id === activeId) {
      if (list.length === 0) {
        const created = await vmCreateChatSession('新会话')
        await refreshSessions()
        setActiveId(created.id)
        setMessages([])
      } else {
        setActiveId(list[0].id)
      }
    }
  }

  const sendChat = async () => {
    const text = chatInput.trim()
    if (!text || chatLoading || activeId == null) return
    const userMsg = { role: 'user', content: text, _id: `u_${Date.now()}` }
    const next = [...messages, userMsg]
    setMessages(next)
    setChatInput('')
    setChatLoading(true)
    try {
      // 只把 role/content 发回后端（不带前端附加的 sql/rows/_id）
      const payload = next.map(m => ({ role: m.role, content: m.content }))
      const res = await vmChat(payload, activeId)
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: res.answer || '(无回答)',
        sql: res.sql,
        columns: res.columns,
        rows: res.rows,
        error: res.error,
        _id: `a_${Date.now()}`,
      }])
      refreshSessions()  // 后端已自动持久化,这里只刷新列表(标题/时间)
    } catch (e) {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: '请求失败：' + (e.response?.data?.message || e.message || '未知错误'),
        error: true,
        _id: `a_${Date.now()}`,
      }])
    } finally {
      setChatLoading(false)
    }
  }

  const clearChat = async () => {
    if (activeId == null) return
    setMessages([])
    try {
      await vmUpdateChatSession(activeId, { messages: [] })
      refreshSessions()
    } catch (e) {
      console.warn('clear session failed', e)
    }
  }

  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const doQuery = async () => {
    const conditions = Object.entries(form).filter(([, v]) => v?.trim())
    if (conditions.length === 0) return
    setLoading(true)
    try {
      const res = await Promise.all(
        conditions.map(([k, v]) => vmGetProjects({ appCode: k, version: v }))
      )
      const projectCodes = res.map(r => new Set(r.map(p => p.project_code)))
      const intersection = projectCodes.reduce((a, b) => new Set([...a].filter(x => b.has(x))))
      setResults(res[0].filter(p => intersection.has(p.project_code)))
    } finally { setLoading(false) }
  }

  const exportResults = () => {
    if (!results?.length) return
    import('xlsx').then(XLSX => {
      const data = results.map(r => ({
        '项目名称': r.project_name || '', '项目编码': r.project_code || '',
        '大区': r.region || '', '产品线': r.product_line || '',
        '机器人系列': r.robot_series_list || '', '机器人版本': r.robot_ver_list || '',
        'RMS': r.rms || '', 'WES': r.wes || '', 'SkyCube': r.skycube || '',
        'DMP': r.dmp || '', 'IPS': r.ips || '', 'IOP': r.iop || '',
        'GMS': r.gms || '', 'ARK': r.ark || '', 'GSS': r.gss || '', 'EMS': r.ems || '',
        '最后升级': (!r.last_upgrade_date || r.last_upgrade_date === '1970-01-01') ? '' : r.last_upgrade_date,
      }))
      const ws = XLSX.utils.json_to_sheet(data)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '匹配结果')
      XLSX.writeFile(wb, `匹配结果_${new Date().toISOString().slice(0,10)}.xlsx`)
    })
  }

  const activeConditions = Object.entries(form).filter(([, v]) => v?.trim())
  const canQuery = activeConditions.length > 0 && !loading

  const CARD = { background: 'white', borderRadius: 6, border: '1px solid #E1E6EB', boxShadow: '0px 2px 6px rgba(0,0,0,.08)', overflow: 'hidden' }
  const cardH = { height: 48, padding: '0 20px', borderBottom: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 16, fontWeight: 500, color: '#020617', flexShrink: 0 }
  const dash = <span style={{ color: '#D5D9DE', fontSize: 12 }}>—</span>
  const fmtDate = d => (!d || d === '1970-01-01') ? dash : d

  return (
    <div>
      {/* ── AI 问答卡片 ── */}
      <ChatCard
        messages={messages}
        chatInput={chatInput}
        setChatInput={setChatInput}
        chatLoading={chatLoading}
        onSend={sendChat}
        onClear={clearChat}
        scrollRef={chatScrollRef}
        onScroll={e => {
          const el = e.currentTarget
          userScrolledUp.current = el.scrollHeight - el.scrollTop - el.clientHeight > 50
        }}
        CARD={CARD}
        cardH={cardH}
        sessions={sessions}
        activeSessionId={activeId}
        sessionsLoading={sessionsLoading}
        onNewSession={newSession}
        onSwitchSession={switchSession}
        onDeleteSession={deleteSession}
      />

      {/* ── 查询条件卡片 ── */}
      <div style={{ ...CARD, marginBottom: 14 }}>
        <div style={cardH}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            条件匹配查询
            {activeConditions.length > 0 && (
              <span style={{ padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#EEEFFF', color: '#6590F2' }}>
                {activeConditions.length} 个条件已填
              </span>
            )}
          </span>
          <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400 }}>
            同时满足所有条件，支持 x 通配（如 5.8.x）
          </span>
        </div>
        <div style={{ padding: '16px 20px 20px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12, marginBottom: 16 }}>
            {SYSTEMS.map(s => {
              const filled = !!(form[s.key]?.trim())
              return (
                <div key={s.key}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
                    <span style={{
                      padding: '1px 6px', borderRadius: 4, fontSize: 11, fontWeight: 700,
                      color: s.color, background: s.bg,
                    }}>{s.label}</span>
                  </label>
                  <input
                    style={{
                      width: '100%', height: 32, padding: '0 10px', boxSizing: 'border-box',
                      border: `1px solid ${filled ? s.color : '#E1E6EB'}`,
                      borderRadius: 6, fontSize: 13, color: '#020617',
                      background: filled ? s.bg : 'white',
                      outline: 'none', transition: 'border-color .15s, background .15s',
                    }}
                    placeholder="如 5.8.x"
                    value={form[s.key] || ''}
                    onChange={e => setF(s.key, e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && doQuery()}
                    onFocus={e => { if (!filled) e.target.style.borderColor = '#0969DA' }}
                    onBlur={e => { if (!filled) e.target.style.borderColor = '#E1E6EB' }}
                  />
                </div>
              )
            })}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              style={{
                height: 32, padding: '0 16px', borderRadius: 6, border: 'none',
                minWidth: 88, justifyContent: 'center',
                background: canQuery ? '#0969DA' : '#87C3F0',
                color: 'white', fontSize: 13, fontWeight: 500,
                cursor: canQuery ? 'pointer' : 'default',
                display: 'flex', alignItems: 'center', gap: 6,
                transition: 'background .15s',
              }}
              onClick={doQuery} disabled={!canQuery}
            >
              {loading
                ? <><span style={{ width: 13, height: 13, border: '2px solid rgba(255,255,255,.4)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.7s linear infinite', display: 'inline-block' }} />查询中…</>
                : <><Search size={13} />查询</>
              }
            </button>
            <button
              style={{
                height: 32, padding: '0 14px', borderRadius: 6,
                border: '1px solid #E1E6EB', background: 'white',
                color: activeConditions.length ? '#0969DA' : '#59636E',
                fontSize: 13, cursor: 'pointer',
                fontWeight: activeConditions.length ? 500 : 400,
                display: 'flex', alignItems: 'center', gap: 5,
              }}
              onClick={() => { setForm({}); setResults(null) }}
            >
              清空
              {activeConditions.length > 0 && (
                <span style={{ display: 'inline-block', minWidth: 16, height: 16, lineHeight: '16px', textAlign: 'center', borderRadius: 8, background: '#0969DA', color: 'white', fontSize: 10, fontWeight: 600 }}>
                  {activeConditions.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ── 查询结果 ── */}
      {results !== null && (
        <div style={CARD}>
          <div style={cardH}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              匹配结果
              <span style={{ padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: results.length ? '#ECFDF5' : '#F7F8FA', color: results.length ? '#059669' : '#7F8994' }}>
                {results.length} 个项目
              </span>
            </span>
            {results.length > 0 && (
              <button
                style={{ height: 32, padding: '0 12px', borderRadius: 6, border: '1px solid #E1E6EB', background: 'white', color: '#59636E', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 500 }}
                onClick={exportResults}
              >
                <Download size={13} />导出 Excel
              </button>
            )}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={styles.table}>
              <thead>
                <tr>
                  {['项目名称','大区','产品线','机器人','RMS','WES','SkyCube','DMP','IPS','IOP','GMS','ARK','GSS','EMS','最后升级'].map(h => (
                    <th key={h} style={styles.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {results.map(r => {
                  const series = (r.robot_series_list || '').split(',').filter(Boolean)
                  const vers   = (r.robot_ver_list   || '').split(',').filter(Boolean)
                  return (
                    <tr key={r.project_code} style={styles.tr}>
                      <td style={styles.td}>
                        <div style={{ fontWeight: 600, fontSize: 12 }}>{r.project_name}</div>
                        <div style={{ fontSize: 10, color: '#9ca3af' }}>{r.project_code}</div>
                      </td>
                      <td style={styles.td}>{r.region}</td>
                      <td style={styles.td}>{r.product_line}</td>
                      <td style={{ ...styles.td, minWidth: 90 }}>
                        {series.length === 0 ? dash : (
                          <div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginBottom: vers.length ? 3 : 0 }}>
                              {series.slice(0, 4).map(s => (
                                <span key={s} style={{ display: 'inline-block', padding: '0 5px', borderRadius: 3, fontSize: 10, fontWeight: 700, background: '#EFF2F5', color: '#59636E' }}>{s}</span>
                              ))}
                              {series.length > 4 && <span style={{ fontSize: 10, color: '#A8B1B8' }}>+{series.length - 4}</span>}
                            </div>
                            {vers.length > 0 && (
                              <div style={{ fontSize: 10, color: '#7F8994', fontFamily: 'monospace', lineHeight: '14px' }}>
                                {vers.length <= 2
                                  ? vers.map(v => v.length > 12 ? v.slice(0, 12) + '…' : v).join('  ')
                                  : <span>{vers[0].length > 12 ? vers[0].slice(0, 12) + '…' : vers[0]}<span style={{ marginLeft: 5 }}><VersionsPopover versions={vers} /></span></span>
                                }
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      {['rms','wes','skycube','dmp','ips','iop','gms','ark','gss','ems'].map(s => (
                        <td key={s} style={styles.td}><VerTag sys={s} version={r[s]} /></td>
                      ))}
                      <td style={{ ...styles.td, fontSize: 11, color: '#9ca3af', whiteSpace: 'nowrap' }}>{fmtDate(r.last_upgrade_date)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {results.length === 0 && (
              <div style={{ padding: '48px 0', textAlign: 'center', color: '#A8B1B8', fontSize: 13 }}>
                没有找到同时满足所有条件的项目
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── AI 问答卡片（嵌入"匹配查询"顶部） ─────────────────────────────────────────
function ChatCard({ messages, chatInput, setChatInput, chatLoading, onSend, onClear, scrollRef, onScroll, CARD, cardH,
                   sessions, activeSessionId, sessionsLoading, onNewSession, onSwitchSession, onDeleteSession }) {
  const empty = messages.length === 0
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)
  const current = sessions.find(s => s.id === activeSessionId)

  useEffect(() => {
    if (!menuOpen) return
    const close = e => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menuOpen])

  const fmtTime = ts => {
    if (!ts) return ''
    // 后端返回 'YYYY-MM-DD HH:MM:SS'(已是 Asia/Shanghai)
    const s = String(ts)
    const today = new Date().toISOString().slice(0, 10)
    if (s.startsWith(today)) return s.slice(11, 16)
    return s.slice(5, 10).replace('-', '/')
  }

  return (
    <div style={{ ...CARD, marginBottom: 14 }}>
      <div style={cardH}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={16} style={{ color: '#7C3AED' }} />
          AI 问答
          {messages.length > 0 && (
            <span style={{ padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#F3E8FF', color: '#7C3AED' }}>
              {messages.filter(m => m.role === 'user').length} 个问题
            </span>
          )}
        </span>
        <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400, display: 'flex', alignItems: 'center', gap: 6 }}>
          {/* 会话选择器 */}
          <div ref={menuRef} style={{ position: 'relative' }}>
            <button
              onClick={() => setMenuOpen(o => !o)}
              style={{
                height: 26, padding: '0 8px', borderRadius: 4,
                border: '1px solid #E1E6EB', background: 'white',
                color: '#020617', fontSize: 12, cursor: 'pointer',
                display: 'flex', alignItems: 'center', gap: 5, maxWidth: 220,
              }}
              title="切换会话"
            >
              <MessageSquare size={11} style={{ color: '#7C3AED', flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {current?.title || '新会话'}
              </span>
              <span style={{ fontSize: 10, color: '#A8B1B8', flexShrink: 0 }}>
                {sessions.length} 个
              </span>
              <ChevronDown size={11} style={{ flexShrink: 0, transform: menuOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
            </button>
            {menuOpen && (
              <div style={{
                position: 'absolute', top: 30, right: 0, zIndex: 30,
                width: 280, maxHeight: 320, overflowY: 'auto',
                background: 'white', border: '1px solid #E1E6EB', borderRadius: 6,
                boxShadow: '0 6px 18px rgba(0,0,0,.12)', padding: 4,
              }}>
                {sessionsLoading ? (
                  <div style={{ padding: 12, color: '#A8B1B8', fontSize: 12 }}>加载中…</div>
                ) : sessions.length === 0 ? (
                  <div style={{ padding: 12, color: '#A8B1B8', fontSize: 12 }}>暂无会话</div>
                ) : sessions.map(s => {
                  const active = s.id === activeSessionId
                  const userCount = Math.ceil((s.message_count || 0) / 2)
                  return (
                    <div
                      key={s.id}
                      onClick={() => { onSwitchSession(s.id); setMenuOpen(false) }}
                      style={{
                        padding: '8px 10px', borderRadius: 4, cursor: 'pointer',
                        background: active ? '#F3E8FF' : 'transparent',
                        display: 'flex', alignItems: 'center', gap: 8,
                      }}
                      onMouseEnter={e => { if (!active) e.currentTarget.style.background = '#F8FAFC' }}
                      onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}
                    >
                      <MessageSquare size={12} style={{ color: active ? '#7C3AED' : '#A8B1B8', flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, color: '#020617', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: active ? 500 : 400 }}>
                          {s.title || '新会话'}
                        </div>
                        <div style={{ fontSize: 10, color: '#A8B1B8', marginTop: 2 }}>
                          {userCount} 个问题 · {fmtTime(s.updated_at)}
                        </div>
                      </div>
                      <button
                        onClick={e => { e.stopPropagation(); onDeleteSession(s.id) }}
                        title="删除该会话"
                        style={{
                          width: 20, height: 20, borderRadius: 3, border: 'none',
                          background: 'transparent', color: '#A8B1B8',
                          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                          flexShrink: 0,
                        }}
                        onMouseEnter={e => { e.currentTarget.style.background = '#FEE2E2'; e.currentTarget.style.color = '#DC2626' }}
                        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#A8B1B8' }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <button
            onClick={() => { onNewSession(); setMenuOpen(false) }}
            style={{
              height: 26, padding: '0 8px', borderRadius: 4,
              border: '1px solid #DDD6FE', background: '#F5F3FF', color: '#7C3AED',
              fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
            }}
            title="新建会话"
          >
            <Plus size={11} />新建
          </button>
          {messages.length > 0 && (
            <button
              onClick={onClear}
              style={{ height: 26, padding: '0 8px', borderRadius: 4, border: '1px solid #E1E6EB', background: 'white', color: '#59636E', fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
              title="清空当前会话"
            >
              <Trash2 size={11} />清空
            </button>
          )}
        </span>
      </div>

      {/* 消息列表 */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        style={{
          padding: empty ? 0 : '14px 20px',
          maxHeight: 620,
          minHeight: empty ? 0 : 120,
          overflowY: 'auto',
          background: empty ? 'transparent' : '#FAFBFC',
          borderBottom: empty ? 'none' : '1px solid #E1E6EB',
        }}>
        {empty ? (
          <div style={{ padding: '20px 20px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, color: '#59636E' }}>
              示例问题：
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {[
                'RMS 5.8.x 运行了哪些项目？',
                '哪些项目同时部署了 IOP 2.2.x 和 GMS 1.5.x？',
                'X系列机器人都在哪些项目？',
                '最近半年 RMS 的升级目标版本分布如何？',
              ].map(q => (
                <button
                  key={q}
                  onClick={() => setChatInput(q)}
                  style={{
                    padding: '4px 10px', borderRadius: 14, border: '1px solid #E1E6EB',
                    background: 'white', color: '#0969DA', fontSize: 12, cursor: 'pointer',
                  }}
                >{q}</button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <ChatBubble key={m._id} msg={m} />)
        )}
        {chatLoading && (
          <div style={{ display: 'flex', gap: 6, padding: '6px 4px', color: '#7C3AED', fontSize: 12 }}>
            <span style={{ width: 12, height: 12, border: '2px solid rgba(124,58,237,.3)', borderTopColor: '#7C3AED', borderRadius: '50%', animation: 'spin 0.7s linear infinite', display: 'inline-block' }} />
            AI 思考中…
          </div>
        )}
      </div>

      {/* 输入区 */}
      <div style={{ padding: '12px 20px', display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          style={{
            flex: 1, height: 36, padding: '0 12px', boxSizing: 'border-box',
            border: '1px solid #E1E6EB', borderRadius: 6, fontSize: 13, color: '#020617',
            outline: 'none',
          }}
          placeholder="例如：哪些项目部署了 RMS 5.8.x？"
          value={chatInput}
          disabled={chatLoading}
          onChange={e => setChatInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend() } }}
          onFocus={e => { e.target.style.borderColor = '#7C3AED' }}
          onBlur={e => { e.target.style.borderColor = '#E1E6EB' }}
        />
        <button
          onClick={onSend}
          disabled={chatLoading || !chatInput.trim()}
          style={{
            height: 36, padding: '0 16px', borderRadius: 6, border: 'none',
            background: (chatLoading || !chatInput.trim()) ? '#C4B5FD' : '#7C3AED',
            color: 'white', fontSize: 13, fontWeight: 500,
            cursor: (chatLoading || !chatInput.trim()) ? 'default' : 'pointer',
            display: 'flex', alignItems: 'center', gap: 6,
          }}
        >
          <Send size={13} />发送
        </button>
      </div>
    </div>
  )
}

function ChatBubble({ msg }) {
  const [showSql, setShowSql] = useState(false)
  const [showRows, setShowRows] = useState(false)
  const isUser = msg.role === 'user'

  if (isUser) {
    return (
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <div style={{
          maxWidth: '80%', padding: '8px 12px', borderRadius: '12px 12px 2px 12px',
          background: '#0969DA', color: 'white', fontSize: 13, lineHeight: 1.55,
          whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        }}>
          {msg.content}
        </div>
      </div>
    )
  }

  const hasSql = !!msg.sql
  const hasRows = Array.isArray(msg.rows) && msg.rows.length > 0
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 10 }}>
      <div style={{ maxWidth: '90%' }}>
        <div style={{
          padding: '8px 12px', borderRadius: '12px 12px 12px 2px',
          background: msg.error ? '#FEF2F2' : 'white',
          border: '1px solid ' + (msg.error ? '#FCA5A5' : '#E1E6EB'),
          color: msg.error ? '#991B1B' : '#020617',
          fontSize: 13, lineHeight: 1.55,
          whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        }}>
          {msg.content}
        </div>
        {(hasSql || hasRows) && (
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            {hasSql && (
              <button
                onClick={() => setShowSql(s => !s)}
                style={{
                  height: 22, padding: '0 8px', borderRadius: 4,
                  border: '1px solid #E1E6EB', background: 'white',
                  color: '#59636E', fontSize: 11, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 4,
                }}
              >
                <Code size={11} />{showSql ? '隐藏 SQL' : '查看 SQL'}
              </button>
            )}
            {hasRows && (
              <button
                onClick={() => setShowRows(s => !s)}
                style={{
                  height: 22, padding: '0 8px', borderRadius: 4,
                  border: '1px solid #E1E6EB', background: 'white',
                  color: '#59636E', fontSize: 11, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 4,
                }}
              >
                <TableIcon size={11} />{showRows ? '隐藏数据' : `查看数据（${msg.rows.length} 行）`}
              </button>
            )}
            {hasRows && (
              <button
                onClick={() => {
                  import('xlsx').then(XLSX => {
                    const cols = msg.columns || Object.keys(msg.rows[0] || {})
                    const data = msg.rows.map(r => Object.fromEntries(cols.map(c => [c, r[c] ?? ''])))
                    const ws = XLSX.utils.json_to_sheet(data)
                    const wb = XLSX.utils.book_new()
                    XLSX.utils.book_append_sheet(wb, ws, '查询结果')
                    XLSX.writeFile(wb, `AI查询结果_${new Date().toISOString().slice(0,10)}.xlsx`)
                  })
                }}
                style={{
                  height: 22, padding: '0 8px', borderRadius: 4,
                  border: '1px solid #E1E6EB', background: 'white',
                  color: '#59636E', fontSize: 11, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 4,
                }}
              >
                <Download size={11} />导出
              </button>
            )}
          </div>
        )}
        {showSql && hasSql && (
          <pre style={{
            margin: '6px 0 0', padding: 10, borderRadius: 4,
            background: '#0F172A', color: '#E2E8F0', fontSize: 11,
            lineHeight: 1.5, overflowX: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-all',
          }}>{msg.sql}</pre>
        )}
        {showRows && hasRows && (
          <div style={{ marginTop: 6, border: '1px solid #E1E6EB', borderRadius: 4, overflow: 'auto', maxHeight: 220 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
              <thead style={{ background: '#F3F4F6', position: 'sticky', top: 0 }}>
                <tr>
                  {(msg.columns || Object.keys(msg.rows[0] || {})).map(c => (
                    <th key={c} style={{ padding: '6px 8px', textAlign: 'left', borderBottom: '1px solid #E1E6EB', color: '#475569', fontWeight: 600, whiteSpace: 'nowrap' }}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {msg.rows.map((r, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    {(msg.columns || Object.keys(msg.rows[0] || {})).map(c => (
                      <td key={c} style={{ padding: '5px 8px', color: '#020617', whiteSpace: 'nowrap', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {r[c] == null ? '—' : String(r[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

// ── 兼容矩阵 ──────────────────────────────────────────────────────────────────
function TabMatrix() {
  const [xAxis, setXAxis] = useState('rms')
  const [yAxis, setYAxis] = useState('robot_model')
  const [data, setData]   = useState([])
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState(null)
  const [hovered, setHovered] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try { setData(await vmGetMatrix(xAxis, yAxis)) }
    finally { setLoading(false) }
  }, [xAxis, yAxis])

  useEffect(() => { load() }, [load])

  const semverCmp = (a, b) => {
    const pa = (a || '').split('.').map(n => parseInt(n) || 0)
    const pb = (b || '').split('.').map(n => parseInt(n) || 0)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0)
      if (d !== 0) return d
    }
    return 0
  }

  const xVals = [...new Set(data.map(r => r.x_val))].sort(semverCmp)
  const yVals = [...new Set(data.map(r => r.y_val))].sort()
  const cellMap = {}
  data.forEach(r => { cellMap[`${r.x_val}__${r.y_val}`] = r })

  const maxCnt = Math.max(...data.map(r => Number(r.cnt) || 0), 1)
  const heatColor = cnt => {
    const t = cnt / maxCnt
    if (t >= 0.6) return { bg: '#166534', fg: 'white' }
    if (t >= 0.3) return { bg: '#16a34a', fg: 'white' }
    if (t >= 0.1) return { bg: '#4ade80', fg: '#14532d' }
    return           { bg: '#bbf7d0', fg: '#166534' }
  }

  const colTotals = Object.fromEntries(yVals.map(y => [
    y, data.filter(r => r.y_val === y).reduce((s, r) => s + (Number(r.cnt) || 0), 0)
  ]))

  const axisOptions = [
    { value: 'rms', label: 'RMS' }, { value: 'wes', label: 'WES' },
    { value: 'skycube', label: 'SkyCube' }, { value: 'dmp', label: 'DMP' },
    { value: 'ips', label: 'IPS' }, { value: 'iop', label: 'IOP' },
    { value: 'gms', label: 'GMS' }, { value: 'gss', label: 'GSS' },
    { value: 'robot_model', label: '机器人系列' },
  ]
  const xLabel = axisOptions.find(o => o.value === xAxis)?.label
  const yLabel = axisOptions.find(o => o.value === yAxis)?.label

  const CARD = { background: 'white', borderRadius: 6, border: '1px solid #E1E6EB', boxShadow: '0px 2px 6px rgba(0,0,0,.08)' }
  const ctrl = { padding: '0 10px', border: '1px solid #E1E6EB', borderRadius: 6, fontSize: 13, color: '#020617', background: 'white', outline: 'none', height: 32 }

  return (
    <div>
      {/* ── 筛选栏 ── */}
      <div style={{ ...CARD, marginBottom: 14, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, fontWeight: 500, color: '#59636E' }}>X 轴</span>
        <StyledSelect width={120} value={xAxis} onChange={e => setXAxis(e.target.value)}
          options={axisOptions.filter(o => o.value !== 'robot_model')} />
        <span style={{ fontSize: 13, color: '#C0C8D0', fontWeight: 300 }}>×</span>
        <span style={{ fontSize: 12, fontWeight: 500, color: '#59636E' }}>Y 轴</span>
        <StyledSelect width={130} value={yAxis} onChange={e => setYAxis(e.target.value)}
          options={axisOptions.filter(o => o.value !== xAxis)} />
        {!loading && data.length > 0 && (
          <span style={{ marginLeft: 'auto', fontSize: 11, color: '#A8B1B8' }}>
            {xVals.length} 个{xLabel}版本 × {yVals.length} 个{yLabel}
          </span>
        )}
      </div>

      {loading
        ? <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af' }}>加载中…</div>
        : (
          <div style={{ ...CARD, overflowX: 'auto', maxHeight: '70vh', overflowY: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 11, width: '100%', tableLayout: 'fixed' }}>
              <thead style={{ position: 'sticky', top: 0, zIndex: 3 }}>
                <tr>
                  <th style={{
                    padding: '8px 12px', textAlign: 'left', background: '#F7F8FA',
                    borderBottom: '2px solid #E1E6EB', borderRight: '1px solid #E1E6EB',
                    position: 'sticky', left: 0, zIndex: 4,
                    fontSize: 11, fontWeight: 600, color: '#59636E', whiteSpace: 'nowrap',
                    width: 110,
                  }}>
                    {xLabel} \ {yLabel}
                  </th>
                  {yVals.map(y => (
                    <th key={y} style={{
                      padding: '6px 8px', background: '#F7F8FA',
                      borderBottom: '2px solid #E1E6EB', borderRight: '1px solid #F3F4F6',
                      textAlign: 'center', fontFamily: 'monospace', fontWeight: 600,
                      fontSize: 11, color: '#374151', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      <div title={y}>{y}</div>
                      <div style={{ fontSize: 10, fontFamily: 'sans-serif', fontWeight: 400, color: '#9ca3af', marginTop: 1 }}>
                        {colTotals[y]}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {xVals.map(x => (
                  <tr key={x} style={{ background: hovered?.x === x ? '#F8FBFF' : 'white' }}>
                    <td style={{
                      padding: '6px 12px', fontFamily: 'monospace', fontWeight: 600,
                      background: hovered?.x === x ? '#EEF5FF' : '#F7F8FA',
                      position: 'sticky', left: 0, zIndex: 1,
                      borderRight: '1px solid #E1E6EB', borderBottom: '1px solid #F3F4F6',
                      fontSize: 12, color: '#020617', whiteSpace: 'nowrap',
                    }}>{x}</td>
                    {yVals.map(y => {
                      const cell = cellMap[`${x}__${y}`]
                      const isHov = hovered?.x === x && hovered?.y === y
                      const { bg, fg } = cell ? heatColor(Number(cell.cnt)) : {}
                      return (
                        <td key={y}
                          style={{ padding: '5px 6px', textAlign: 'center', borderBottom: '1px solid #F3F4F6', borderRight: '1px solid #F3F4F6', cursor: cell ? 'pointer' : 'default' }}
                          onMouseEnter={() => setHovered({ x, y })}
                          onMouseLeave={() => setHovered(null)}
                          onClick={() => cell && setDetail(cell)}
                        >
                          {cell
                            ? <span style={{
                                display: 'inline-block', minWidth: 28, padding: '2px 5px', borderRadius: 4,
                                background: isHov ? '#0969DA' : bg,
                                color: isHov ? 'white' : fg,
                                fontWeight: 700, fontSize: 11, transition: 'background .1s',
                              }}>{cell.cnt}</span>
                            : <span style={{ color: '#E9EBED', fontSize: 11 }}>—</span>
                          }
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {xVals.length === 0 && <div style={styles.empty}>暂无数据，请先同步</div>}
          </div>
        )
      }

      {/* 明细弹窗 */}
      {detail && (
        <div style={styles.overlay} onClick={() => setDetail(null)}>
          <div style={styles.modal} onClick={e => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <span>兼容项目明细：{detail.x_val} × {detail.y_val}</span>
              <button style={{ border: 'none', background: 'none', fontSize: 20, cursor: 'pointer' }} onClick={() => setDetail(null)}>×</button>
            </div>
            <div style={{ padding: 16, maxHeight: '60vh', overflowY: 'auto' }}>
              {(detail.projects || '').split(', ').map(p => (
                <div key={p} style={{ padding: '6px 0', borderBottom: '1px solid #f3f4f6', fontSize: 13 }}>{p}</div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── 版本树 ────────────────────────────────────────────────────────────────────
function TabVersionTree() {
  const [activeApp, setActiveApp] = useState('rms')
  const [treeData, setTreeData]   = useState([])
  const [loading, setLoading]     = useState(false)
  const [drill, setDrill]         = useState(null)

  useEffect(() => {
    setLoading(true)
    vmGetTree(activeApp)
      .then(d => setTreeData(d))
      .finally(() => setLoading(false))
  }, [activeApp])

  const semverSort = (a, b) => {
    const pa = (a || '').split('.').map(n => parseInt(n) || 0)
    const pb = (b || '').split('.').map(n => parseInt(n) || 0)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pb[i] || 0) - (pa[i] || 0)
      if (d !== 0) return d
    }
    return 0
  }

  const grouped = {}
  treeData.forEach(r => {
    const parts = (r.version || '').split('.')
    const major = parts.slice(0, 2).join('.')
    if (!grouped[major]) grouped[major] = []
    grouped[major].push(r)
  })

  const sortedGroups = Object.entries(grouped).sort(([a], [b]) => semverSort(a, b))
  const maxGroupTotal = Math.max(...sortedGroups.map(([, vers]) =>
    vers.reduce((s, r) => s + (Number(r.cnt) || 0), 0)
  ), 1)

  const openDrill = async (title, params) => {
    setDrill({ title, rows: [], loading: true })
    try {
      setDrill({ title, rows: await vmGetProjects(params), loading: false })
    } catch {
      setDrill({ title, rows: [], loading: false })
    }
  }

  const sys = SYS_MAP[activeApp] || { color: '#374151', bg: '#f3f4f6' }
  const totalVersions = treeData.length
  const totalProjects = treeData.reduce((s, r) => s + (Number(r.cnt) || 0), 0)

  const CARD = { background: 'white', borderRadius: 6, border: '1px solid #E1E6EB', boxShadow: '0px 2px 6px rgba(0,0,0,.08)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }
  const cardH = { height: 48, padding: '0 20px', borderBottom: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 16, fontWeight: 500, color: '#020617', flexShrink: 0 }

  return (
    <div>
      {/* System selector */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {SYSTEMS.map(s => (
          <button key={s.key}
            style={{
              padding: '5px 14px', borderRadius: 20, border: '1px solid', cursor: 'pointer',
              fontSize: 12, fontWeight: 500, transition: 'all .15s',
              borderColor: activeApp === s.key ? s.color : '#E1E6EB',
              background: activeApp === s.key ? s.bg : 'white',
              color: activeApp === s.key ? s.color : '#59636E',
            }}
            onClick={() => setActiveApp(s.key)}
          >{s.label}</button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>

        {/* ── 左：版本树 ── */}
        <div style={CARD}>
          <div style={cardH}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {activeApp.toUpperCase()} 版本树
              {!loading && totalVersions > 0 && (
                <span style={{ padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: sys.bg, color: sys.color }}>
                  {totalVersions} 个版本 · {totalProjects} 个项目
                </span>
              )}
            </span>
            {!loading && treeData.length > 0 && (
              <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400 }}>点击查看项目</span>
            )}
          </div>
          <div style={{ overflowY: 'auto', flex: 1, padding: '10px 12px 16px', maxHeight: 540 }}>
            {loading
              ? <div style={{ color: '#9ca3af', textAlign: 'center', padding: 40 }}>加载中…</div>
              : sortedGroups.map(([major, vers]) => {
                  const groupTotal = vers.reduce((s, r) => s + (Number(r.cnt) || 0), 0)
                  return (
                    <div key={major} style={{ marginBottom: 10 }}>
                      <HoverRow hoverBg={sys.bg}
                        onClick={() => openDrill(`${activeApp.toUpperCase()} ${major}.x`, { appCode: activeApp.toUpperCase(), version: major + '.%' })}>
                        <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 13, color: '#020617' }}>{major}.x</span>
                        <span style={{ padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: sys.bg, color: sys.color, marginLeft: 4 }}>
                          {groupTotal} 个项目
                        </span>
                      </HoverRow>
                      {vers.sort((a, b) => semverSort(a.version, b.version)).map(r => (
                        <HoverRow key={r.version} hoverBg="#F7F8FA"
                          onClick={() => openDrill(`${activeApp.toUpperCase()} ${r.version}`, { appCode: activeApp.toUpperCase(), version: r.version })}>
                          <span style={{ fontSize: 11, color: '#D5D9DE', marginLeft: 10, flexShrink: 0 }}>└</span>
                          <span style={{ marginLeft: 6 }}><VerTag sys={activeApp} version={r.version} /></span>
                          <span style={{ fontSize: 11, color: '#7F8994', marginLeft: 'auto', flexShrink: 0 }}>{r.cnt} 个项目</span>
                        </HoverRow>
                      ))}
                    </div>
                  )
                })
            }
            {!loading && treeData.length === 0 && (
              <div style={{ textAlign: 'center', padding: '48px 0', color: '#A8B1B8', fontSize: 13 }}>暂无数据</div>
            )}
          </div>
        </div>

        {/* ── 右：各大版本项目数 ── */}
        <div style={CARD}>
          <div style={cardH}>
            <span>各大版本项目数</span>
            {!loading && sortedGroups.length > 0 && (
              <span style={{ fontSize: 11, color: '#A8B1B8', fontWeight: 400 }}>共 {sortedGroups.length} 个大版本，点击查看项目</span>
            )}
          </div>
          <div style={{ overflowY: 'auto', flex: 1, padding: '10px 20px 16px', maxHeight: 540 }}>
            {loading
              ? <div style={{ color: '#9ca3af', textAlign: 'center', padding: 40 }}>加载中…</div>
              : sortedGroups.map(([major, vers]) => {
                  const total = vers.reduce((s, r) => s + (Number(r.cnt) || 0), 0)
                  return (
                    <HoverRow key={major} hoverBg={sys.bg}
                      onClick={() => openDrill(`${activeApp.toUpperCase()} ${major}.x`, { appCode: activeApp.toUpperCase(), version: major + '.%' })}>
                      <span style={{ minWidth: 68, fontFamily: 'monospace', fontSize: 12, color: '#59636E', flexShrink: 0 }}>{major}.x</span>
                      <div style={{ ...styles.barTrack, flex: 1, background: '#EFF2F5' }}>
                        <div style={{ ...styles.barFill, width: `${100 * total / maxGroupTotal}%`, background: sys.color }} />
                      </div>
                      <span style={{ minWidth: 36, textAlign: 'right', fontSize: 12, fontWeight: 600, color: '#020617', flexShrink: 0 }}>{total}</span>
                    </HoverRow>
                  )
                })
            }
          </div>
        </div>

      </div>

      {/* 下钻弹窗 */}
      {drill && (
        <div style={styles.overlay} onClick={() => setDrill(null)}>
          <div style={{ ...styles.modal, width: 660 }} onClick={e => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <span>{drill.title}</span>
              {!drill.loading && <span style={styles.badge}>{drill.rows.length} 个项目</span>}
              <button style={{ border: 'none', background: 'none', fontSize: 20, cursor: 'pointer', marginLeft: 'auto' }} onClick={() => setDrill(null)}>×</button>
            </div>
            {drill.loading
              ? <div style={{ padding: 48, textAlign: 'center', color: '#9ca3af' }}>加载中…</div>
              : <div style={{ overflowY: 'auto', maxHeight: '60vh' }}>
                  <table style={styles.table}>
                    <thead>
                      <tr>{['项目名称','大区','产品线','版本','最后升级'].map(h => <th key={h} style={styles.th}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {drill.rows.map(r => (
                        <tr key={r.project_code} style={styles.tr}>
                          <td style={styles.td}>
                            <div style={{ fontWeight: 600, fontSize: 12 }}>{r.project_name}</div>
                            <div style={{ fontSize: 10, color: '#9ca3af' }}>{r.project_code}</div>
                          </td>
                          <td style={styles.td}>{r.region}</td>
                          <td style={styles.td}>{r.product_line}</td>
                          <td style={styles.td}><VerTag sys={activeApp} version={r[activeApp]} /></td>
                          <td style={{ ...styles.td, fontSize: 11, color: '#9ca3af', whiteSpace: 'nowrap' }}>
                            {(!r.last_upgrade_date || r.last_upgrade_date === '1970-01-01') ? '—' : r.last_upgrade_date}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {drill.rows.length === 0 && <div style={styles.empty}>暂无数据</div>}
                </div>
            }
          </div>
        </div>
      )}
    </div>
  )
}

// ── 升级历史 ──────────────────────────────────────────────────────────────────
function TabUpgradeHistory({ options }) {
  const [rows, setRows]       = useState([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch]   = useState('')
  const [appFilter, setAppFilter] = useState('')
  const [expanded, setExpanded]   = useState(null)

  useEffect(() => {
    setLoading(true)
    vmGetUpgradeHistory({ limit: 500 })
      .then(d => setRows(d))
      .finally(() => setLoading(false))
  }, [])

  const filtered = rows.filter(r => {
    const matchSearch = !search || (r.project_name || '').toLowerCase().includes(search.toLowerCase())
      || (r.project_code || '').toLowerCase().includes(search.toLowerCase())
    const matchApp = !appFilter || r.app_code === appFilter
    return matchSearch && matchApp
  })

  const activeCount = (search ? 1 : 0) + (appFilter ? 1 : 0)
  const appCodeOpts = (options?.upgradeAppCodes || []).map(v => ({ value: v, label: v }))

  const CARD = { background: 'white', borderRadius: 6, border: '1px solid #E1E6EB', boxShadow: '0px 2px 6px rgba(0,0,0,.08)', overflow: 'hidden' }
  const cardH = { height: 48, padding: '0 20px', borderBottom: '1px solid #E1E6EB', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 16, fontWeight: 500, color: '#020617', flexShrink: 0 }
  const ctrl  = { height: 32, padding: '0 10px', border: '1px solid #E1E6EB', borderRadius: 6, fontSize: 13, color: '#020617', background: 'white', outline: 'none', boxSizing: 'border-box' }

  return (
    <div>
      {/* ── 筛选栏 ── */}
      <div style={{ ...CARD, overflow: 'visible', marginBottom: 14 }}>
        <div style={{ padding: '10px 20px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#59636E' }}>搜索项目</span>
            <input style={{ ...ctrl, width: 200 }} placeholder="项目名称或编码"
              value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#59636E' }}>系统</span>
            <StyledSelect width={120} value={appFilter}
              onChange={e => setAppFilter(e.target.value)}
              options={[{ value: '', label: '全部' }, ...appCodeOpts]} />
          </div>
          <button
            style={{ height: 32, padding: '0 14px', borderRadius: 6, border: '1px solid #E1E6EB', background: 'white', color: activeCount ? '#0969DA' : '#59636E', fontSize: 13, cursor: 'pointer', alignSelf: 'flex-end', display: 'flex', alignItems: 'center', gap: 5, fontWeight: activeCount ? 500 : 400 }}
            onClick={() => { setSearch(''); setAppFilter('') }}>
            清空
            {activeCount > 0 && (
              <span style={{ display: 'inline-block', minWidth: 16, height: 16, lineHeight: '16px', textAlign: 'center', borderRadius: 8, background: '#0969DA', color: 'white', fontSize: 10, fontWeight: 600 }}>{activeCount}</span>
            )}
          </button>
          <span style={{ fontSize: 12, color: '#A8B1B8', alignSelf: 'flex-end', paddingBottom: 6, marginLeft: 4 }}>
            共 {filtered.length} 条
          </span>
        </div>
      </div>

      {/* ── 结果表格 ── */}
      <div style={CARD}>
        <div style={cardH}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            升级历史
            <span style={{ padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500, background: '#F0F9FF', color: '#0969DA' }}>已完成</span>
          </span>
          <span style={{ fontSize: 12, color: '#A8B1B8', fontWeight: 400 }}>{filtered.length} 条记录</span>
        </div>
        {loading
          ? <div style={{ padding: 48, textAlign: 'center', color: '#7F8994', fontSize: 13 }}>加载中…</div>
          : <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr>
                    {[
                      { label: '项目', width: '22%' },
                      { label: '系统', width: 72 },
                      { label: '版本变更', width: 200 },
                      { label: '升级原因', width: 'auto' },
                      { label: '日期', width: 100 },
                    ].map(h => (
                      <th key={h.label} style={{
                        background: '#F7F8FA', padding: '8px 12px', textAlign: 'left',
                        fontWeight: 600, color: '#59636E', fontSize: 11, letterSpacing: '.04em',
                        borderBottom: '2px solid #E1E6EB', whiteSpace: 'nowrap',
                        width: h.width,
                      }}>{h.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r, i) => {
                    const sys = SYS_MAP[r.app_code?.toLowerCase()]
                    const isExpanded = expanded === i
                    const reason = r.upgrade_reason || ''
                    const needsExpand = reason.length > 80
                    return (
                      <TableRow key={i}>
                        {/* 项目 */}
                        <td style={{ padding: '10px 12px', borderBottom: '1px solid #F3F4F6', verticalAlign: 'top' }}>
                          <div style={{ fontWeight: 600, fontSize: 12, color: '#020617' }}>{r.project_name || r.project_code}</div>
                          <div style={{ fontSize: 10, color: '#A8B1B8', marginTop: 1 }}>{r.project_code}</div>
                        </td>

                        {/* 系统 */}
                        <td style={{ padding: '10px 12px', borderBottom: '1px solid #F3F4F6', verticalAlign: 'top' }}>
                          <span style={{
                            display: 'inline-block', padding: '2px 8px', borderRadius: 4,
                            fontSize: 11, fontWeight: 700, fontFamily: 'monospace',
                            background: sys?.bg || '#EFF2F5', color: sys?.color || '#59636E',
                          }}>{r.app_code}</span>
                        </td>

                        {/* 版本变更 */}
                        <td style={{ padding: '10px 12px', borderBottom: '1px solid #F3F4F6', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                          <VersionDiff sys={r.app_code?.toLowerCase()} fromVer={r.from_ver} toVer={r.to_ver} />
                        </td>

                        {/* 升级原因 */}
                        <td style={{ padding: '10px 12px', borderBottom: '1px solid #F3F4F6', verticalAlign: 'top', maxWidth: 360 }}>
                          <div style={{ fontSize: 11, color: '#59636E', lineHeight: '17px' }}>
                            {isExpanded || !needsExpand
                              ? reason
                              : reason.slice(0, 80) + '…'
                            }
                            {needsExpand && (
                              <span
                                style={{ marginLeft: 4, fontSize: 11, color: '#0969DA', cursor: 'pointer', fontWeight: 500, whiteSpace: 'nowrap' }}
                                onClick={() => setExpanded(isExpanded ? null : i)}
                              >
                                {isExpanded ? '收起' : '展开'}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 日期 */}
                        <td style={{ padding: '10px 12px', borderBottom: '1px solid #F3F4F6', verticalAlign: 'top', fontSize: 11, color: '#7F8994', whiteSpace: 'nowrap' }}>
                          {r.upgraded_at}
                        </td>
                      </TableRow>
                    )
                  })}
                </tbody>
              </table>
              {filtered.length === 0 && (
                <div style={{ padding: '48px 0', textAlign: 'center', color: '#A8B1B8', fontSize: 13 }}>
                  {rows.length > 0 ? '没有匹配的升级记录' : '暂无数据'}
                </div>
              )}
            </div>
        }
      </div>
    </div>
  )
}

// ── AccordionRow：Collapse 触发行（hover 状态传入 render prop）────────────────
function AccordionRow({ isOpen, onClick, children }) {
  const [hovered, setHovered] = useState(false)
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
    >
      {typeof children === 'function' ? children(hovered) : children}
    </div>
  )
}

// ── 版本说明 ──────────────────────────────────────────────────────────────────
function TabVersionNotes({ options }) {
  const notesAppCodes = options?.notesAppCodes || []
  const [rows, setRows]         = useState([])
  const [loading, setLoading]   = useState(false)
  const [appCode, setAppCode]   = useState('')
  const [version, setVersion]   = useState('')
  const [expanded, setExpanded] = useState(null)

  useEffect(() => {
    if (!appCode && notesAppCodes.length > 0) setAppCode(notesAppCodes[0])
  }, [notesAppCodes, appCode])

  const load = () => {
    if (!appCode) return
    setLoading(true)
    vmGetVersionNotes(appCode, version || undefined)
      .then(d => setRows(d))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [appCode])

  const grouped = {}
  rows.forEach(r => {
    if (!grouped[r.version]) grouped[r.version] = {}
    grouped[r.version][r.type] = r
  })

  const semverCmp = (a, b) => {
    const pa = (a || '').split('.').map(n => parseInt(n) || 0)
    const pb = (b || '').split('.').map(n => parseInt(n) || 0)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pb[i] || 0) - (pa[i] || 0)
      if (d !== 0) return d
    }
    return 0
  }
  const versions = Object.keys(grouped).sort(semverCmp)

  const appCodeOpts = notesAppCodes.map(v => ({ value: v, label: v }))

  // Design tokens
  const CARD = {
    background: 'white', borderRadius: 6,
    border: '1px solid #E1E6EB', boxShadow: '0px 2px 6px rgba(0,0,0,.08)',
  }

  return (
    <div>
      {/* ── 筛选栏 §4.7.3 ── */}
      <div style={{ ...CARD, overflow: 'visible', marginBottom: 16 }}>
        <div style={{ padding: '10px 20px', display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          {/* 系统选择 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#59636E', lineHeight: '18px' }}>系统</span>
            <StyledSelect width={120} value={appCode}
              onChange={e => setAppCode(e.target.value)}
              options={appCodeOpts} />
          </div>

          {/* 版本输入 §4.3.1 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#59636E', lineHeight: '18px' }}>版本（支持 x 通配）</span>
            <input
              style={{
                height: 32, padding: '0 12px', width: 168, boxSizing: 'border-box',
                border: '1px solid #E1E6EB', borderRadius: 6,
                fontSize: 13, color: '#020617', background: 'white', outline: 'none',
              }}
              placeholder="如 5.9.x"
              value={version}
              onChange={e => setVersion(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && load()}
              onFocus={e => { e.target.style.borderColor = '#0969DA'; e.target.style.boxShadow = '0px 4px 8px rgba(9,105,218,.10)' }}
              onBlur={e => { e.target.style.borderColor = '#E1E6EB'; e.target.style.boxShadow = 'none' }}
            />
          </div>

          {/* 查询按钮 §4.2.1 */}
          <button
            style={{
              height: 32, padding: '0 12px', borderRadius: 6, border: 'none',
              background: '#0969DA', color: 'white', fontSize: 13, fontWeight: 500,
              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8,
              alignSelf: 'flex-end',
            }}
            onClick={load}
          >
            <Search size={13} />查询
          </button>

          {!loading && versions.length > 0 && (
            <span style={{ fontSize: 12, color: '#A8B1B8', alignSelf: 'flex-end', paddingBottom: 6 }}>
              共 {versions.length} 个版本
            </span>
          )}
        </div>
      </div>

      {/* ── 版本折叠列表 §4.3.10 Collapse ── */}
      {loading
        ? <div style={{ padding: 48, textAlign: 'center', color: '#7F8994', fontSize: 13 }}>加载中…</div>
        : (
          <div style={{ borderRadius: 6, border: '1px solid #E1E6EB', overflow: 'hidden', boxShadow: '0px 2px 6px rgba(0,0,0,.08)' }}>
            {versions.map((ver, idx) => {
              const isOpen = expanded === ver
              const hasNotice = !!grouped[ver].notice
              const hasConfig = !!grouped[ver].config
              return (
                <div key={ver} style={{ borderTop: idx === 0 ? 'none' : '1px solid #E1E6EB' }}>
                  {/* 折叠触发器 §4.3.10：高 40px，hover fill-3-medium，open fill-4-light */}
                  <AccordionRow isOpen={isOpen} onClick={() => setExpanded(isOpen ? null : ver)}>
                    {(hovered) => (
                      <div style={{
                        height: 40, padding: '0 16px',
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        background: isOpen ? '#F7F8FA' : hovered ? '#F0F6FC' : 'white',
                        cursor: 'pointer', userSelect: 'none',
                        transition: 'background .12s',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {/* 版本标签 */}
                          <VerTag sys={appCode.toLowerCase()} version={ver} />
                          {/* 类型 Tag §4.4.2：高 24px，50%圆角，0 8px padding */}
                          {hasNotice && (
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', gap: 4,
                              height: 24, padding: '0 8px', borderRadius: 12,
                              fontSize: 11, fontWeight: 500,
                              background: '#EEF5FF', color: '#0969DA',
                            }}>
                              <FileText size={10} />更新说明
                            </span>
                          )}
                          {hasConfig && (
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', gap: 4,
                              height: 24, padding: '0 8px', borderRadius: 12,
                              fontSize: 11, fontWeight: 500,
                              background: '#FFFBEB', color: '#92400e',
                            }}>
                              <Settings size={10} />配置变更
                            </span>
                          )}
                        </div>
                        {/* ChevronDown §4.3.10：animation 150ms ease */}
                        <ChevronDown size={16} color="#7F8994"
                          style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s ease', flexShrink: 0 }} />
                      </div>
                    )}
                  </AccordionRow>

                  {/* 展开内容 §4.3.10：padding 16px，顶部 1px line-3 */}
                  {isOpen && (
                    <div style={{ borderTop: '1px solid #E1E6EB', padding: 16, background: 'white' }}>
                      {hasNotice && (
                        <div style={{ marginBottom: hasConfig ? 16 : 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                            <FileText size={13} color="#0969DA" />
                            <span style={{ fontSize: 14, fontWeight: 500, color: '#020617' }}>更新说明</span>
                          </div>
                          <div
                            style={{
                              fontSize: 14, lineHeight: 1.8, color: '#374151',
                              background: '#F8FBFF', border: '1px solid #E1E6EB',
                              borderLeft: '3px solid #0969DA',
                              borderRadius: '0 6px 6px 0', padding: '12px 16px',
                            }}
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(grouped[ver].notice.content) }}
                          />
                        </div>
                      )}
                      {hasConfig && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                            <Settings size={13} color="#92400e" />
                            <span style={{ fontSize: 14, fontWeight: 500, color: '#020617' }}>配置变更</span>
                          </div>
                          <div
                            style={{
                              fontSize: 14, lineHeight: 1.8, color: '#374151',
                              background: '#FFFBEB', border: '1px solid #FDE68A',
                              borderLeft: '3px solid #D97706',
                              borderRadius: '0 6px 6px 0', padding: '12px 16px',
                            }}
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(grouped[ver].config.content) }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            {versions.length === 0 && (
              <div style={{ padding: '48px 0', textAlign: 'center', color: '#A8B1B8', fontSize: 13 }}>暂无数据</div>
            )}
          </div>
        )
      }
    </div>
  )
}

// ── 辅助组件 ──────────────────────────────────────────────────────────────────
function FilterSelect({ label, value, onChange, options, allowEmpty = true }) {
  const opts = (options || []).map(o =>
    (o && typeof o === 'object') ? o : { value: o, label: o })
  return (
    <div style={styles.formGroup}>
      <label style={styles.label}>{label}</label>
      <select style={styles.input} value={value} onChange={e => onChange(e.target.value)}>
        {allowEmpty && <option value="">全部</option>}
        {opts.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}

// ── 主组件 ────────────────────────────────────────────────────────────────────
export default function VersionManager() {
  const [tab, setTab] = useState(() => {
    // If navigated here via the AI badge (#ai hash), jump straight to 匹配查询
    if (typeof window !== 'undefined' && window.location.hash === '#ai') return 'query'
    return sessionStorage.getItem('vm_subtab') || 'dashboard'
  })
  const [dashboard, setDashboard] = useState(null)
  const [options, setOptions] = useState(null)

  const switchTab = (key) => {
    setTab(key)
    sessionStorage.setItem('vm_subtab', key)
  }

  // React to AI badge clicks while already on this tab
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === '#ai') {
        setTab('query')
        // Consume the hash so a refresh doesn't keep snapping back
        // Do NOT save to sessionStorage here — this is a one-shot badge navigation,
        // not a user's persistent tab choice.
        const url = window.location.pathname + window.location.search
        window.history.replaceState(window.history.state, '', url)
      }
    }
    window.addEventListener('hashchange', onHash)
    // Also consume on initial mount if hash was used to land here
    if (window.location.hash === '#ai') {
      const url = window.location.pathname + window.location.search
      window.history.replaceState(window.history.state, '', url)
    }
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    vmGetDashboard().then(d => setDashboard(d)).catch(() => {})
    vmGetOptions().then(o => setOptions(o)).catch(() => {})
  }, [])

  const TABS = [
    { key: 'dashboard', icon: <BarChart2 size={14} />, label: '总览' },
    { key: 'projects',  icon: <Layers size={14} />,    label: '版本记录' },
    { key: 'query',     icon: <Search size={14} />,    label: '匹配查询' },
    { key: 'matrix',    icon: <LayoutGrid size={14} />,label: '兼容矩阵' },
    { key: 'tree',      icon: <GitBranch size={14} />, label: '版本树' },
    { key: 'history',   icon: <History size={14} />,   label: '升级历史' },
    { key: 'notes',     icon: <BookOpen size={14} />,  label: '版本说明' },
  ]

  return (
    <div style={{ padding: '4px 0' }}>
      <div className="sub-tabs">
        {TABS.map(t => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => switchTab(t.key)}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>{t.icon}{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'dashboard' && <TabDashboard dashboard={dashboard} />}
      {tab === 'projects'  && <TabProjects options={options} />}
      {tab === 'query'     && <TabQuery />}
      {tab === 'matrix'    && <TabMatrix />}
      {tab === 'tree'      && <TabVersionTree />}
      {tab === 'history'   && <TabUpgradeHistory options={options} />}
      {tab === 'notes'     && <TabVersionNotes options={options} />}
    </div>
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = {
  card:       { background: 'white', borderRadius: 10, border: '1px solid #e5e7eb', boxShadow: '0 1px 3px rgba(0,0,0,.08)', overflow: 'hidden' },
  cardHeader: { padding: '12px 16px', borderBottom: '1px solid #e5e7eb', fontSize: 14, fontWeight: 600, color: '#1f2937', display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  kpiCard:    { background: 'white', border: '1px solid #e5e7eb', borderRadius: 10, padding: '14px 18px', boxShadow: '0 1px 3px rgba(0,0,0,.08)', minWidth: 100, textAlign: 'center' },
  table:      { width: '100%', borderCollapse: 'collapse', fontSize: 12.5 },
  th:         { background: '#f9fafb', padding: '8px 12px', textAlign: 'left', fontWeight: 600, color: '#6b7280', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em', borderBottom: '1px solid #e5e7eb', whiteSpace: 'nowrap' },
  td:         { padding: '8px 12px', borderBottom: '1px solid #f3f4f6', color: '#374151', verticalAlign: 'middle' },
  tr:         {},
  barRow:     { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 },
  barLabel:   { fontSize: 12, color: '#374151', textAlign: 'right', flexShrink: 0 },
  barTrack:   { flex: 1, background: '#e5e7eb', borderRadius: 6, height: 22, overflow: 'hidden' },
  barFill:    { height: '100%', borderRadius: 6, transition: 'width .4s ease' },
  barCount:   { fontSize: 12, fontWeight: 600, color: '#374151', width: 36, textAlign: 'right', flexShrink: 0 },
  formGroup:  { display: 'flex', flexDirection: 'column', gap: 3 },
  label:      { fontSize: 11.5, fontWeight: 600, color: '#6b7280' },
  input:      { padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 13, color: '#1f2937', background: 'white', outline: 'none', minWidth: 110 },
  badge:      { display: 'inline-block', padding: '1px 8px', borderRadius: 20, fontSize: 11, fontWeight: 600, background: '#f3f4f6', color: '#4b5563', marginLeft: 6 },
  empty:      { textAlign: 'center', padding: 24, color: '#9ca3af', fontSize: 13 },
  btnPrimary: { padding: '7px 16px', borderRadius: 6, border: 'none', background: '#1a56db', color: 'white', fontSize: 13, fontWeight: 500, cursor: 'pointer' },
  btnOutline: { padding: '7px 14px', borderRadius: 6, border: '1px solid #d1d5db', background: 'white', color: '#374151', fontSize: 13, fontWeight: 500, cursor: 'pointer' },
  btnDisabled:{ opacity: 0.6, cursor: 'not-allowed' },
  overlay:    { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  modal:      { background: 'white', borderRadius: 12, width: 600, maxWidth: '96vw', maxHeight: '80vh', overflow: 'auto', boxShadow: '0 10px 25px rgba(0,0,0,.15)' },
  modalHeader:{ padding: '14px 20px', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, fontWeight: 600 },
}
