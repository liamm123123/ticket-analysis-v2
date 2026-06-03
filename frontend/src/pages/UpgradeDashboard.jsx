import { useState, useEffect, useMemo, useRef } from 'react'
import createPlotlyComponent from 'react-plotly.js/factory'
import Plotly from 'plotly.js-dist-min'
import { getUpgradeDashboard } from '../api'
import { StatCard } from '../components/Common'

const Plot = createPlotlyComponent(Plotly)

// ResizeObserver wrapper — ensures charts resize when container changes size
// (tab switch, sidebar toggle, etc.)
function AutoPlot({ style, onInitialized: userOnInit, onUpdate: userOnUpdate, layout, ...props }) {
  const wrapRef = useRef(null)
  const gdRef   = useRef(null)
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const obs = new ResizeObserver(() => { if (gdRef.current) Plotly.Plots.resize(gdRef.current) })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  return (
    <div ref={wrapRef} style={{ width: '100%', minWidth: 0, overflow: 'hidden', ...style }}>
      <Plot
        {...props}
        layout={{ autosize: true, ...layout }}
        style={{ width: '100%' }}
        useResizeHandler
        onInitialized={(fig, gd) => { gdRef.current = gd; requestAnimationFrame(() => requestAnimationFrame(() => Plotly.Plots.resize(gd))); userOnInit?.(fig, gd) }}
        onUpdate={(fig, gd) => { gdRef.current = gd; userOnUpdate?.(fig, gd) }}
      />
    </div>
  )
}

// ── 升级工单跳转 URL ──────────────────────────────────────────────────────────
const upgradeUrl = (id) => `https://portal.geekplus.com/static/rsmp/#/businessUpgrade/form/${id}`

function TicketLink({ no, id, done }) {
  const color = done ? '#bbb' : '#636EFA'
  if (!id) return <span style={{ fontFamily: 'monospace', fontSize: 12, color }}>{no}</span>
  return (
    <a
      href={upgradeUrl(id)}
      target="_blank"
      rel="noopener noreferrer"
      style={{ fontFamily: 'monospace', fontSize: 12, color, textDecoration: 'none' }}
      onMouseEnter={e => e.currentTarget.style.textDecoration = 'underline'}
      onMouseLeave={e => e.currentTarget.style.textDecoration = 'none'}
    >{no}</a>
  )
}

// ── 常量 ─────────────────────────────────────────────────────────────────────

const RISK_CONFIG = {
  LOW:    { label: '低风险',  bg: 'rgba(0,184,122,0.12)',  color: '#00b87a', border: 'rgba(0,184,122,0.35)' },
  MEDIUM: { label: '中风险',  bg: 'rgba(245,166,35,0.12)', color: '#f5a623', border: 'rgba(245,166,35,0.35)' },
  HIGH:   { label: '高风险',  bg: 'rgba(239,85,59,0.12)',  color: '#ef553b', border: 'rgba(239,85,59,0.35)' },
}

const STAGE_CONFIG = {
  Completed:        { label: '已完成',     color: '#00b87a' },
  PackPrepare:      { label: '打包准备',   color: '#636EFA' },
  CompanySimu:      { label: '公司仿真',   color: '#AB63FA' },
  CompanySimuTest:  { label: '公司仿真测试', color: '#19D3F3' },
  SiteSimu:         { label: '现场仿真',   color: '#FFA15A' },
  SiteProd:         { label: '现场部署',   color: '#FF6692' },
  Draft:            { label: '草稿',       color: '#aaa' },
  Cancel:           { label: '已取消',     color: '#ccc' },
}

const REGION_COLOR = { CN: '#636EFA', AP: '#00CC96', EU: '#FFA15A', US: '#EF553B' }

const CURRENT_YEAR = new Date().getFullYear()
const CURRENT_MONTH = new Date().getMonth() + 1

// ── 月历客户端计算 ─────────────────────────────────────────────────────────────

const getDisplayDate = (t) =>
  (t.stage === 'Completed' && t.closedAt) ? t.closedAt.substring(0, 10) : t.scheduleDate

function buildCalendarForMonth(upgradeList, year, month) {
  const daysInMonth = new Date(year, month, 0).getDate()
  const pad = n => String(n).padStart(2, '0')
  const prefix = `${year}-${pad(month)}-`
  const byDate = {}
  for (const t of (upgradeList || [])) {
    if (t.stage === 'Cancel') continue
    const d = getDisplayDate(t)
    if (!d || !d.startsWith(prefix)) continue
    if (!byDate[d]) byDate[d] = []
    byDate[d].push(t)
  }
  return Array.from({ length: daysInMonth }, (_, i) => {
    const dateStr = `${prefix}${pad(i + 1)}`
    return {
      date: dateStr,
      tickets: (byDate[dateStr] || []).map(t => ({
        id: t.id, no: t.no, title: t.title,
        projectName: t.projectName, stage: t.stage,
        risk: t.risk, isSa: t.isSa,
        apps: (t.apps || []).map(a => a.appCode),
      })),
    }
  })
}

// ── 小组件 ───────────────────────────────────────────────────────────────────

function RiskBadge({ risk }) {
  const cfg = RISK_CONFIG[risk] || RISK_CONFIG.MEDIUM
  return (
    <span style={{
      display: 'inline-block', padding: '2px 10px', borderRadius: 20,
      fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap',
      background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`,
    }}>{cfg.label}</span>
  )
}

function StageBadge({ stage }) {
  const cfg = STAGE_CONFIG[stage] || { label: stage, color: '#888' }
  return (
    <span style={{
      display: 'inline-block', padding: '2px 10px', borderRadius: 20,
      fontSize: 12, fontWeight: 500,
      background: cfg.color + '18', color: cfg.color, border: `1px solid ${cfg.color}40`,
    }}>{cfg.label}</span>
  )
}

function ResultDot({ result }) {
  if (!result) return <span style={{ color: '#ccc' }}>—</span>
  const ok = result === 'SUCCESS'
  return (
    <span style={{ color: ok ? '#00b87a' : '#ef553b', fontWeight: 600, fontSize: 13 }}>
      {ok ? '✓ 成功' : '✗ 失败'}
    </span>
  )
}

// ── 今日 & 本周面板 ────────────────────────────────────────────────────────────

function TodayWeekPanel({ upgradeList }) {
  const todayStr = new Date().toISOString().slice(0, 10)
  const [weekOffset, setWeekOffset] = useState(0)
  const [expandedDay, setExpandedDay] = useState(null)

  // 计算选中周的 Mon–Sun
  const now = new Date()
  const dow = now.getDay()
  const mondayOffset = dow === 0 ? -6 : 1 - dow
  const monday = new Date(now)
  monday.setDate(now.getDate() + mondayOffset + weekOffset * 7)
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    return d.toISOString().slice(0, 10)
  })
  const DAY_LABEL = ['一', '二', '三', '四', '五', '六', '日']

  const nonCancelled = (upgradeList || []).filter(t => t.stage !== 'Cancel')
  const todayTickets = nonCancelled.filter(t => getDisplayDate(t) === todayStr)
  const weekByDay = weekDays.map(date => ({
    date,
    tickets: nonCancelled.filter(t => getDisplayDate(t) === date),
  }))

  const weekLabel = weekOffset === 0 ? '本周升级' : weekOffset === -1 ? '上周升级' : '往期升级'
  const goPrevWeek = () => { setWeekOffset(o => o - 1); setExpandedDay(null) }
  const goNextWeek = () => { if (weekOffset < 0) { setWeekOffset(o => o + 1); setExpandedDay(null) } }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      {/* 今日升级 */}
      <div style={{ background: '#f8f9ff', borderRadius: 10, border: '1px solid #e0e4ff', padding: '12px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 13, color: '#333' }}>今日升级</span>
          <span style={{ fontSize: 11, color: '#636EFA', background: '#eef0ff', padding: '2px 8px', borderRadius: 8 }}>{todayStr}</span>
        </div>
        {todayTickets.length === 0 ? (
          <div style={{ color: '#ccc', fontSize: 12, textAlign: 'center', padding: '14px 0' }}>暂无升级计划</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 180, overflowY: 'auto' }}>
            {todayTickets.map(t => {
              const isDone = t.stage === 'Completed'
              return (
                <a key={t.no} href={t.id ? upgradeUrl(t.id) : undefined} target="_blank" rel="noopener noreferrer"
                  style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderRadius: 6, background: '#fff', border: '1px solid #eef0ff', overflowX: 'auto' }}
                  onMouseEnter={e => { if (t.id) e.currentTarget.style.background = '#f0f4ff' }}
                  onMouseLeave={e => { e.currentTarget.style.background = '#fff' }}
                >
                  <span style={{ fontFamily: 'monospace', fontSize: 11, color: isDone ? '#bbb' : '#636EFA', flexShrink: 0 }}>{t.no}</span>
                  <RiskBadge risk={t.risk} />
                  <span style={{ fontSize: 11, color: '#555', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    {t.projectName || t.title}
                  </span>
                </a>
              )
            })}
          </div>
        )}
      </div>

      {/* 本周升级 */}
      <div style={{ background: '#fafafa', borderRadius: 10, border: '1px solid #ebebeb', padding: '12px 14px', flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 13, color: '#333' }}>{weekLabel}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button onClick={goPrevWeek} style={weekNavBtn}>‹</button>
            <span style={{ fontSize: 11, color: '#aaa' }}>{weekDays[0].slice(5)} – {weekDays[6].slice(5)}</span>
            <button
              onClick={goNextWeek} disabled={weekOffset >= 0}
              style={{ ...weekNavBtn, opacity: weekOffset >= 0 ? 0.3 : 1, cursor: weekOffset >= 0 ? 'default' : 'pointer' }}
            >›</button>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {weekByDay.map(({ date, tickets }, i) => {
            const isToday   = date === todayStr
            const isPast    = date < todayStr
            const isExpanded = expandedDay === date
            const maxRisk = tickets.length === 0 ? null
              : tickets.some(t => t.risk === 'HIGH') ? 'HIGH'
              : tickets.some(t => t.risk === 'MEDIUM') ? 'MEDIUM' : 'LOW'
            const cfg = maxRisk ? RISK_CONFIG[maxRisk] : null
            return (
              <div key={date}>
                <div
                  onClick={() => tickets.length > 0 && setExpandedDay(isExpanded ? null : date)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', borderRadius: 6,
                    background: isExpanded ? cfg.bg : isToday ? '#f0f4ff' : 'transparent',
                    opacity: isPast && !tickets.length ? 0.4 : 1,
                    cursor: tickets.length > 0 ? 'pointer' : 'default',
                    transition: 'background 0.15s',
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: isToday ? 700 : 400, color: isExpanded ? cfg.color : isToday ? '#636EFA' : '#aaa', width: 14, textAlign: 'center', flexShrink: 0 }}>
                    {DAY_LABEL[i]}
                  </span>
                  <span style={{ fontSize: 11, color: isExpanded ? cfg.color : isToday ? '#636EFA' : '#bbb', width: 36, flexShrink: 0 }}>{date.slice(5)}</span>
                  {tickets.length === 0 ? (
                    <span style={{ fontSize: 11, color: '#e0e0e0' }}>—</span>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: cfg.color }}>{tickets.length}</span>
                      <span style={{ fontSize: 11, color: cfg.color }}>项</span>
                      {!isExpanded && tickets.slice(0, 3).map(t => (
                        <span key={t.no} style={{ fontSize: 10, padding: '1px 5px', borderRadius: 3, background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}` }}>
                          {t.apps?.[0]?.appCode || '—'}
                        </span>
                      ))}
                      {!isExpanded && tickets.length > 3 && <span style={{ fontSize: 10, color: '#aaa' }}>+{tickets.length - 3}</span>}
                    </div>
                  )}
                  {tickets.length > 0 && (
                    <span style={{ fontSize: 10, color: cfg.color, marginLeft: 'auto', flexShrink: 0 }}>{isExpanded ? '▲' : '▼'}</span>
                  )}
                </div>
                {isExpanded && (
                  <div style={{ marginTop: 4, marginBottom: 4, display: 'flex', flexDirection: 'column', gap: 4, paddingLeft: 4 }}>
                    {tickets.map(t => {
                      const isDone = t.stage === 'Completed'
                      return (
                        <a key={t.no} href={t.id ? upgradeUrl(t.id) : undefined} target="_blank" rel="noopener noreferrer"
                          style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 6, background: '#fff', border: `1px solid ${cfg.border}`, overflowX: 'auto' }}
                          onMouseEnter={e => { if (t.id) e.currentTarget.style.background = '#f8f8ff' }}
                          onMouseLeave={e => { e.currentTarget.style.background = '#fff' }}
                        >
                          <span style={{ fontFamily: 'monospace', fontSize: 11, color: isDone ? '#bbb' : '#636EFA', flexShrink: 0 }}>{t.no}</span>
                          <RiskBadge risk={t.risk} />
                          <span style={{ fontSize: 11, color: '#555', whiteSpace: 'nowrap', flexShrink: 0 }}>{t.projectName || t.title}</span>
                        </a>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ── 月历网格 ──────────────────────────────────────────────────────────────────

function UpgradeCalendar({ calendar, selectedDay, onDaySelect }) {
  if (!calendar?.length) return null

  const today = new Date().toISOString().slice(0, 10)
  const firstDate = new Date(calendar[0].date + 'T12:00:00')
  const firstDow = new Date(firstDate.getFullYear(), firstDate.getMonth(), 1).getDay()
  const weekLabels = ['日', '一', '二', '三', '四', '五', '六']
  const cells = [...Array(firstDow).fill(null), ...calendar]

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 5, marginBottom: 5 }}>
        {weekLabels.map((w, i) => (
          <div key={w} style={{ textAlign: 'center', fontSize: 11, fontWeight: 500, color: i === 0 || i === 6 ? '#f5a623' : '#aaa', padding: '3px 0' }}>周{w}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 5 }}>
        {cells.map((day, i) => {
          if (!day) return <div key={`e-${i}`} />
          const isToday    = day.date === today
          const isSelected = selectedDay?.date === day.date
          const isPast     = day.date < today
          const count = day.tickets.length
          const maxRisk = count === 0 ? null
            : day.tickets.some(t => t.risk === 'HIGH') ? 'HIGH'
            : day.tickets.some(t => t.risk === 'MEDIUM') ? 'MEDIUM' : 'LOW'
          const cfg = maxRisk ? RISK_CONFIG[maxRisk] : null
          const dayNum = parseInt(day.date.slice(8))
          const dow = new Date(day.date + 'T12:00:00').getDay()
          const isWeekend = dow === 0 || dow === 6
          return (
            <div key={day.date}
              onClick={() => count > 0 && onDaySelect(isSelected ? null : day)}
              style={{
                minHeight: 58, borderRadius: 8, padding: '6px 8px',
                cursor: count > 0 ? 'pointer' : 'default',
                background: isSelected ? cfg.bg : count > 0 ? cfg.bg + 'cc' : (isPast ? '#f9f9f9' : '#fafafa'),
                border: `1.5px solid ${isSelected ? cfg.color : isToday ? '#636EFA' : count > 0 ? cfg.border : '#ebebeb'}`,
                opacity: isPast && !count ? 0.5 : 1,
                transition: 'border-color 0.15s, opacity 0.15s',
                position: 'relative',
              }}
            >
              <div style={{ fontSize: 13, fontWeight: isToday ? 700 : 500, lineHeight: 1, color: isToday ? '#636EFA' : isWeekend ? '#f5a623' : count > 0 ? cfg.color : '#bbb' }}>{dayNum}</div>
              {count > 0 && <div style={{ position: 'absolute', bottom: 6, right: 8, fontSize: 15, fontWeight: 700, color: cfg.color }}>{count}</div>}
              {isToday && <div style={{ position: 'absolute', top: 5, right: 7, width: 5, height: 5, borderRadius: '50%', background: '#636EFA' }} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── 日历区域（含今日/本周面板 + 月历 + 明细面板）────────────────────────────

function CalendarSection({ upgradeList, year }) {
  const [selectedDay, setSelectedDay] = useState(null)
  const [viewMonth, setViewMonth] = useState(
    year === CURRENT_YEAR ? CURRENT_MONTH : 1
  )

  useEffect(() => {
    setViewMonth(year === CURRENT_YEAR ? CURRENT_MONTH : 1)
    setSelectedDay(null)
  }, [year])

  const maxMonth = year === CURRENT_YEAR ? CURRENT_MONTH : 12

  const computedCalendar = useMemo(
    () => buildCalendarForMonth(upgradeList, year, viewMonth),
    [upgradeList, year, viewMonth]
  )

  const goPrev = () => { if (viewMonth > 1) { setViewMonth(m => m - 1); setSelectedDay(null) } }
  const goNext = () => { if (viewMonth < maxMonth) { setViewMonth(m => m + 1); setSelectedDay(null) } }

  return (
    <div>
      {/* 卡片标题 */}
      <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14, color: '#333' }}>
        {year}年{viewMonth}月升级日历
        <span style={{ fontSize: 12, color: '#aaa', fontWeight: 400, marginLeft: 8 }}>数字=当天升级数，颜色=最高风险等级</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '4fr 6fr', gap: 20, alignItems: 'stretch' }}>
        <TodayWeekPanel upgradeList={upgradeList} />
        <div>
          {/* 月份切换 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <button
              onClick={goPrev} disabled={viewMonth === 1}
              style={{ ...monthNavBtn, opacity: viewMonth === 1 ? 0.3 : 1, cursor: viewMonth === 1 ? 'default' : 'pointer' }}
            >‹</button>
            <span style={{ fontWeight: 600, fontSize: 13, color: '#333', minWidth: 78, textAlign: 'center' }}>
              {year}年{viewMonth}月
            </span>
            <button
              onClick={goNext} disabled={viewMonth >= maxMonth}
              style={{ ...monthNavBtn, opacity: viewMonth >= maxMonth ? 0.3 : 1, cursor: viewMonth >= maxMonth ? 'default' : 'pointer' }}
            >›</button>
          </div>
          <UpgradeCalendar calendar={computedCalendar} selectedDay={selectedDay} onDaySelect={setSelectedDay} />
        </div>
      </div>

      {selectedDay && (
        <div style={{ marginTop: 14, border: '1px solid #e8e8e8', borderRadius: 8, background: '#fafcff', overflow: 'hidden' }}>
          <div style={{ padding: '10px 16px', borderBottom: '1px solid #e8e8e8', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 600, fontSize: 13, color: '#333' }}>{selectedDay.date} · {selectedDay.tickets.length} 项升级</span>
            <button onClick={() => setSelectedDay(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#aaa', fontSize: 16, lineHeight: 1 }}>✕</button>
          </div>
          {selectedDay.tickets.map((t, i) => (
            <a key={i} href={t.id ? upgradeUrl(t.id) : undefined} target="_blank" rel="noopener noreferrer"
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: i < selectedDay.tickets.length - 1 ? '1px solid #f0f0f0' : 'none', textDecoration: 'none', color: 'inherit', background: '#fafcff', transition: 'background 0.12s', cursor: t.id ? 'pointer' : 'default' }}
              onMouseEnter={e => { if (t.id) e.currentTarget.style.background = '#f0f4ff' }}
              onMouseLeave={e => { e.currentTarget.style.background = '#fafcff' }}
            >
              <span style={{ fontFamily: 'monospace', fontSize: 12, color: t.stage === 'Completed' ? '#bbb' : '#636EFA', flexShrink: 0 }}>{t.no}</span>
              <RiskBadge risk={t.risk} />
              <StageBadge stage={t.stage} />
              {t.isSa && <span style={{ fontSize: 10, color: '#636EFA', fontWeight: 700, background: '#f0f2ff', padding: '1px 6px', borderRadius: 4, flexShrink: 0 }}>SA</span>}
              <span style={{ fontSize: 13, color: '#333', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{t.projectName || t.title}</span>
              {t.apps?.length > 0 && t.apps.map(a => (
                <span key={a} style={{ fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#f0f2ff', color: '#636EFA', fontWeight: 500, flexShrink: 0 }}>{a}</span>
              ))}
              {t.id && <span style={{ color: '#bbb', fontSize: 16, flexShrink: 0 }}>›</span>}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Activity Feed ─────────────────────────────────────────────────────────────

function ActivityFeed({ feed }) {
  if (!feed?.length) return <div style={{ color: '#aaa', padding: 16, textAlign: 'center' }}>暂无动态</div>

  const stageColor = {
    '打包准备': '#636EFA', '公司仿真': '#AB63FA', '公司仿真测试': '#19D3F3',
    '现场仿真': '#FFA15A', '现场生产部署': '#FF6692', '已完成': '#00b87a', '草稿': '#aaa',
  }

  return (
    <div style={{ maxHeight: 320, overflowY: 'auto' }}>
      {feed.map((item, i) => {
        const color = stageColor[item.stage] || '#888'
        const content = (
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, color: '#333', marginBottom: 2 }}>
              <span style={{ fontWeight: 500 }}>{item.projectName || item.title || item.no}</span>
              {' '}<span style={{
                display: 'inline-block', padding: '1px 6px', borderRadius: 4,
                fontSize: 11, background: color + '18', color,
              }}>{item.stage}</span>
            </div>
            <div style={{ fontSize: 11, color: '#999' }}>{item.actionDateStr}</div>
          </div>
        )
        return (
          <div key={i} style={{
            display: 'flex', gap: 10, padding: '8px 0',
            borderBottom: i < feed.length - 1 ? '1px solid #f0f0f0' : 'none',
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 3 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
              {i < feed.length - 1 && <div style={{ width: 1, flex: 1, background: '#e8e8e8', marginTop: 3 }} />}
            </div>
            {item.ticketId ? (
              <a href={upgradeUrl(item.ticketId)} target="_blank" rel="noopener noreferrer"
                style={{ flex: 1, textDecoration: 'none', cursor: 'pointer' }}
                onMouseEnter={e => e.currentTarget.style.opacity = '0.7'}
                onMouseLeave={e => e.currentTarget.style.opacity = '1'}
              >{content}</a>
            ) : content}
          </div>
        )
      })}
    </div>
  )
}

// ── 各软件成功率 ──────────────────────────────────────────────────────────────

function AppSuccessRates({ data, onAppClick }) {
  if (!data?.length) return null
  return (
    <div>
      <div style={{ fontSize: 11, color: '#aaa', marginBottom: 10 }}>
        成功率 = 部署结果与业务验证均通过 / 已完成次数
      </div>
      {data.map(item => (
        <div key={item.appCode} style={{ marginBottom: 10, cursor: onAppClick ? 'pointer' : 'default' }}
          onClick={() => onAppClick?.(item.appCode)}
          onMouseEnter={e => { if (onAppClick) e.currentTarget.style.opacity = '0.75' }}
          onMouseLeave={e => { e.currentTarget.style.opacity = '1' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span style={{ fontWeight: 500, color: '#444' }}>{item.appCode}</span>
            <span style={{ color: item.successRate >= 90 ? '#00b87a' : item.successRate >= 70 ? '#f5a623' : '#ef553b', fontWeight: 600 }}>
              {item.successRate}%
              <span style={{ color: '#aaa', fontWeight: 400, marginLeft: 4 }}>({item.completed}次)</span>
            </span>
          </div>
          <div style={{ height: 6, background: '#f0f0f0', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{
              height: '100%', borderRadius: 3,
              width: `${item.successRate}%`,
              background: item.successRate >= 90 ? '#00b87a' : item.successRate >= 70 ? '#f5a623' : '#ef553b',
              transition: 'width 0.6s ease',
            }} />
          </div>
        </div>
      ))}
      <div style={{ marginTop: 10, fontSize: 11, color: '#bbb' }}>仅展示年度内已完成 ≥3 次的软件，按完成次数排序</div>
    </div>
  )
}

// ── 月度趋势图 ────────────────────────────────────────────────────────────────

// 图表 trace 索引 → 内部 stage 键（IN_PROGRESS 表示所有进行中阶段）
const TREND_TRACE_STAGE = ['Completed', 'IN_PROGRESS', 'Cancel']
const TREND_CATEGORIES = [
  { key: 'completed',  label: '已完成', color: '#00b87a' },
  { key: 'inProgress', label: '进行中', color: '#636EFA' },
  { key: 'cancelled',  label: '已取消', color: '#aaaaaa' },
]

function MonthlyTrendChart({ trend, onSegmentClick }) {
  const containerRef = useRef(null)
  const uid = useRef(`mtc-${Math.random().toString(36).slice(2, 8)}`)
  const [graphDiv, setGraphDiv] = useState(null)
  const [tooltipData, setTooltipData] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })

  const months = useMemo(() => (trend || []).map(t => t.month), [trend])
  const monthTotals = useMemo(() => {
    const totals = {}
    ;(trend || []).forEach(t => {
      totals[t.month] = (t.completed || 0) + (t.inProgress || 0) + (t.cancelled || 0)
    })
    return totals
  }, [trend])

  useEffect(() => {
    if (!graphDiv || !trend?.length) return
    const handleHover = (eventData) => {
      const points = eventData?.points
      if (!points?.length) return
      const month = points[0]?.x
      if (!month) return
      const nativeEvent = eventData?.event
      if (containerRef.current && nativeEvent?.clientX != null) {
        const rect = containerRef.current.getBoundingClientRect()
        setTooltipPos({
          x: Math.min(Math.max(10, nativeEvent.clientX - rect.left + 16), rect.width - 230),
          y: Math.min(Math.max(10, nativeEvent.clientY - rect.top - 10), rect.height - 80),
        })
      }
      const entry = trend.find(t => t.month === month) || {}
      const total = monthTotals[month] || 0
      const items = TREND_CATEGORIES
        .map(c => ({ label: c.label, color: c.color, count: entry[c.key] || 0 }))
        .filter(c => c.count > 0)
      setTooltipData({ month, total, items })
    }
    const handleUnhover = () => setTooltipData(null)
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, trend, monthTotals])

  if (!trend?.length) return null

  return (
    <div ref={containerRef} id={uid.current} style={{ position: 'relative' }}
      onMouseMove={e => {
        if (!tooltipData || !containerRef.current) return
        const rect = containerRef.current.getBoundingClientRect()
        setTooltipPos({
          x: Math.min(Math.max(10, e.clientX - rect.left + 16), rect.width - 230),
          y: Math.min(Math.max(10, e.clientY - rect.top - 10), rect.height - 80),
        })
      }}
    >
      <style>{`#${uid.current} .hoverlayer { visibility: hidden !important; }`}</style>
      <AutoPlot
        data={[
          { x: months, y: trend.map(t => t.completed),  name: '已完成', type: 'bar', marker: { color: '#00b87a' }, hovertemplate: '<extra></extra>' },
          { x: months, y: trend.map(t => t.inProgress), name: '进行中', type: 'bar', marker: { color: '#636EFA' }, hovertemplate: '<extra></extra>' },
          { x: months, y: trend.map(t => t.cancelled),  name: '已取消', type: 'bar', marker: { color: '#e8e8e8' }, hovertemplate: '<extra></extra>' },
        ]}
        layout={{
          barmode: 'stack', height: 320, margin: { t: 8, r: 8, b: 56, l: 36 },
          paper_bgcolor: 'transparent', plot_bgcolor: 'transparent',
          legend: { orientation: 'h', y: -0.18, x: 0.5, xanchor: 'center', font: { size: 11 } },
          xaxis: { type: 'category', tickfont: { size: 11 }, tickangle: 0 },
          yaxis: { tickfont: { size: 11 }, gridcolor: '#f0f0f0' },
          hovermode: 'closest',
        }}
        config={{ displayModeBar: false, responsive: true }}
        style={{ cursor: 'pointer' }}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
        onClick={onSegmentClick ? (event) => {
          if (!event.points?.length) return
          const pt = event.points[0]
          onSegmentClick(pt.x, TREND_TRACE_STAGE[pt.curveNumber])
        } : undefined}
      />
      {tooltipData && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', zIndex: 100, minWidth: 200, fontSize: 12,
        }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, paddingBottom: 5, borderBottom: '1px solid #eee' }}>
            {tooltipData.month}&nbsp;&nbsp;合计：{tooltipData.total} 项
          </div>
          {tooltipData.items.map(item => (
            <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 6, lineHeight: '20px' }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: item.color, flexShrink: 0 }} />
              <span>{item.label}：{item.count} 项 · {((item.count / (tooltipData.total || 1)) * 100).toFixed(1)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── 风险分布饼图 ──────────────────────────────────────────────────────────────

function RiskDonut({ byRisk, onSegmentClick }) {
  const containerRef = useRef(null)
  const [graphDiv, setGraphDiv] = useState(null)
  const [hoveredSlice, setHoveredSlice] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })
  const hoveredSliceRef = useRef(null)

  const { keys, labels, values, colors, total } = useMemo(() => {
    if (!byRisk) return { keys: [], labels: [], values: [], colors: [], total: 0 }
    const order = ['LOW', 'MEDIUM', 'HIGH']
    const keys = order.filter(k => byRisk[k] > 0)
    const values = keys.map(k => byRisk[k])
    return {
      keys,
      labels: keys.map(k => RISK_CONFIG[k].label),
      values,
      colors: keys.map(k => RISK_CONFIG[k].color),
      total: values.reduce((s, v) => s + v, 0),
    }
  }, [byRisk])

  const updatePos = (clientX, clientY) => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const gap = 16
    setTooltipPos({
      x: Math.min(Math.max(clientX - rect.left + gap, gap), Math.max(gap, rect.width - 190 - gap)),
      y: Math.min(Math.max(clientY - rect.top + gap, gap),  Math.max(gap, rect.height - 70 - gap)),
    })
  }

  useEffect(() => {
    const onMove = (e) => { if (hoveredSliceRef.current) updatePos(e.clientX, e.clientY) }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  useEffect(() => {
    if (!graphDiv) return
    const handleHover = (eventData) => {
      const point = eventData?.points?.[0]
      const idx = point?.pointNumber ?? point?.pointIndex
      if (idx == null) return
      const slice = { label: point.label, value: point.value, color: colors[idx] || '#aaa' }
      hoveredSliceRef.current = slice
      setHoveredSlice(slice)
      const ev = eventData?.event
      if (ev?.clientX != null) updatePos(ev.clientX, ev.clientY)
    }
    const handleUnhover = () => { hoveredSliceRef.current = null; setHoveredSlice(null) }
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, colors])

  if (!byRisk) return null

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <AutoPlot
        data={[{ type: 'pie', hole: 0.6, labels, values, marker: { colors }, textinfo: 'percent', textfont: { size: 11 }, hoverinfo: 'none' }]}
        layout={{
          height: 185, margin: { t: 8, r: 8, b: 8, l: 8 },
          paper_bgcolor: 'transparent',
          showlegend: false,
        }}
        config={{ displayModeBar: false, responsive: true }}
        style={{ cursor: onSegmentClick ? 'pointer' : 'default' }}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
        onClick={onSegmentClick ? (event) => {
          if (!event.points?.length) return
          const label = event.points[0].label
          const key = keys.find(k => RISK_CONFIG[k].label === label)
          if (key) onSegmentClick(key)
        } : undefined}
      />
      <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, color: '#444', marginTop: 8, paddingBottom: 6 }}>
        {keys.map((k, i) => (
          <span key={k} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: colors[i], flexShrink: 0 }} />
            {RISK_CONFIG[k].label}
          </span>
        ))}
      </div>
      {hoveredSlice && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          borderTop: `3px solid ${hoveredSlice.color}`,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', minWidth: 160, zIndex: 100,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 3 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: hoveredSlice.color, flexShrink: 0 }} />
            <span style={{ fontSize: 13, fontWeight: 700, color: '#1a1a1a' }}>{hoveredSlice.label}</span>
          </div>
          <div style={{ fontSize: 12, color: '#555', paddingLeft: 17 }}>
            {hoveredSlice.value} 项&nbsp;·&nbsp;{((hoveredSlice.value / (total || 1)) * 100).toFixed(1)}%
          </div>
        </div>
      )}
    </div>
  )
}

// ── 大区分布饼图 ──────────────────────────────────────────────────────────────

function RegionDonut({ byRegion, onSegmentClick }) {
  const containerRef = useRef(null)
  const [graphDiv, setGraphDiv] = useState(null)
  const [hoveredSlice, setHoveredSlice] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })
  const hoveredSliceRef = useRef(null)

  const { labels, values, colors, total } = useMemo(() => {
    if (!byRegion) return { labels: [], values: [], colors: [], total: 0 }
    const entries = Object.entries(byRegion).sort((a, b) => b[1] - a[1])
    const values = entries.map(([, v]) => v)
    return {
      labels: entries.map(([r]) => r),
      values,
      colors: entries.map(([r]) => REGION_COLOR[r] || '#aaa'),
      total: values.reduce((s, v) => s + v, 0),
    }
  }, [byRegion])

  const updatePos = (clientX, clientY) => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const gap = 16
    setTooltipPos({
      x: Math.min(Math.max(clientX - rect.left + gap, gap), Math.max(gap, rect.width - 190 - gap)),
      y: Math.min(Math.max(clientY - rect.top + gap, gap),  Math.max(gap, rect.height - 70 - gap)),
    })
  }

  useEffect(() => {
    const onMove = (e) => { if (hoveredSliceRef.current) updatePos(e.clientX, e.clientY) }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  useEffect(() => {
    if (!graphDiv) return
    const handleHover = (eventData) => {
      const point = eventData?.points?.[0]
      const idx = point?.pointNumber ?? point?.pointIndex
      if (idx == null) return
      const slice = { label: point.label, value: point.value, color: colors[idx] || '#aaa' }
      hoveredSliceRef.current = slice
      setHoveredSlice(slice)
      const ev = eventData?.event
      if (ev?.clientX != null) updatePos(ev.clientX, ev.clientY)
    }
    const handleUnhover = () => { hoveredSliceRef.current = null; setHoveredSlice(null) }
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, colors])

  if (!byRegion) return null

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <AutoPlot
        data={[{ type: 'pie', hole: 0.6, labels, values, marker: { colors }, textinfo: 'percent', textfont: { size: 11 }, hoverinfo: 'none' }]}
        layout={{
          height: 185, margin: { t: 8, r: 8, b: 8, l: 8 },
          paper_bgcolor: 'transparent',
          showlegend: false,
        }}
        config={{ displayModeBar: false, responsive: true }}
        style={{ cursor: onSegmentClick ? 'pointer' : 'default' }}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
        onClick={onSegmentClick ? (event) => {
          if (!event.points?.length) return
          onSegmentClick(event.points[0].label)
        } : undefined}
      />
      <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, color: '#444', marginTop: 8, paddingBottom: 6 }}>
        {labels.map((label, i) => (
          <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: colors[i], flexShrink: 0 }} />
            {label}
          </span>
        ))}
      </div>
      {hoveredSlice && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          borderTop: `3px solid ${hoveredSlice.color}`,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', minWidth: 160, zIndex: 100,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 3 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: hoveredSlice.color, flexShrink: 0 }} />
            <span style={{ fontSize: 13, fontWeight: 700, color: '#1a1a1a' }}>{hoveredSlice.label}</span>
          </div>
          <div style={{ fontSize: 12, color: '#555', paddingLeft: 17 }}>
            {hoveredSlice.value} 项&nbsp;·&nbsp;{((hoveredSlice.value / (total || 1)) * 100).toFixed(1)}%
          </div>
        </div>
      )}
    </div>
  )
}

// ── 升级列表 ──────────────────────────────────────────────────────────────────

function UpgradeTable({ list, year, initMonth = '', initStage = '', initRisk = '', initRegion = '', initApp = '' }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [filterStage, setFilterStage] = useState(initStage)
  const [filterMonth, setFilterMonth] = useState(initMonth)
  const [filterRisk, setFilterRisk]   = useState(initRisk)
  const [filterRegion, setFilterRegion] = useState(initRegion)
  const [filterSa, setFilterSa] = useState('')
  const [filterText, setFilterText] = useState(initApp)

  const months = useMemo(() =>
    [...new Set((list || []).map(t => t.scheduleMonth).filter(Boolean))].sort()
  , [list])

  const filtered = useMemo(() => {
    let r = list || []
    if (filterMonth) r = r.filter(t => t.scheduleMonth === filterMonth)
    if (filterStage === 'IN_PROGRESS') r = r.filter(t => !['Completed', 'Cancel'].includes(t.stage))
    else if (filterStage) r = r.filter(t => t.stage === filterStage)
    if (filterRisk)   r = r.filter(t => t.risk === filterRisk)
    if (filterRegion) r = r.filter(t => t.region === filterRegion)
    if (filterSa === 'SA')  r = r.filter(t => t.isSa)
    if (filterSa === 'NSA') r = r.filter(t => !t.isSa)
    if (filterText.trim()) {
      const q = filterText.trim().toLowerCase()
      r = r.filter(t =>
        (t.no || '').toLowerCase().includes(q) ||
        (t.projectName || '').toLowerCase().includes(q) ||
        (t.projectCode || '').toLowerCase().includes(q) ||
        (t.apps || []).some(a => (a.appCode || '').toLowerCase().includes(q))
      )
    }
    return r
  }, [list, filterMonth, filterStage, filterRisk, filterRegion, filterSa, filterText])

  const total = filtered.length
  const totalPages = Math.ceil(total / pageSize)
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize)
  const startIdx = (page - 1) * pageSize + 1
  const endIdx = Math.min(page * pageSize, total)

  const selStyle = {
    padding: '4px 10px', borderRadius: 6, border: '1px solid #e0e0e0',
    fontSize: 12, background: '#fafafa', cursor: 'pointer',
  }

  const exportCSV = () => {
    const headers = ['工单号','项目名称','大区','软件','计划日期','阶段','风险','SA','部署结果','业务验证']
    const rows = filtered.map(t => [
      t.no,
      t.projectName || t.projectCode || '',
      t.region || '',
      (t.apps || []).map(a => a.appCode).join('/'),
      t.scheduleDate || '',
      STAGE_CONFIG[t.stage]?.label || t.stage || '',
      RISK_CONFIG[t.risk]?.label || t.risk || '',
      t.isSa ? 'SA' : '非SA',
      t.deployResult === 'SUCCESS' ? '成功' : t.deployResult === 'FAIL' ? '失败' : '',
      t.businessResult === 'SUCCESS' ? '成功' : t.businessResult === 'FAIL' ? '失败' : '',
    ])
    const csv = [headers, ...rows]
      .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `升级工单_${year}年_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      {/* 搜索 + 筛选栏 */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          value={filterText}
          onChange={e => { setFilterText(e.target.value); setPage(1) }}
          placeholder="搜索工单号 / 项目名…"
          style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #e0e0e0', fontSize: 12, background: '#fafafa', width: 180 }}
        />
        <select style={selStyle} value={filterMonth} onChange={e => { setFilterMonth(e.target.value); setPage(1) }}>
          <option value="">全部月份</option>
          {months.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <select style={selStyle} value={filterStage} onChange={e => { setFilterStage(e.target.value); setPage(1) }}>
          <option value="">全部阶段</option>
          <option value="IN_PROGRESS">进行中（全部）</option>
          {Object.entries(STAGE_CONFIG).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select style={selStyle} value={filterRisk} onChange={e => { setFilterRisk(e.target.value); setPage(1) }}>
          <option value="">全部风险</option>
          {Object.entries(RISK_CONFIG).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select style={selStyle} value={filterRegion} onChange={e => { setFilterRegion(e.target.value); setPage(1) }}>
          <option value="">全部大区</option>
          {['CN','AP','EU','US'].map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        <select style={selStyle} value={filterSa} onChange={e => { setFilterSa(e.target.value); setPage(1) }}>
          <option value="">SA/非SA</option>
          <option value="SA">SA 项目</option>
          <option value="NSA">非SA 项目</option>
        </select>
        <span style={{ fontSize: 12, color: '#999', marginLeft: 4 }}>共 {total} 条</span>
        {(filterMonth || filterStage || filterRisk || filterRegion || filterSa || filterText) && (
          <button
            onClick={() => { setFilterMonth(''); setFilterStage(''); setFilterRisk(''); setFilterRegion(''); setFilterSa(''); setFilterText(''); setPage(1) }}
            style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #f0a0a0', fontSize: 12, background: '#fff5f5', cursor: 'pointer', color: '#d0504f' }}
          >✕ 清除筛选</button>
        )}
        <button
          onClick={exportCSV}
          style={{ marginLeft: 'auto', padding: '4px 12px', borderRadius: 6, border: '1px solid #d0d0d0', fontSize: 12, background: '#fafafa', cursor: 'pointer', color: '#555', display: 'flex', alignItems: 'center', gap: 4 }}
        >
          ↓ 导出 CSV
        </button>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafafa' }}>
              {['工单号','项目','大区','软件','计划日期','阶段','风险','SA','部署结果','业务验证'].map(h => (
                <th key={h} style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '2px solid #e8e8e8', fontWeight: 600, color: '#666', fontSize: 12, whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.map((t, i) => (
              <tr key={t.no} style={{ background: i % 2 === 0 ? '#fff' : '#fafcff' }}>
                <td style={td}><TicketLink no={t.no} id={t.id} done={t.stage === 'Completed'} /></td>
                <td style={{ ...td, maxWidth: 200 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.projectName}>{t.projectName || t.projectCode}</div></td>
                <td style={td}><span style={{ color: REGION_COLOR[t.region] || '#888', fontWeight: 600, fontSize: 12 }}>{t.region || '—'}</span></td>
                <td style={td}>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {(t.apps || []).map(a => (
                      <span key={a.appCode} style={{ fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#f0f2ff', color: '#636EFA', fontWeight: 500 }}>{a.appCode}</span>
                    ))}
                  </div>
                </td>
                <td style={{ ...td, whiteSpace: 'nowrap', color: '#666' }}>{t.scheduleDate || '—'}</td>
                <td style={td}><StageBadge stage={t.stage} /></td>
                <td style={td}><RiskBadge risk={t.risk} /></td>
                <td style={{ ...td, textAlign: 'center' }}>
                  {t.isSa ? <span style={{ color: '#636EFA', fontWeight: 700, fontSize: 12 }}>SA</span> : <span style={{ color: '#ccc', fontSize: 12 }}>—</span>}
                </td>
                <td style={td}><ResultDot result={t.deployResult} /></td>
                <td style={td}><ResultDot result={t.businessResult} /></td>
              </tr>
            ))}
            {paged.length === 0 && (
              <tr><td colSpan={10} style={{ padding: 24, textAlign: 'center', color: '#aaa' }}>暂无数据</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
        <div style={{ fontSize: 12, color: '#aaa' }}>
          {total > 0 ? `显示第 ${startIdx}–${endIdx} 条，共 ${total} 条` : ''}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#999' }}>每页</span>
          <select
            value={pageSize}
            onChange={e => { setPageSize(Number(e.target.value)); setPage(1) }}
            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #e0e0e0', fontSize: 12, background: '#fafafa', cursor: 'pointer' }}
          >
            {[10, 20, 50].map(n => <option key={n} value={n}>{n} 条</option>)}
          </select>
          {totalPages > 1 && (
            <>
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} style={pgBtn}>上一页</button>
              <span style={{ fontSize: 12, color: '#666' }}>{page} / {totalPages}</span>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} style={pgBtn}>下一页</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── 特殊明细表 ────────────────────────────────────────────────────────────────

function SpecialCasesTable({ cases }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const filtered = useMemo(() => {
    if (!search.trim()) return cases || []
    const q = search.trim().toLowerCase()
    return (cases || []).filter(c =>
      (c.no || '').toLowerCase().includes(q) ||
      (c.projectName || '').toLowerCase().includes(q) ||
      (c.appCode || '').toLowerCase().includes(q) ||
      (c.component || '').toLowerCase().includes(q)
    )
  }, [cases, search])

  const totalPages = Math.ceil(filtered.length / pageSize)
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize)
  const startIdx = (page - 1) * pageSize + 1
  const endIdx = Math.min(page * pageSize, filtered.length)

  if (!cases?.length) return (
    <div style={{ padding: 32, textAlign: 'center', color: '#aaa' }}>暂无特殊情况</div>
  )
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <input
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
          placeholder="搜索工单号 / 项目 / 软件 / 组件…"
          style={{
            padding: '4px 12px', borderRadius: 6, border: '1px solid #e0e0e0',
            fontSize: 12, width: 260, background: '#fafafa',
          }}
        />
        <span style={{ fontSize: 12, color: '#999' }}>
          {search.trim() ? `${filtered.length} / ${cases.length} 条` : `共 ${cases.length} 条`}
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, color: '#999' }}>每页</span>
          <select
            value={pageSize}
            onChange={e => { setPageSize(Number(e.target.value)); setPage(1) }}
            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #e0e0e0', fontSize: 12, background: '#fafafa', cursor: 'pointer' }}
          >
            {[10, 20, 50].map(n => <option key={n} value={n}>{n} 条</option>)}
          </select>
        </div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: '#fafafa' }}>
            {['工单号','项目','计划日期','软件','当前Tag列表','升级Tag列表','异常原因'].map(h => (
              <th key={h} style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '2px solid #e8e8e8', fontWeight: 600, color: '#666', fontSize: 12, whiteSpace: 'nowrap' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {paged.map((c, i) => (
            <tr key={i} style={{ background: i % 2 === 0 ? '#fff' : '#fffbf5' }}>
              <td style={td}><TicketLink no={c.no} id={c.id} /></td>
              <td style={{ ...td, maxWidth: 180 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.projectName}>{c.projectName}</div></td>
              <td style={{ ...td, whiteSpace: 'nowrap', color: '#666' }}>{c.scheduleDate || '—'}</td>
              <td style={td}><span style={{ fontWeight: 600, color: '#636EFA' }}>{c.appCode}</span></td>
              <td style={{ ...td, maxWidth: 220 }}><pre style={{ margin: 0, fontFamily: 'monospace', fontSize: 11, color: '#888', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{c.currentTag}</pre></td>
              <td style={{ ...td, maxWidth: 220 }}><pre style={{ margin: 0, fontFamily: 'monospace', fontSize: 11, color: '#888', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{c.targetTag}</pre></td>
              <td style={{ ...td, minWidth: 160 }}><span style={{ color: '#f5a623', fontSize: 12 }}>⚠ {c.reason}</span></td>
            </tr>
          ))}
          {paged.length === 0 && (
            <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#aaa' }}>无匹配结果</td></tr>
          )}
        </tbody>
      </table>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
        <div style={{ fontSize: 12, color: '#aaa' }}>
          {filtered.length > 0 ? `显示第 ${startIdx}–${endIdx} 条，共 ${filtered.length} 条` : ''}
          {!search.trim() && <span>（不参与风险计算，按高风险保守处理）</span>}
        </div>
        {totalPages > 1 && (
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} style={pgBtn}>上一页</button>
            <span style={{ padding: '4px 12px', fontSize: 12, color: '#666' }}>{page} / {totalPages}</span>
            <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} style={pgBtn}>下一页</button>
          </div>
        )}
      </div>
    </div>
  )
}

// ── 进行中升级表 ──────────────────────────────────────────────────────────────

function InProgressTable({ list }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const totalPages = Math.ceil(list.length / pageSize)
  const paged = list.slice((page - 1) * pageSize, page * pageSize)
  const startIdx = (page - 1) * pageSize + 1
  const endIdx = Math.min(page * pageSize, list.length)

  return (
    <div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              {['工单号','项目','大区','软件','计划日期','阶段','风险','SA'].map(h => (
                <th key={h} style={{ padding: '7px 10px', textAlign: 'left', borderBottom: '2px solid #e8e8e8', fontWeight: 600, color: '#666', fontSize: 12, whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.map((t, i) => (
              <tr key={t.no} style={{ background: i % 2 === 0 ? '#fff' : '#fafcff' }}>
                <td style={td}><TicketLink no={t.no} id={t.id} done={t.stage === 'Completed'} /></td>
                <td style={{ ...td, maxWidth: 180 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.projectName}>{t.projectName || t.projectCode}</div></td>
                <td style={td}><span style={{ color: REGION_COLOR[t.region] || '#888', fontWeight: 600, fontSize: 12 }}>{t.region || '—'}</span></td>
                <td style={td}>
                  {(t.apps || []).map(a => (
                    <span key={a.appCode} style={{ marginRight: 4, fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#f0f2ff', color: '#636EFA', fontWeight: 500 }}>{a.appCode}</span>
                  ))}
                </td>
                <td style={{ ...td, whiteSpace: 'nowrap', color: '#666' }}>{t.scheduleDate || '—'}</td>
                <td style={td}><StageBadge stage={t.stage} /></td>
                <td style={td}><RiskBadge risk={t.risk} /></td>
                <td style={{ ...td, textAlign: 'center' }}>
                  {t.isSa ? <span style={{ color: '#636EFA', fontWeight: 700, fontSize: 12 }}>SA</span> : <span style={{ color: '#ccc' }}>—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
        <div style={{ fontSize: 12, color: '#aaa' }}>
          {list.length > 0 ? `显示第 ${startIdx}–${endIdx} 条，共 ${list.length} 条` : ''}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#999' }}>每页</span>
          <select
            value={pageSize}
            onChange={e => { setPageSize(Number(e.target.value)); setPage(1) }}
            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #e0e0e0', fontSize: 12, background: '#fafafa', cursor: 'pointer' }}
          >
            {[10, 20, 50].map(n => <option key={n} value={n}>{n} 条</option>)}
          </select>
          {totalPages > 1 && (
            <>
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} style={pgBtn}>上一页</button>
              <span style={{ fontSize: 12, color: '#666' }}>{page} / {totalPages}</span>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} style={pgBtn}>下一页</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── 内联样式常量 ──────────────────────────────────────────────────────────────

const td = { padding: '9px 10px', borderBottom: '1px solid #f0f0f0', verticalAlign: 'middle' }
const pgBtn = { padding: '4px 12px', fontSize: 12, borderRadius: 6, border: '1px solid #e0e0e0', background: '#fafafa', cursor: 'pointer' }
const monthNavBtn = { padding: '3px 11px', fontSize: 16, borderRadius: 6, border: '1px solid #e0e0e0', background: '#fafafa', lineHeight: 1.2 }
const weekNavBtn  = { padding: '1px 7px', fontSize: 13, borderRadius: 5, border: '1px solid #e0e0e0', background: '#fafafa', cursor: 'pointer', lineHeight: 1.4 }

const cardStyle = {
  background: '#fff', border: '1px solid #ebebeb', borderRadius: 10,
  padding: '16px 20px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
}

// ── 主组件 ────────────────────────────────────────────────────────────────────

export default function UpgradeDashboard() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState('overview') // overview | list | specials
  const [year, setYear] = useState(CURRENT_YEAR)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [listInitMonth, setListInitMonth] = useState('')
  const [listInitStage, setListInitStage] = useState('')
  const [listInitRisk, setListInitRisk] = useState('')
  const [listInitRegion, setListInitRegion] = useState('')
  const [listInitApp, setListInitApp] = useState('')
  const [listKey, setListKey] = useState(0)

  const jumpToList = ({ month = '', stage = '', risk = '', region = '', app = '' }) => {
    setListInitMonth(month)
    setListInitStage(stage)
    setListInitRisk(risk)
    setListInitRegion(region)
    setListInitApp(app)
    setListKey(k => k + 1)
    setTab('list')
  }

  const handleSegmentClick = (month, stage) => jumpToList({ month, stage })
  const handleRiskClick    = (risk)          => jumpToList({ risk })
  const handleRegionClick  = (region)        => jumpToList({ region })
  const handleAppClick     = (app)           => jumpToList({ app })

  const loadData = async (y) => {
    setLoading(true)
    setError(null)
    try {
      const d = await getUpgradeDashboard(y)
      setData(d)
      setLastUpdated(new Date())
    } catch (e) {
      setError('数据加载失败：' + (e.response?.data?.message || e.message))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData(year)
    const timer = setInterval(() => loadData(year), 5 * 60 * 1000)
    return () => clearInterval(timer)
  }, [year])

  const tabStyle = (key) => ({
    padding: '8px 18px', fontSize: 14, cursor: 'pointer', border: 'none', background: 'none',
    borderBottom: tab === key ? '2px solid #636EFA' : '2px solid transparent',
    color: tab === key ? '#636EFA' : '#666', fontWeight: tab === key ? 600 : 400,
    transition: 'all 0.15s',
  })

  if (loading) return <div style={{ padding: 48, textAlign: 'center', color: '#aaa' }}>加载中…</div>
  if (error)   return <div style={{ padding: 48, textAlign: 'center', color: '#ef553b' }}>{error}</div>
  if (!data)   return null

  const { overview, monthlyTrend, calendar, activityFeed, appSuccessRate, upgradeList, specialCases, packPrepareCases } = data

  const inProgressList = (upgradeList || []).filter(t => !['Completed', 'Cancel'].includes(t.stage))

  // SA / 非SA 分类统计（客户端计算）
  const saTotal     = (upgradeList || []).filter(t => t.isSa).length
  const nsaTotal    = (upgradeList || []).filter(t => !t.isSa).length
  const saCompleted = (upgradeList || []).filter(t => t.isSa && t.stage === 'Completed').length
  const nsaCompleted = (upgradeList || []).filter(t => !t.isSa && t.stage === 'Completed').length

  return (
    <div style={{ padding: '0 0 40px' }}>
      {/* 顶部年份 + tab 切换 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #ebebeb', marginBottom: 20, paddingBottom: 0 }}>
        <div style={{ display: 'flex' }}>
          <button style={tabStyle('overview')} onClick={() => setTab('overview')}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6, verticalAlign: 'middle' }}>
              <rect x="3" y="12" width="4" height="9"/><rect x="10" y="7" width="4" height="14"/><rect x="17" y="3" width="4" height="18"/>
            </svg>
            总览
          </button>
          <button style={tabStyle('list')} onClick={() => setTab('list')}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6, verticalAlign: 'middle' }}>
              <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="12" y2="17"/>
            </svg>
            升级计划
          </button>
          <button style={tabStyle('specials')} onClick={() => setTab('specials')}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6, verticalAlign: 'middle' }}>
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
            特殊明细
            {((specialCases?.length || 0) + (packPrepareCases?.length || 0)) > 0 && (
              <span style={{ marginLeft: 6, background: '#f5a623', color: '#fff', borderRadius: 10, padding: '1px 6px', fontSize: 11 }}>{(specialCases?.length || 0) + (packPrepareCases?.length || 0)}</span>
            )}
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingRight: 4, paddingBottom: 8 }}>
          {lastUpdated && (
            <span style={{ fontSize: 11, color: '#bbb' }}>
              更新于 {lastUpdated.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
          <button
            onClick={() => loadData(year)}
            disabled={loading}
            style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #e0e0e0', fontSize: 12, background: '#fafafa', cursor: loading ? 'not-allowed' : 'pointer', color: '#555' }}
          >
            {loading ? '加载中…' : '↻ 刷新'}
          </button>
          <span style={{ fontSize: 12, color: '#999' }}>年份</span>
          <select
            value={year}
            onChange={e => setYear(Number(e.target.value))}
            style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #e0e0e0', fontSize: 13, background: '#fafafa' }}
          >
            {[CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2].map(y => (
              <option key={y} value={y}>{y}年</option>
            ))}
          </select>
        </div>
      </div>

      {/* ── 总览页 ── */}
      {tab === 'overview' && (
        <div>
          {/* 指标卡 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 14, marginBottom: 12 }}>
            {[
              { label: '年度升级总量', value: overview.total,                    color: '#636EFA' },
              { label: '已完成',       value: overview.completed,                color: '#00b87a' },
              { label: '进行中',       value: overview.inProgress,               color: '#FFA15A' },
              { label: '已取消',       value: overview.cancelled,                color: '#999999' },
              { label: '完成成功率',   value: `${overview.successRate}%`,        color: '#19D3F3' },
            ].map(({ label, value, color }) => (
              <div key={label} style={{ background: color + '12', border: `1px solid ${color}35`, borderRadius: 10, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 4, height: 36, borderRadius: 2, background: color, flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#333', lineHeight: 1 }}>{value ?? '-'}</div>
                  <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>{label}</div>
                </div>
              </div>
            ))}
          </div>

          {/* SA / 非SA 细分 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 20 }}>
            {[
              { label: 'SA 项目', total: saTotal, completed: saCompleted, color: '#636EFA' },
              { label: '非SA 项目', total: nsaTotal, completed: nsaCompleted, color: '#00CC96' },
            ].map(({ label, total, completed, color }) => {
              const pct = total > 0 ? Math.round(completed / total * 100) : 0
              return (
                <div key={label} style={{ background: color + '08', border: `1px solid ${color}25`, borderRadius: 8, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 16 }}>
                  <div style={{ width: 3, height: 32, borderRadius: 2, background: color, flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: '#888', marginBottom: 2 }}>{label}</div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span style={{ fontSize: 18, fontWeight: 700, color: '#333' }}>{total}</span>
                      <span style={{ fontSize: 12, color: '#aaa' }}>总量</span>
                      <span style={{ fontSize: 14, fontWeight: 600, color: '#00b87a', marginLeft: 8 }}>{completed}</span>
                      <span style={{ fontSize: 12, color: '#aaa' }}>已完成</span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 20, fontWeight: 700, color }}>{pct}%</div>
                    <div style={{ fontSize: 11, color: '#aaa' }}>完成率</div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* 本月小卡片 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
            {[
              { label: '本月计划',   value: overview.monthTotal,        color: '#636EFA' },
              { label: '本月完成',   value: overview.monthCompleted,    color: '#00b87a' },
              { label: '本月进行中', value: overview.monthInProgress,   color: '#FFA15A' },
              { label: '本月取消',   value: overview.monthCancelled,    color: '#999999' },
            ].map(item => (
              <div key={item.label} style={{ background: item.color + '12', border: `1px solid ${item.color}35`, borderRadius: 10, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 4, height: 36, borderRadius: 2, background: item.color, flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#333', lineHeight: 1 }}>{item.value ?? 0}</div>
                  <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>{item.label}</div>
                </div>
              </div>
            ))}
          </div>

          {/* 升级日历 + 今日/本周 */}
          <div style={{ ...cardStyle, marginBottom: 16 }}>
            <CalendarSection upgradeList={upgradeList} year={year} />
          </div>

          {/* 月度趋势 + 活动 feed */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 16, marginBottom: 16 }}>
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#333' }}>月度升级趋势</div>
              <MonthlyTrendChart trend={monthlyTrend} onSegmentClick={handleSegmentClick} />
            </div>
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#333' }}>最新动态</div>
              <ActivityFeed feed={activityFeed} />
            </div>
          </div>

          {/* 软件成功率 + 风险分布 + 大区分布 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginBottom: 16 }}>
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#333' }}>本年度各软件升级成功率</div>
              <AppSuccessRates data={appSuccessRate} onAppClick={handleAppClick} />
            </div>
            <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: '#333' }}>风险等级分布</div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <RiskDonut byRisk={overview.byRisk} onSegmentClick={handleRiskClick} />
              </div>
            </div>
            <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: '#333' }}>大区分布（非取消）</div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <RegionDonut byRegion={overview.byRegion} onSegmentClick={handleRegionClick} />
              </div>
            </div>
          </div>

          {/* 进行中升级 */}
          {inProgressList.length > 0 && (
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#333' }}>
                当前进行中升级
                <span style={{ marginLeft: 8, background: '#FFA15A22', color: '#FFA15A', borderRadius: 10, padding: '2px 10px', fontSize: 12, fontWeight: 500 }}>{inProgressList.length} 项</span>
              </div>
              <InProgressTable list={inProgressList} />
            </div>
          )}
        </div>
      )}

      {/* ── 升级计划页 ── */}
      {tab === 'list' && (
        <div style={cardStyle}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14, color: '#333' }}>
            升级工单列表
            <span style={{ fontSize: 12, color: '#aaa', fontWeight: 400, marginLeft: 8 }}>{year}年度</span>
          </div>
          <UpgradeTable key={listKey} list={upgradeList} year={year} initMonth={listInitMonth} initStage={listInitStage} initRisk={listInitRisk} initRegion={listInitRegion} initApp={listInitApp} />
        </div>
      )}

      {/* ── 特殊明细页 ── */}
      {tab === 'specials' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 打包准备中 - 无目标tag */}
          {packPrepareCases?.length > 0 && (
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: '#636EFA' }}>
                打包准备中（目标tag待确认）
                <span style={{ marginLeft: 8, background: '#636EFA22', color: '#636EFA', borderRadius: 10, padding: '2px 8px', fontSize: 12, fontWeight: 500 }}>{packPrepareCases.length} 条</span>
              </div>
              <div style={{ fontSize: 12, color: '#aaa', marginBottom: 14 }}>
                以下工单处于打包准备阶段，已有当前版本tag但目标tag尚未填写，属正常现象，不参与风险评估。
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#f8f9ff' }}>
                    {['工单号', '项目', '软件', '升级日期', '当前版本tag'].map(h => (
                      <th key={h} style={{ padding: '8px 12px', textAlign: 'left', color: '#888', fontWeight: 500, borderBottom: '1px solid #eee' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {packPrepareCases.map((c, i) => (
                    <tr key={i} style={{ background: i % 2 === 0 ? '#fff' : '#fafcff' }}>
                      <td style={{ padding: '8px 12px', borderBottom: '1px solid #f5f5f5' }}><TicketLink no={c.no} id={c.id} /></td>
                      <td style={{ padding: '8px 12px', borderBottom: '1px solid #f5f5f5', maxWidth: 200 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.projectName}</div></td>
                      <td style={{ padding: '8px 12px', borderBottom: '1px solid #f5f5f5' }}><span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#f0f2ff', color: '#636EFA', fontWeight: 500 }}>{c.appCode}</span></td>
                      <td style={{ padding: '8px 12px', borderBottom: '1px solid #f5f5f5', color: '#888' }}>{c.scheduleDate || '—'}</td>
                      <td style={{ padding: '8px 12px', borderBottom: '1px solid #f5f5f5' }}><pre style={{ margin: 0, fontFamily: 'monospace', fontSize: 11, color: '#888', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{c.currentTag}</pre></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {/* 风险异常明细 */}
          <div style={cardStyle}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: '#333' }}>风险异常明细</div>
            <div style={{ fontSize: 12, color: '#aaa', marginBottom: 14 }}>
              以下条目因版本格式异常无法自动计算风险，不参与风险统计，建议人工确认。
            </div>
            <SpecialCasesTable cases={specialCases} />
          </div>
        </div>
      )}
    </div>
  )
}
