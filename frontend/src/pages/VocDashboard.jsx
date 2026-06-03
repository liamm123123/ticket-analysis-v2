import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { StatCard, ProgressBar } from '../components/Common'
import { AutoSizePlot } from '../components/Charts'
import {
  getSlaStats, getVocSkill,
  triggerVocClassify, cancelVocClassify, getVocClassifyStatus,
  getVocStats, getVocList, troubleshootVoc,
  getVocTreeContent, updateVocClassify,
} from '../api'
import { ticketUrl, currentMonth } from '../utils/colors'

// 固定色板：P1~P8 / R1~R8
const VOC_COLORS = {
  'P1': '#EF553B', 'P2': '#636EFA', 'P3': '#FFA15A', 'P4': '#19D3F3',
  'P5': '#00CC96', 'P6': '#AB63FA', 'P7': '#FECB52', 'P8': '#FF6692',
  'R1': '#EF553B', 'R2': '#636EFA', 'R3': '#FFA15A', 'R4': '#FF6692',
  'R5': '#19D3F3', 'R6': '#00CC96', 'R7': '#FECB52', 'R8': '#AB63FA',
}

function vocColor(code) {
  const prefix = (code || '').slice(0, 2)
  return VOC_COLORS[prefix] || '#999'
}

function blendWhite(hex, t) {
  if (!hex || hex[0] !== '#') return hex
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgb(${Math.round(r + (255 - r) * t)},${Math.round(g + (255 - g) * t)},${Math.round(b + (255 - b) * t)})`
}

function getDateRange(year, mon) {
  if (mon) {
    const [y, m] = mon.split('-').map(Number)
    const lastDay = new Date(y, m, 0).getDate()
    return { dateFrom: `${mon}-01`, dateTo: `${mon}-${String(lastDay).padStart(2, '0')}` }
  }
  return { dateFrom: `${year}-01-01`, dateTo: `${year}-12-31` }
}

function getPrevPeriod(year, mon) {
  if (mon) {
    const [y, m] = mon.split('-').map(Number)
    if (m === 1) return { year: String(y - 1), mon: `${y - 1}-12` }
    return { year, mon: `${y}-${String(m - 1).padStart(2, '0')}` }
  }
  return { year: String(Number(year) - 1), mon: '' }
}

// ── VocPieChart ────────────────────────────────────────────────────────────

function VocPieChart({ dist, mainKey, title, onSliceClick, height = 300 }) {
  const containerRef = useRef(null)
  const [graphDiv, setGraphDiv] = useState(null)
  const [hoveredSlice, setHoveredSlice] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })
  const hoveredSliceRef = useRef(null)

  const { labels, values, colors, total } = useMemo(() => {
    if (!dist?.length) return { labels: [], values: [], colors: [], total: 0 }
    const agg = {}
    dist.forEach(row => {
      const k = row[mainKey] || '未分类'
      agg[k] = (agg[k] || 0) + (row.cnt || 0)
    })
    const sorted = Object.entries(agg).sort((a, b) => b[1] - a[1])
    const values = sorted.map(e => e[1])
    return {
      labels: sorted.map(e => e[0]),
      values,
      colors: sorted.map(e => vocColor(e[0])),
      total: values.reduce((s, v) => s + v, 0),
    }
  }, [dist, mainKey])

  const updateTooltipPosition = (clientX, clientY) => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const gap = 16
    setTooltipPos({
      x: Math.min(Math.max(clientX - rect.left + gap, gap), rect.width - 210),
      y: Math.min(Math.max(clientY - rect.top + gap, gap), rect.height - 60),
    })
  }

  useEffect(() => {
    const onMove = (e) => { if (hoveredSliceRef.current) updateTooltipPosition(e.clientX, e.clientY) }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  useEffect(() => {
    if (!graphDiv) return
    const handleHover = (eventData) => {
      const point = eventData?.points?.[0]
      const idx = point?.pointNumber ?? point?.pointIndex
      if (idx == null) return
      const slice = {
        label: point.label,
        value: point.value,
        percent: total > 0 ? point.value / total : 0,
        color: colors[idx] || vocColor(point.label),
      }
      hoveredSliceRef.current = slice
      setHoveredSlice(slice)
      const nativeEvent = eventData?.event
      if (nativeEvent?.clientX != null) updateTooltipPosition(nativeEvent.clientX, nativeEvent.clientY)
    }
    const handleUnhover = () => { hoveredSliceRef.current = null; setHoveredSlice(null) }
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, colors, total])

  useEffect(() => {
    if (!graphDiv || !onSliceClick) return
    const handleClick = (eventData) => {
      const label = eventData?.points?.[0]?.label
      if (label) onSliceClick(label)
    }
    graphDiv.on?.('plotly_click', handleClick)
    return () => graphDiv.removeListener?.('plotly_click', handleClick)
  }, [graphDiv, onSliceClick])

  if (!labels.length) return <div style={{ color: '#ccc', textAlign: 'center', padding: 40, fontSize: 13 }}>暂无数据</div>

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <AutoSizePlot
        data={[{
          type: 'pie', hole: 0.42,
          labels, values,
          marker: { colors, line: { color: '#fff', width: 2 } },
          textinfo: 'percent',
          texttemplate: '%{percent:.1%}',
          insidetextorientation: 'radial',
          textfont: { size: 11, color: '#fff' },
          hoverinfo: 'none',
        }]}
        layout={{
          title: title ? { text: title, font: { size: 13 } } : undefined,
          height: height, margin: { t: title ? 36 : 10, b: 10, l: 10, r: 10 },
          showlegend: false, paper_bgcolor: 'white',
        }}
        style={{ cursor: onSliceClick ? 'pointer' : 'default' }}
        config={{ displayModeBar: false }}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
      />
      {hoveredSlice && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          borderTop: `3px solid ${hoveredSlice.color}`,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', minWidth: 180, zIndex: 100,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 3 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: hoveredSlice.color, flexShrink: 0 }} />
            <span style={{ fontSize: 13, fontWeight: 700, color: '#1a1a1a' }}>{hoveredSlice.label}</span>
          </div>
          <div style={{ fontSize: 12, color: '#555', paddingLeft: 17 }}>
            {hoveredSlice.value} 条 &nbsp;·&nbsp; {(hoveredSlice.percent * 100).toFixed(1)}%
          </div>
        </div>
      )}
    </div>
  )
}

// ── VocStackedBar ──────────────────────────────────────────────────────────

function VocStackedBar({ dist, mainKey, subKey, title, onBarClick }) {
  const containerRef = useRef(null)
  const uid = useRef(`vsb-${Math.random().toString(36).slice(2, 8)}`)
  const [graphDiv, setGraphDiv] = useState(null)
  const [tooltipData, setTooltipData] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })
  const [hoveredInfo, setHoveredInfo] = useState(null)

  const { traces, yCategories, numMains, subColorMap } = useMemo(() => {
    if (!dist?.length) return { traces: [], yCategories: [], numMains: 0, subColorMap: {} }
    const byMain = {}
    dist.forEach(row => {
      const m = row[mainKey] || '未分类'
      const s = row[subKey] || '未细分'
      if (!byMain[m]) byMain[m] = {}
      byMain[m][s] = (byMain[m][s] || 0) + (row.cnt || 0)
    })
    const mainKeys = Object.keys(byMain).sort((a, b) => {
      const ta = Object.values(byMain[a]).reduce((s, v) => s + v, 0)
      const tb = Object.values(byMain[b]).reduce((s, v) => s + v, 0)
      return tb - ta
    })
    const yLabels = mainKeys
    const yCategories = [...yLabels].reverse()
    const subColorMap = {}
    const traces = []
    mainKeys.forEach(main => {
      const mainColor = vocColor(main)
      const mainTotal = Object.values(byMain[main]).reduce((s, v) => s + v, 0)
      const subEntries = Object.entries(byMain[main]).sort((a, b) => b[1] - a[1])
      subEntries.forEach(([sub, count], idx) => {
        const t = subEntries.length <= 1 ? 0 : (idx / (subEntries.length - 1)) * 0.55
        const color = blendWhite(mainColor, t)
        subColorMap[`${main}|${sub}`] = color
        traces.push({
          type: 'bar',
          name: sub,
          x: mainKeys.map(m => m === main ? count : 0),
          y: yLabels,
          orientation: 'h',
          marker: { color, line: { color: '#fff', width: 1.5 } },
          customdata: mainKeys.map(m => m === main ? [sub, main] : null),
          hovertemplate: '<extra></extra>',
        })
      })
    })
    return { traces, yCategories, numMains: mainKeys.length, subColorMap }
  }, [dist, mainKey, subKey])

  useEffect(() => {
    if (!graphDiv) return
    const handleHover = (eventData) => {
      const points = eventData?.points || []
      if (!points.length) return
      // hovermode:'closest' — points[0] is the segment under cursor
      const point = points[0]
      const hoveredMain = point?.y
      if (!hoveredMain) return
      const nativeEvent = eventData?.event
      if (containerRef.current && nativeEvent?.clientX != null) {
        const rect = containerRef.current.getBoundingClientRect()
        setTooltipPos({
          x: Math.min(Math.max(10, nativeEvent.clientX - rect.left + 16), rect.width - 250),
          y: Math.min(Math.max(10, nativeEvent.clientY - rect.top - 10), rect.height - 60),
        })
      }
      // Build tooltip from all sub-traces for this main (closest gives only 1 point)
      const subItems = []
      traces.forEach(trace => {
        const mainIdx = trace.y.indexOf(hoveredMain)
        if (mainIdx >= 0) {
          const count = trace.x[mainIdx]
          if (count > 0 && Array.isArray(trace.customdata?.[mainIdx])) {
            subItems.push({
              name: trace.customdata[mainIdx][0],
              count,
              color: subColorMap[`${hoveredMain}|${trace.customdata[mainIdx][0]}`] || vocColor(hoveredMain),
            })
          }
        }
      })
      subItems.sort((a, b) => b.count - a.count)
      const total = subItems.reduce((s, i) => s + i.count, 0)
      setTooltipData({
        cat: hoveredMain, total,
        items: subItems.map(i => ({
          name: i.name, count: i.count,
          pct: ((i.count / (total || 1)) * 100).toFixed(1),
          color: i.color,
        })),
      })
      // Track hovered segment for container onClick
      setHoveredInfo({ main: hoveredMain, sub: point.data?.name || null })
    }
    const handleUnhover = () => { setTooltipData(null); setHoveredInfo(null) }
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, subColorMap, traces])

  if (!traces.length) return <div style={{ color: '#ccc', textAlign: 'center', padding: 40, fontSize: 13 }}>暂无数据</div>

  return (
    <div ref={containerRef} id={uid.current}
      style={{ position: 'relative', cursor: onBarClick ? 'pointer' : 'default' }}
      onClick={() => { if (hoveredInfo && onBarClick) onBarClick(hoveredInfo) }}
    >
      <style>{`#${uid.current} .hoverlayer { visibility: hidden !important; }`}</style>
      <AutoSizePlot
        data={traces}
        layout={{
          title: title ? { text: title, font: { size: 13 } } : undefined,
          barmode: 'stack',
          height: Math.max(200, numMains * 52 + (title ? 70 : 50)),
          margin: { t: title ? 36 : 16, b: 36, l: 160, r: 16 },
          showlegend: false,
          hovermode: 'closest',
          xaxis: { showgrid: true, gridcolor: '#f0f0f0', rangemode: 'tozero' },
          yaxis: { type: 'category', categoryorder: 'array', categoryarray: yCategories, showgrid: false, automargin: true },
          plot_bgcolor: 'white', paper_bgcolor: 'white',
          bargap: 0.35,
        }}
        style={{ cursor: onBarClick ? 'pointer' : 'default' }}
        config={{ displayModeBar: false }}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
      />
      {tooltipData && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', zIndex: 100, minWidth: 220, fontSize: 12,
        }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, paddingBottom: 5, borderBottom: '1px solid #eee' }}>
            {tooltipData.cat}&nbsp;&nbsp;合计：{tooltipData.total} 条
          </div>
          {tooltipData.items.map(item => (
            <div key={item.name} style={{ display: 'flex', alignItems: 'center', gap: 6, lineHeight: '20px' }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: item.color, flexShrink: 0 }} />
              <span>{item.name}：{item.count} 条 · {item.pct}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Legend ─────────────────────────────────────────────────────────────────

function VocLegend({ dist, mainKey, hidden, onToggle }) {
  const items = useMemo(() => {
    if (!dist?.length) return []
    const agg = {}
    dist.forEach(row => {
      const k = row[mainKey] || '未分类'
      agg[k] = (agg[k] || 0) + (row.cnt || 0)
    })
    return Object.entries(agg).sort((a, b) => b[1] - a[1])
  }, [dist, mainKey])

  if (!items.length) return null

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 8px', marginTop: 10, justifyContent: 'center' }}>
      {items.map(([label]) => (
        <span key={label}
          className={`trend-tag${hidden?.has(label) ? ' dim' : ''}`}
          style={{ '--c': vocColor(label) }}
          onClick={() => onToggle?.(label)}>
          <i style={{ background: hidden?.has(label) ? '#ccc' : vocColor(label) }} />
          {label}
        </span>
      ))}
    </div>
  )
}

// ── VocMonthlyBar ──────────────────────────────────────────────────────────

function VocMonthlyBar({ data, categoryKey, title }) {
  const containerRef = useRef(null)
  const uid = useRef(`vmb-${Math.random().toString(36).slice(2, 8)}`)
  const [graphDiv, setGraphDiv] = useState(null)
  const [tooltipData, setTooltipData] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })

  const { traces, months, monTotals } = useMemo(() => {
    if (!data?.length) return { traces: [], months: [], monTotals: {} }
    const monthSet = [...new Set(data.map(r => r.receive_mon))].sort()
    const catSet = [...new Set(data.map(r => r[categoryKey]))]
    const specialOrder = ['根因待补充', '未分类']
    catSet.sort((a, b) => {
      const ai = specialOrder.indexOf(a), bi = specialOrder.indexOf(b)
      if (ai !== -1 && bi !== -1) return ai - bi
      if (ai !== -1) return 1
      if (bi !== -1) return -1
      const ta = data.filter(r => r[categoryKey] === a).reduce((s, r) => s + r.cnt, 0)
      const tb = data.filter(r => r[categoryKey] === b).reduce((s, r) => s + r.cnt, 0)
      return tb - ta
    })
    const byMonCat = {}
    data.forEach(r => { byMonCat[`${r.receive_mon}|${r[categoryKey]}`] = r.cnt })
    const monTotals = {}
    monthSet.forEach(m => {
      monTotals[m] = data.filter(r => r.receive_mon === m).reduce((s, r) => s + r.cnt, 0)
    })
    const traces = catSet.map(cat => {
      const isSpecial = specialOrder.includes(cat)
      const color = isSpecial ? (cat === '根因待补充' ? '#FFB347' : '#ccc') : vocColor(cat)
      return {
        type: 'bar',
        name: cat,
        x: monthSet,
        y: monthSet.map(m => byMonCat[`${m}|${cat}`] || 0),
        marker: { color, line: { color: '#fff', width: 1 } },
        hovertemplate: '<extra></extra>',
      }
    })
    return { traces, months: monthSet, monTotals }
  }, [data, categoryKey])

  useEffect(() => {
    if (!graphDiv) return
    const handleHover = (eventData) => {
      const points = eventData?.points || []
      if (!points.length) return
      const mon = points[0]?.x
      if (!mon) return
      const nativeEvent = eventData?.event
      if (containerRef.current && nativeEvent?.clientX != null) {
        const rect = containerRef.current.getBoundingClientRect()
        setTooltipPos({
          x: Math.min(Math.max(10, nativeEvent.clientX - rect.left + 16), rect.width - 250),
          y: Math.min(Math.max(10, nativeEvent.clientY - rect.top - 10), rect.height - 60),
        })
      }
      const total = monTotals[mon] || 0
      const items = (data || [])
        .filter(r => r.receive_mon === mon && r.cnt > 0)
        .sort((a, b) => b.cnt - a.cnt)
        .map(r => {
          const isSpecial = ['根因待补充', '未分类'].includes(r[categoryKey])
          return {
            name: r[categoryKey], count: r.cnt,
            pct: ((r.cnt / (total || 1)) * 100).toFixed(1),
            color: isSpecial ? (r[categoryKey] === '根因待补充' ? '#FFB347' : '#ccc') : vocColor(r[categoryKey]),
          }
        })
      setTooltipData({ mon, total, items })
    }
    const handleUnhover = () => setTooltipData(null)
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, data, categoryKey, monTotals])

  if (!traces.length) return <div style={{ color: '#ccc', textAlign: 'center', padding: 40, fontSize: 13 }}>暂无数据</div>

  return (
    <div ref={containerRef} id={uid.current} style={{ position: 'relative' }}
      onMouseMove={e => {
        if (!tooltipData || !containerRef.current) return
        const rect = containerRef.current.getBoundingClientRect()
        setTooltipPos({
          x: Math.min(Math.max(10, e.clientX - rect.left + 16), rect.width - 250),
          y: Math.min(Math.max(10, e.clientY - rect.top - 10), rect.height - 60),
        })
      }}
    >
      <style>{`#${uid.current} .hoverlayer { visibility: hidden !important; }`}</style>
      <AutoSizePlot
        data={traces}
        layout={{
          title: title ? { text: title, font: { size: 13 } } : undefined,
          barmode: 'stack',
          height: 280,
          margin: { t: title ? 36 : 16, b: 60, l: 40, r: 16 },
          showlegend: false,
          hovermode: 'x unified',
          xaxis: { type: 'category', tickangle: 0, tickfont: { size: 11 } },
          yaxis: { showgrid: true, gridcolor: '#f0f0f0', rangemode: 'tozero' },
          plot_bgcolor: 'white', paper_bgcolor: 'white',
          bargap: 0.25,
        }}
        config={{ displayModeBar: false }}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
      />
      {tooltipData && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', zIndex: 100, minWidth: 220, fontSize: 12,
        }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, paddingBottom: 5, borderBottom: '1px solid #eee' }}>
            {tooltipData.mon}&nbsp;&nbsp;合计：{tooltipData.total} 条
          </div>
          {tooltipData.items.map(item => (
            <div key={item.name} style={{ display: 'flex', alignItems: 'center', gap: 6, lineHeight: '20px' }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: item.color, flexShrink: 0 }} />
              <span>{item.name}：{item.count} 条 · {item.pct}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function VocDashboard() {
  // ── Phase 1 (hidden, skill file still loaded for hasSkill guard) ──
  const [skillContent, setSkillContent] = useState('')

  // ── Phase 3: Classify ──
  const [classifyProgress, setClassifyProgress] = useState({ status: 'idle', current: 0, total: 0, message: '' })

  // ── Dashboard ──
  const [vocStats, setVocStats]         = useState(null)
  const [vocList, setVocList]           = useState([])
  const [allVocList, setAllVocList]     = useState([])  // unfiltered, for drill section
  const [listLoading, setListLoading]   = useState(false)
  const [activeTab, setActiveTab]       = useState('phenomenon')
  const [filterPhenMain, setFilterPhenMain] = useState('')
  const [filterRcMain, setFilterRcMain]     = useState('')
  const [filterMon, setFilterMon]           = useState('')
  const [filterChartYear, setFilterChartYear] = useState(() => new Date().getFullYear().toString())
  const [filterChartMon,  setFilterChartMon]  = useState('')
  const [slaStats, setSlaStats]               = useState(null)
  const [slaStatsPrev, setSlaStatsPrev]       = useState(null)
  const [hiddenPhen, setHiddenPhen]           = useState(() => new Set())
  const [hiddenRc,   setHiddenRc]             = useState(() => new Set())

  // drill section controlled state (lifted so chart clicks can drive it)
  const [drillTab, setDrillTab]                   = useState('phenomenon')
  const [drillExpandedMain, setDrillExpandedMain] = useState(null)
  const [drillExpandedSub,  setDrillExpandedSub]  = useState(null) // { main, sub } | null

  const drillRef = useRef(null)
  const classifyIntervalRef = useRef(null)

  // ── Polling ─────────────────────────────────────────────────────────────

  const stopClassifyPolling = () => { clearInterval(classifyIntervalRef.current); classifyIntervalRef.current = null }

  const pollClassifyStatus = useCallback(async () => {
    try {
      const p = await getVocClassifyStatus()
      setClassifyProgress(p)
      if (p.status !== 'running') { stopClassifyPolling(); if (p.status === 'done') loadVocStats() }
    } catch { /* ignore */ }
  }, [])

  const startClassifyPolling = useCallback(() => {
    if (classifyIntervalRef.current) return
    pollClassifyStatus(); classifyIntervalRef.current = setInterval(pollClassifyStatus, 2000)
  }, [pollClassifyStatus])

  useEffect(() => {
    pollClassifyStatus()
    loadSkill(); loadVocStats()
    return () => { stopClassifyPolling() }
  }, [])

  // ── Data loaders ─────────────────────────────────────────────────────────

  const loadSkill     = async () => {
    try { const d = await getVocSkill(); setSkillContent(d.content || '') } catch { /* ignore */ }
  }
  const loadVocStats  = async () => { try { setVocStats(await getVocStats()) } catch { /* ignore */ } }
  const loadAllVocList = useCallback(async () => {
    try { setAllVocList(await getVocList({})) } catch { /* ignore */ }
  }, [])

  const loadVocList   = useCallback(async (phen, rc, mon) => {
    setListLoading(true)
    try {
      const params = {}
      if (phen) params.phenomenonMain = phen
      if (rc)   params.rootCauseMain  = rc
      if (mon)  params.mon            = mon
      setVocList(await getVocList(params))
    } catch { /* ignore */ }
    finally { setListLoading(false) }
  }, [])

  const loadSlaStats = useCallback(async (year, mon) => {
    if (!year) return
    try {
      const { dateFrom, dateTo } = getDateRange(year, mon)
      const prev = getPrevPeriod(year, mon)
      const { dateFrom: pFrom, dateTo: pTo } = getDateRange(prev.year, prev.mon)
      const [cur, prevData] = await Promise.all([
        getSlaStats(dateFrom, dateTo),
        getSlaStats(pFrom, pTo),
      ])
      setSlaStats(cur)
      setSlaStatsPrev(prevData)
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    if (vocStats?.total > 0) loadVocList(filterPhenMain, filterRcMain, filterMon)
  }, [filterPhenMain, filterRcMain, filterMon, loadVocList])

  useEffect(() => {
    if (vocStats?.total > 0) { loadVocList('', '', ''); loadAllVocList() }
  }, [vocStats?.total])

  useEffect(() => {
    loadSlaStats(filterChartYear, filterChartMon)
  }, [filterChartYear, filterChartMon, loadSlaStats])

  // ── Actions ───────────────────────────────────────────────────────────────

  const handleClassify = async (full) => { await triggerVocClassify(full); startClassifyPolling() }

  // ── Derived state ─────────────────────────────────────────────────────────

  const isClassifyRunning = classifyProgress.status === 'running'
  const hasSkill          = skillContent.trim().length > 0
  const hasVocData        = (vocStats?.total ?? 0) > 0

  const phenMains = useMemo(() => [...new Set((vocStats?.phenomenonDist || []).map(r => r.phenomenon_main))].sort(), [vocStats])
  const rcMains   = useMemo(() => [...new Set((vocStats?.rootCauseDist   || []).map(r => r.root_cause_main))].sort(), [vocStats])
  const months    = useMemo(() => (vocStats?.monthlyTrend || []).map(r => r.receive_mon).sort(), [vocStats])

  const editPhenSubsByMain = useMemo(() => {
    const m = {}
    allVocList.forEach(r => {
      if (r.phenomenonMain) {
        if (!m[r.phenomenonMain]) m[r.phenomenonMain] = new Set()
        if (r.phenomenonSub) m[r.phenomenonMain].add(r.phenomenonSub)
      }
    })
    return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].sort()]))
  }, [allVocList])

  const editRcSubsByMain = useMemo(() => {
    const m = {}
    allVocList.forEach(r => {
      if (r.rootCauseMain) {
        if (!m[r.rootCauseMain]) m[r.rootCauseMain] = new Set()
        if (r.rootCauseSub) m[r.rootCauseMain].add(r.rootCauseSub)
      }
    })
    return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].sort()]))
  }, [allVocList])

  const availableYears = useMemo(() => {
    const all = (vocStats?.monthlyPhenomenon || []).map(r => r.receive_mon?.slice(0, 4)).filter(Boolean)
    return [...new Set(all)].sort()
  }, [vocStats])

  const availableMonthsInYear = useMemo(() => {
    if (!filterChartYear) return []
    return [...new Set(allVocList.map(r => r.receiveMon).filter(m => m?.startsWith(filterChartYear)))].sort()
  }, [allVocList, filterChartYear])

  const filteredChartList = useMemo(() => {
    if (!filterChartYear && !filterChartMon) return allVocList
    return allVocList.filter(r => {
      if (filterChartMon) return r.receiveMon === filterChartMon
      return r.receiveMon?.startsWith(filterChartYear)
    })
  }, [allVocList, filterChartYear, filterChartMon])

  const prevFilteredCount = useMemo(() => {
    if (!filterChartMon) return null
    const prev = getPrevPeriod(filterChartYear, filterChartMon)
    if (!prev.mon) return null
    return allVocList.filter(r => r.receiveMon === prev.mon).length
  }, [allVocList, filterChartYear, filterChartMon])

  const filteredPhenDist = useMemo(() => {
    const counts = {}
    filteredChartList.forEach(r => {
      const main = r.phenomenonMain || '未分类'
      const sub  = r.phenomenonSub  || '未细分'
      const key  = `${main}|||${sub}`
      if (!counts[key]) counts[key] = { phenomenon_main: main, phenomenon_sub: sub, cnt: 0 }
      counts[key].cnt++
    })
    return Object.values(counts).sort((a, b) => b.cnt - a.cnt)
  }, [filteredChartList])

  const filteredRcDist = useMemo(() => {
    const counts = {}
    filteredChartList.forEach(r => {
      const main = r.rootCausePending ? '根因待补充' : (r.rootCauseMain || '未分类')
      const sub  = r.rootCauseSub || '未细分'
      const key  = `${main}|||${sub}`
      if (!counts[key]) counts[key] = { root_cause_main: main, root_cause_sub: sub, cnt: 0 }
      counts[key].cnt++
    })
    return Object.values(counts).sort((a, b) => b.cnt - a.cnt)
  }, [filteredChartList])

  const filteredMonthlyPhenomenon = useMemo(() =>
    (vocStats?.monthlyPhenomenon || []).filter(r => {
      if (filterChartMon)  return r.receive_mon === filterChartMon
      if (filterChartYear) return r.receive_mon?.startsWith(filterChartYear)
      return true
    }), [vocStats, filterChartYear, filterChartMon])

  const filteredMonthlyRootCause = useMemo(() =>
    (vocStats?.monthlyRootCause || []).filter(r => {
      if (filterChartMon)  return r.receive_mon === filterChartMon
      if (filterChartYear) return r.receive_mon?.startsWith(filterChartYear)
      return true
    }), [vocStats, filterChartYear, filterChartMon])

  const visiblePhenDist          = useMemo(() => filteredPhenDist.filter(r => !hiddenPhen.has(r.phenomenon_main)), [filteredPhenDist, hiddenPhen])
  const visibleRcDist            = useMemo(() => filteredRcDist.filter(r => !hiddenRc.has(r.root_cause_main)), [filteredRcDist, hiddenRc])
  const visibleMonthlyPhenomenon = useMemo(() => filteredMonthlyPhenomenon.filter(r => !hiddenPhen.has(r.phenomenon_main)), [filteredMonthlyPhenomenon, hiddenPhen])
  const visibleMonthlyRootCause  = useMemo(() => filteredMonthlyRootCause.filter(r => !hiddenRc.has(r.root_cause_main)), [filteredMonthlyRootCause, hiddenRc])

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div style={{ padding: '0 8px' }}>

      {/* 指标卡 */}
      {hasVocData && (
        <div className="metric-grid" style={{ marginBottom: 16 }}>
          <StatCard label="VOC 总数"       value={vocStats.total}                 color="#636EFA" />
          <StatCard label="现象已分类"     value={vocStats.phenomenonClassified}  color="#00CC96" />
          <StatCard label="根因已分类"     value={vocStats.rootCauseClassified}   color="#AB63FA" />
          <StatCard label="根因待补充"     value={vocStats.rootCausePending}      color="#EF553B" />
        </div>
      )}

      {/* ── 时间筛选器 ── */}
      <div style={{ background: '#fff', borderRadius: 8, border: '1px solid #f0f0f0', padding: '10px 20px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: '#888', marginRight: 4 }}>时间：</span>
        {['', ...availableYears].map(yr => (
          <button key={yr || 'all'}
            onClick={() => { setFilterChartYear(yr); setFilterChartMon('') }}
            style={{
              padding: '3px 12px', border: '1px solid', borderRadius: 4, cursor: 'pointer',
              fontSize: 12, fontWeight: filterChartYear === yr ? 600 : 400,
              borderColor: filterChartYear === yr ? '#636EFA' : '#ddd',
              background: filterChartYear === yr ? '#636EFA' : '#fff',
              color: filterChartYear === yr ? '#fff' : '#666',
            }}>{yr || '全部'}</button>
        ))}
        {filterChartYear && availableMonthsInYear.length > 0 && (
          <>
            <span style={{ color: '#ddd', margin: '0 2px' }}>|</span>
            {availableMonthsInYear.map(mon => (
              <button key={mon}
                onClick={() => setFilterChartMon(p => p === mon ? '' : mon)}
                style={{
                  padding: '3px 10px', border: '1px solid', borderRadius: 4, cursor: 'pointer',
                  fontSize: 12, fontWeight: filterChartMon === mon ? 600 : 400,
                  borderColor: filterChartMon === mon ? '#00CC96' : '#ddd',
                  background: filterChartMon === mon ? '#00CC96' : '#fff',
                  color: filterChartMon === mon ? '#fff' : '#666',
                }}>{mon.slice(5)}月</button>
            ))}
          </>
        )}
      </div>

      {/* ── SLA 服务指标 ── */}
      {hasVocData && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginBottom: 20 }}>
          <VocCountCard label={filterChartMon ? `${filterChartMon} VOC` : filterChartYear ? `${filterChartYear} 年 VOC` : '全部 VOC'} count={filteredChartList.length} prevCount={prevFilteredCount} />
          {slaStats?.total > 0 && <SlaCard label="2H 解决达标率" rate={slaStats.resolve2hRate} prevRate={slaStatsPrev?.resolve2hRate} />}
          {slaStats?.total > 0 && <SlaCard label="4H 解决达标率" rate={slaStats.resolve4hRate} prevRate={slaStatsPrev?.resolve4hRate} />}
        </div>
      )}

      {/* ── 正式分类 ── */}
      <Section title="正式分类">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
          <button className="btn-primary"   onClick={() => handleClassify(false)} disabled={isClassifyRunning || !hasSkill}>
            {isClassifyRunning ? '分类中...' : '增量分类'}
          </button>
          <button className="btn-secondary" onClick={() => handleClassify(true)}  disabled={isClassifyRunning || !hasSkill}>
            全量重新分类
          </button>
          {isClassifyRunning && <button className="btn-danger" onClick={cancelVocClassify}>取消</button>}
          {!hasSkill && <span style={{ fontSize: 12, color: '#EF553B' }}>⚠ 分类目录草稿未配置，请联系管理员</span>}
        </div>
        <ProgressBar status={classifyProgress.status} current={classifyProgress.current} total={classifyProgress.total} message={classifyProgress.message} />
      </Section>

      {/* ── VOC 看板 ── */}
      {hasVocData && (
        <>
          <Section title="VOC 统计看板">

            {/* Tab 切换 */}
            <div style={{ display: 'flex', gap: 0, marginBottom: 20, borderBottom: '1px solid #f0f0f0' }}>
              {[['phenomenon', '现象视角'], ['rootcause', '根因视角']].map(([key, label]) => (
                <button key={key}
                  onClick={() => setActiveTab(key)}
                  style={{
                    padding: '7px 20px', border: 'none', background: 'none', cursor: 'pointer',
                    fontSize: 13, fontWeight: 600, color: activeTab === key ? '#636EFA' : '#888',
                    borderBottom: activeTab === key ? '2px solid #636EFA' : '2px solid transparent',
                    marginBottom: -1,
                  }}>
                  {label}
                </button>
              ))}
            </div>

            {/* 图表区 */}
            {activeTab === 'phenomenon' && (
              <>
                <div style={{ marginBottom: 24 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#666', marginBottom: 6 }}>各月现象分类趋势</div>
                  <VocMonthlyBar data={visibleMonthlyPhenomenon} categoryKey="phenomenon_main" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 24, marginBottom: 4 }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: '#666', marginBottom: 6 }}>现象主类分布</div>
                    {(() => {
                      const n = new Set(visiblePhenDist.map(r => r.phenomenon_main)).size
                      const barH = Math.max(300, n * 52 + 50)
                      const legendH = Math.ceil(n / 2) * 22 + 20
                      const pieH = Math.max(180, barH - legendH)
                      return <div style={{ height: barH, display: 'flex', flexDirection: 'column' }}>
                        <VocPieChart dist={visiblePhenDist} mainKey="phenomenon_main" height={pieH}
                          onSliceClick={(main) => {
                            setDrillTab('phenomenon'); setDrillExpandedMain(main)
                            drillRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }} />
                        <VocLegend dist={filteredPhenDist} mainKey="phenomenon_main"
                          hidden={hiddenPhen}
                          onToggle={m => setHiddenPhen(prev => { const s = new Set(prev); s.has(m) ? s.delete(m) : s.add(m); return s })} />
                      </div>
                    })()}
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: '#666', marginBottom: 6 }}>现象子类细分</div>
                    <VocStackedBar
                      dist={visiblePhenDist} mainKey="phenomenon_main" subKey="phenomenon_sub"
                      onBarClick={({ main, sub }) => {
                        setDrillTab('phenomenon'); setDrillExpandedMain(main)
                        setDrillExpandedSub({ main, sub })
                        drillRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                    />
                  </div>
                </div>
              </>
            )}

            {activeTab === 'rootcause' && (
              <>
                <div style={{ marginBottom: 24 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#666', marginBottom: 6 }}>各月根因分类趋势</div>
                  <VocMonthlyBar data={visibleMonthlyRootCause} categoryKey="root_cause_main" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 24, marginBottom: 4 }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: '#666', marginBottom: 6 }}>根因主类分布</div>
                    {(() => {
                      const n = new Set(visibleRcDist.map(r => r.root_cause_main)).size
                      const barH = Math.max(300, n * 52 + 50)
                      const legendH = Math.ceil(n / 2) * 22 + 20
                      const pieH = Math.max(180, barH - legendH)
                      return <div style={{ height: barH, display: 'flex', flexDirection: 'column' }}>
                        <VocPieChart dist={visibleRcDist} mainKey="root_cause_main" height={pieH}
                          onSliceClick={(main) => {
                            setDrillTab('rootcause'); setDrillExpandedMain(main)
                            drillRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }} />
                        <VocLegend dist={filteredRcDist} mainKey="root_cause_main"
                          hidden={hiddenRc}
                          onToggle={m => setHiddenRc(prev => { const s = new Set(prev); s.has(m) ? s.delete(m) : s.add(m); return s })} />
                      </div>
                    })()}
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: '#666', marginBottom: 6 }}>根因子类细分</div>
                    <VocStackedBar
                      dist={visibleRcDist} mainKey="root_cause_main" subKey="root_cause_sub"
                      onBarClick={({ main, sub }) => {
                        setDrillTab('rootcause'); setDrillExpandedMain(main)
                        setDrillExpandedSub({ main, sub })
                        drillRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                    />
                  </div>
                </div>
              </>
            )}
          </Section>

          {/* 下钻视角 */}
          <div ref={drillRef}>
            <Section title="下钻视角">
              <VocDrillSection vocList={filteredChartList}
                drillTab={drillTab} setDrillTab={setDrillTab}
                drillExpandedMain={drillExpandedMain} setDrillExpandedMain={setDrillExpandedMain}
                drillExpandedSub={drillExpandedSub}   setDrillExpandedSub={setDrillExpandedSub} />
            </Section>
          </div>

          {/* VOC 明细 */}
          <Section title="VOC 明细">
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
              <span style={{ fontSize: 13, color: '#555', fontWeight: 600 }}>筛选：</span>
              <Select value={filterMon} onChange={setFilterMon} options={months} placeholder="全部月份" />
              <Select value={filterPhenMain} onChange={setFilterPhenMain} options={phenMains} placeholder="全部现象主类" />
              <Select value={filterRcMain}   onChange={setFilterRcMain}   options={rcMains}   placeholder="全部根因主类" />
              {(filterMon || filterPhenMain || filterRcMain) && (
                <button className="btn-secondary" style={{ fontSize: 12, padding: '4px 10px' }}
                  onClick={() => { setFilterMon(''); setFilterPhenMain(''); setFilterRcMain('') }}>
                  清空筛选
                </button>
              )}
              {listLoading && <span style={{ fontSize: 12, color: '#aaa', marginLeft: 'auto' }}>加载中...</span>}
            </div>
            <VocDetailTable rows={vocList} loading={listLoading}
              editPhenMains={phenMains} editPhenSubsByMain={editPhenSubsByMain}
              editRcMains={rcMains}   editRcSubsByMain={editRcSubsByMain} />
          </Section>
        </>
      )}

      {/* 提示：还没有分类数据 */}
      {!hasVocData && !isClassifyRunning && classifyProgress.status !== 'idle' && (
        <Section title="VOC 统计看板">
          <div style={{ color: '#999', fontSize: 13, textAlign: 'center', padding: '24px 0' }}>
            尚无分类数据，请在第三步运行「增量分类」或「全量重新分类」
          </div>
        </Section>
      )}
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div style={{ background: '#fff', borderRadius: 8, padding: '18px 20px', marginBottom: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
      <h3 style={{ margin: '0 0 14px', fontSize: 15, fontWeight: 600, color: '#1a1d2e' }}>{title}</h3>
      {children}
    </div>
  )
}

function SlaCard({ label, rate, prevRate }) {
  const pct = (rate ?? 0) * 100
  const color = pct >= 90 ? '#00CC96' : pct >= 70 ? '#FFA15A' : '#EF553B'
  const delta = prevRate != null ? pct - prevRate * 100 : null
  return (
    <div style={{ background: '#fff', border: '1px solid #f0f0f0', borderRadius: 8, padding: '14px 18px' }}>
      <div style={{ fontSize: 11, color: '#999', marginBottom: 8 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <span style={{ fontSize: 26, fontWeight: 700, color, lineHeight: 1 }}>{pct.toFixed(1)}%</span>
        {delta != null && (
          <span style={{ fontSize: 12, fontWeight: 600, color: delta >= 0 ? '#00CC96' : '#EF553B' }}>
            {delta >= 0 ? '↑' : '↓'}{Math.abs(delta).toFixed(1)}pp
          </span>
        )}
      </div>
      {delta != null && (
        <div style={{ fontSize: 11, color: '#bbb', marginTop: 5 }}>较上月</div>
      )}
    </div>
  )
}

function VocCountCard({ label, count, prevCount }) {
  const delta = prevCount != null ? count - prevCount : null
  const pctChange = prevCount != null && prevCount > 0 ? ((count - prevCount) / prevCount * 100) : null
  return (
    <div className="stat-card" style={{ borderTop: '3px solid #19D3F3' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <span className="stat-value">{count}</span>
        {delta != null && (
          <span style={{ fontSize: 13, fontWeight: 600, color: delta >= 0 ? '#EF553B' : '#00CC96' }}>
            {delta >= 0 ? '↑' : '↓'}{Math.abs(delta)}{pctChange != null ? ` (${Math.abs(pctChange).toFixed(0)}%)` : ''}
          </span>
        )}
      </div>
      <div className="stat-label">{label}</div>
      {delta != null && <div style={{ fontSize: 11, color: '#bbb', marginTop: 2 }}>较上月</div>}
    </div>
  )
}

function Select({ value, onChange, options, placeholder }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ padding: '4px 8px', fontSize: 12, border: '1px solid #ddd', borderRadius: 4, background: '#fff', color: '#333' }}>
      <option value="">{placeholder}</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  )
}

// 轻量 Markdown 渲染（支持 ## 标题、**粗体**、数字/短横列表、图片）
function MdBlock({ text }) {
  if (!text) return null
  const lines = text.split('\n')
  const elements = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (/^##### /.test(line)) {
      elements.push(<h6 key={i} style={{ margin: '10px 0 3px', fontSize: 12, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(line.slice(6))}</h6>)
    } else if (/^#### /.test(line)) {
      elements.push(<h5 key={i} style={{ margin: '12px 0 4px', fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(line.slice(5))}</h5>)
    } else if (/^### /.test(line)) {
      elements.push(<h4 key={i} style={{ margin: '14px 0 4px', fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(line.slice(4))}</h4>)
    } else if (/^## /.test(line)) {
      elements.push(<h3 key={i} style={{ margin: '16px 0 6px', fontSize: 14, fontWeight: 700, color: '#1a1a2e', borderBottom: '1px solid #eee', paddingBottom: 4 }}>{renderInline(line.slice(3))}</h3>)
    } else if (/^# /.test(line)) {
      elements.push(<h2 key={i} style={{ margin: '16px 0 6px', fontSize: 15, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(line.slice(2))}</h2>)
    } else if (/^!\[.*?\]\(.*?\)/.test(line)) {
      const m = line.match(/^!\[(.*?)\]\((.*?)\)/)
      if (m) elements.push(<img key={i} src={m[2]} alt={m[1]} style={{ maxWidth: '100%', borderRadius: 6, margin: '6px 0', display: 'block' }} />)
    } else if (/^(\d+)\. /.test(line)) {
      elements.push(<div key={i} style={{ display: 'flex', gap: 6, margin: '3px 0', fontSize: 13, lineHeight: 1.6 }}>
        <span style={{ color: '#636EFA', fontWeight: 600, minWidth: 20, flexShrink: 0 }}>{line.match(/^(\d+)/)[1]}.</span>
        <span>{renderInline(line.replace(/^\d+\. /, ''))}</span>
      </div>)
    } else if (/^[-*] /.test(line)) {
      elements.push(<div key={i} style={{ display: 'flex', gap: 6, margin: '3px 0', fontSize: 13, lineHeight: 1.6 }}>
        <span style={{ color: '#636EFA', flexShrink: 0 }}>•</span>
        <span>{renderInline(line.slice(2))}</span>
      </div>)
    } else if (/^[-_*]{3,}$/.test(line.trim())) {
      elements.push(<hr key={i} style={{ border: 'none', borderTop: '1px solid #e8e8e8', margin: '10px 0' }} />)
    } else if (/^\s{0,3}```/.test(line)) {
      const codeLines = []
      i++
      while (i < lines.length && !/^\s{0,3}```/.test(lines[i])) { codeLines.push(lines[i].replace(/^ {0,4}/, '')); i++ }
      elements.push(
        <pre key={i} style={{ background: '#f6f8fa', border: '1px solid #e8e8e8', borderRadius: 6, padding: '10px 14px', margin: '8px 0', overflowX: 'auto', fontSize: 12, lineHeight: 1.6, color: '#333', fontFamily: 'monospace' }}>
          <code>{codeLines.join('\n')}</code>
        </pre>
      )
    } else if (/^> /.test(line)) {
      elements.push(<div key={i} style={{ borderLeft: '3px solid #d0d7de', paddingLeft: 12, margin: '4px 0', color: '#666', fontSize: 13, lineHeight: 1.7 }}>{renderInline(line.slice(2))}</div>)
    } else if (/^\|/.test(line)) {
      const tableLines = []
      while (i < lines.length && /^\|/.test(lines[i])) { tableLines.push(lines[i]); i++ }
      const isSep = r => /^[\s|:\-]+$/.test(r)
      const parseRow = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      const dataRows = tableLines.filter(r => !isSep(r))
      if (dataRows.length > 0) {
        const [head, ...body] = dataRows
        elements.push(
          <div key={`t${i}`} style={{ overflowX: 'auto', margin: '10px 0' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
              <thead>
                <tr>{parseRow(head).map((c, j) => (
                  <th key={j} style={{ padding: '5px 10px', background: '#f5f6fa', border: '1px solid #e8e8e8', fontWeight: 600, color: '#444', whiteSpace: 'nowrap', textAlign: 'left' }}>{renderInline(c)}</th>
                ))}</tr>
              </thead>
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri} style={{ background: ri % 2 === 0 ? '#fff' : '#fafbff' }}>
                    {parseRow(r).map((c, j) => (
                      <td key={j} style={{ padding: '5px 10px', border: '1px solid #e8e8e8', color: '#555', verticalAlign: 'top' }}>{renderInline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
      continue
    } else if (line.trim() === '') {
      elements.push(<div key={i} style={{ height: 6 }} />)
    } else {
      elements.push(<p key={i} style={{ margin: '4px 0', fontSize: 13, lineHeight: 1.7, color: '#333' }}>{renderInline(line)}</p>)
    }
    i++
  }
  return <div>{elements}</div>
}

function safeParse(str) {
  if (!str) return null
  let s = str.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/m, '').trim()
  s = s.replace(/,(\s*[}\]])/g, '$1')
  try { return JSON.parse(s) } catch { return null }
}

const TREE_BRANCH_COLORS = ['#636EFA', '#EF553B', '#FFA15A', '#00CC96', '#AB63FA', '#19D3F3', '#FECB52', '#FF6692']

function TreePreview({ content, color }) {
  const [expanded, setExpanded] = useState(new Set())
  const data = safeParse(content)
  if (!data) return <MdBlock text={content} />

  const rootCauses = (data.rootCauses || []).map((rc, i) => ({
    rc, c: TREE_BRANCH_COLORS[i % TREE_BRANCH_COLORS.length],
  }))
  const toggle = (name) =>
    setExpanded(prev => { const s = new Set(prev); s.has(name) ? s.delete(name) : s.add(name); return s })

  return (
    <div style={{ fontSize: 12 }}>
      {/* 典型特征 */}
      {data.typicalSymptoms?.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 700, color: color || '#636EFA', marginBottom: 5, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>典型特征</div>
          {data.typicalSymptoms.map((s, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, padding: '2px 0', color: '#444', lineHeight: 1.5 }}>
              <span style={{ color: color || '#636EFA', flexShrink: 0 }}>•</span><span>{s}</span>
            </div>
          ))}
        </div>
      )}

      {/* 根因分析 */}
      {rootCauses.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 700, color: '#444', marginBottom: 5, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>根因分析</div>
          {rootCauses.map(({ rc, c }, i) => (
            <div key={i} style={{ marginBottom: 4 }}>
              <div onClick={() => toggle(rc.name)}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px',
                  border: `1px solid ${c}30`, borderLeft: `3px solid ${c}`,
                  borderRadius: expanded.has(rc.name) ? '0 4px 0 0' : '0 4px 4px 0',
                  background: expanded.has(rc.name) ? `${c}0c` : '#fff',
                  cursor: 'pointer', userSelect: 'none' }}>
                <span style={{ fontSize: 10, color: c, flexShrink: 0 }}>{expanded.has(rc.name) ? '▼' : '▶'}</span>
                <span style={{ flex: 1, fontWeight: 600, color: '#222' }}>{rc.name}</span>
                {rc.frequency != null && (
                  <span style={{ fontSize: 10, color: c, background: `${c}18`, padding: '1px 6px', borderRadius: 8, flexShrink: 0 }}>{rc.frequency} 次</span>
                )}
              </div>
              {expanded.has(rc.name) && (
                <div style={{ border: `1px solid ${c}30`, borderLeft: `3px solid ${c}`, borderTop: 'none',
                  borderRadius: '0 0 4px 0', background: `${c}06`, padding: '8px 10px' }}>
                  {rc.checkSteps?.length > 0 && (
                    <div style={{ marginBottom: rc.resolution ? 8 : 0 }}>
                      <div style={{ fontSize: 10, color: '#888', marginBottom: 4 }}>排查步骤</div>
                      {rc.checkSteps.map((step, j) => (
                        <div key={j} style={{ display: 'flex', gap: 6, padding: '2px 0', color: '#333' }}>
                          <span style={{ color: c, fontWeight: 700, flexShrink: 0 }}>{j + 1}.</span>
                          <span style={{ lineHeight: 1.5 }}>{step}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {rc.resolution && (
                    <div style={{ padding: '4px 8px', background: `${c}14`, borderRadius: 3, borderLeft: `2px solid ${c}` }}>
                      <span style={{ fontWeight: 600, color: c }}>处置建议 </span>
                      <span style={{ color: '#333' }}>{rc.resolution}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 通用处置 */}
      {data.generalSteps?.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 700, color: '#00CC96', marginBottom: 5, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>通用处置</div>
          {data.generalSteps.map((s, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, padding: '2px 0', color: '#444', lineHeight: 1.5 }}>
              <span style={{ color: '#00CC96', fontWeight: 700, flexShrink: 0 }}>{i + 1}.</span><span>{s}</span>
            </div>
          ))}
        </div>
      )}

      {/* 预防措施 */}
      {data.prevention?.length > 0 && (
        <div>
          <div style={{ fontWeight: 700, color: '#FECB52', marginBottom: 5, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>预防措施</div>
          {data.prevention.map((s, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, padding: '2px 0', color: '#444', lineHeight: 1.5 }}>
              <span style={{ color: '#FECB52', flexShrink: 0 }}>•</span><span>{s}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function renderInline(text) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((p, i) =>
    /^\*\*[^*]+\*\*$/.test(p)
      ? <strong key={i} style={{ fontWeight: 700, color: '#222' }}>{p.slice(2, -2)}</strong>
      : p
  )
}

function CodeTag({ code }) {
  const prefix = (code || '').slice(0, 2)
  return (
    <span style={{
      display: 'inline-block', padding: '1px 5px', borderRadius: 3, fontSize: 11, fontWeight: 600,
      background: vocColor(prefix) + '22', color: vocColor(prefix), marginRight: 4, whiteSpace: 'nowrap',
    }}>
      {code}
    </span>
  )
}

function LevelBadge({ level }) {
  const colors = { S1: '#EF553B', S2: '#FFA15A', S3: '#FECB52', S4: '#00CC96' }
  const c = colors[level] || '#aaa'
  return level
    ? <span style={{ padding: '1px 6px', borderRadius: 3, fontSize: 11, fontWeight: 600, background: c + '22', color: c }}>{level}</span>
    : <span style={{ color: '#ccc' }}>-</span>
}

const VOC_PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100]

function VocPageSizeSelect({ value, onChange }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="pg-size-select" onBlur={() => setOpen(false)} tabIndex={0}>
      <div className="pg-size-trigger" onClick={() => setOpen(o => !o)}>
        {value}条/页 <span className="pg-size-arrow">{open ? '∧' : '∨'}</span>
      </div>
      {open && (
        <div className="pg-size-dropdown">
          {VOC_PAGE_SIZE_OPTIONS.map(s => (
            <div key={s} className={`pg-size-option${s === value ? ' active' : ''}`}
              onMouseDown={() => { onChange(s); setOpen(false) }}>
              {s}条/页
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function VocDetailTable({ rows, loading, defaultPageSize = 20,
  editPhenMains, editPhenSubsByMain, editRcMains, editRcSubsByMain }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [expandedNo, setExpandedNo] = useState(null)
  const [loadingNo, setLoadingNo]   = useState(null)
  const [aiResults, setAiResults]   = useState({})  // no -> { content, cached }
  const [editingNo, setEditingNo]       = useState(null)
  const [editValues, setEditValues]     = useState({})
  const [savingEdit, setSavingEdit]     = useState(false)
  const [editOverrides, setEditOverrides] = useState({})  // no -> {phenomenonMain,phenomenonSub,rootCauseMain,rootCauseSub}

  const phenMains = useMemo(() =>
    editPhenMains ?? [...new Set(rows.map(r => r.phenomenonMain).filter(Boolean))].sort()
  , [editPhenMains, rows])

  const phenSubsForMain = useMemo(() => {
    if (editPhenSubsByMain) return editPhenSubsByMain[editValues.phenomenonMain] || []
    const src = editValues.phenomenonMain ? rows.filter(r => r.phenomenonMain === editValues.phenomenonMain) : rows
    return [...new Set(src.map(r => r.phenomenonSub).filter(Boolean))].sort()
  }, [editPhenSubsByMain, editValues.phenomenonMain, rows])

  const rcMains = useMemo(() =>
    editRcMains ?? [...new Set(rows.map(r => r.rootCauseMain).filter(Boolean))].sort()
  , [editRcMains, rows])

  const rcSubsForMain = useMemo(() => {
    if (editRcSubsByMain) return editRcSubsByMain[editValues.rootCauseMain] || []
    const src = editValues.rootCauseMain ? rows.filter(r => r.rootCauseMain === editValues.rootCauseMain) : rows
    return [...new Set(src.map(r => r.rootCauseSub).filter(Boolean))].sort()
  }, [editRcSubsByMain, editValues.rootCauseMain, rows])

  const startVocEdit = (row) => {
    const ov = editOverrides[row.no] || {}
    setEditValues({
      phenomenonMain: ov.phenomenonMain ?? row.phenomenonMain ?? '',
      phenomenonSub:  ov.phenomenonSub  ?? row.phenomenonSub  ?? '',
      rootCauseMain:  ov.rootCauseMain  ?? row.rootCauseMain  ?? '',
      rootCauseSub:   ov.rootCauseSub   ?? row.rootCauseSub   ?? '',
    })
    setEditingNo(row.no)
  }

  const handleVocSave = async (no) => {
    setSavingEdit(true)
    try {
      await updateVocClassify(no,
        editValues.phenomenonMain, editValues.phenomenonSub,
        editValues.rootCauseMain,  editValues.rootCauseSub)
      setEditOverrides(prev => ({ ...prev, [no]: { ...editValues } }))
      setEditingNo(null)
    } catch { /* silent */ } finally {
      setSavingEdit(false)
    }
  }

  useEffect(() => { setPage(1) }, [rows, pageSize])
  const totalPages = Math.ceil(rows.length / pageSize) || 1
  const pageRows = rows.slice((page - 1) * pageSize, page * pageSize)

  const handleAiClick = async (row) => {
    const no = row.no
    if (expandedNo === no) { setExpandedNo(null); return }
    if (aiResults[no]) { setExpandedNo(no); return }
    setLoadingNo(no)
    setExpandedNo(no)
    try {
      const data = await troubleshootVoc(no)
      setAiResults(prev => ({ ...prev, [no]: { content: data.content, cached: data.cached } }))
    } catch (e) {
      setAiResults(prev => ({ ...prev, [no]: { content: '分析失败，请稍后重试。', cached: false } }))
    } finally {
      setLoadingNo(null)
    }
  }

  const handleReanalyze = async (no) => {
    setLoadingNo(no)
    setAiResults(prev => { const n = { ...prev }; delete n[no]; return n })
    try {
      const data = await troubleshootVoc(no, true)
      setAiResults(prev => ({ ...prev, [no]: { content: data.content, cached: false } }))
    } catch (e) {
      setAiResults(prev => ({ ...prev, [no]: { content: '分析失败，请稍后重试。', cached: false } }))
    } finally {
      setLoadingNo(null)
    }
  }

  const pageNums = useMemo(() => {
    const all = Array.from({ length: totalPages }, (_, i) => i + 1)
      .filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 2)
    const result = []
    all.forEach((p, i) => {
      if (i > 0 && p - all[i - 1] > 1) result.push('…')
      result.push(p)
    })
    return result
  }, [page, totalPages])

  const COL_COUNT = 12

  return (
    <div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#fafafa', borderBottom: '1px solid #eee' }}>
              {['工单编号', '发生日期', '项目名称', '标题', '月份', '大区', '产品线', '等级', '现象分类', '根因分类', 'AI 排查', '操作'].map(h => (
                <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600, color: '#555', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, i) => {
              const isExpanded = expandedNo === row.no
              const isLoading  = loadingNo === row.no
              const hasResult  = !!aiResults[row.no]
              const isCached   = aiResults[row.no]?.cached
              const isEditing  = editingNo === row.no
              const ov = editOverrides[row.no] || {}
              const dispPhenMain = ov.phenomenonMain ?? row.phenomenonMain
              const dispPhenSub  = ov.phenomenonSub  ?? row.phenomenonSub
              const dispRcMain   = ov.rootCauseMain   ?? row.rootCauseMain
              const dispRcSub    = ov.rootCauseSub    ?? row.rootCauseSub
              const dispRcPending = ov.rootCauseMain !== undefined
                ? !ov.rootCauseMain
                : row.rootCausePending
              return [
                <tr key={row.no} style={{ borderBottom: (isExpanded || isEditing) ? 'none' : '1px solid #f5f5f5', background: i % 2 === 0 ? '#fff' : '#fafbff' }}>
                  <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                    <a href={row.vocId
                          ? `https://portal.geekplus.com/static/rsmp/#/ticket/createRCA/${row.vocId}`
                          : ticketUrl(row.no)}
                       target="_blank" rel="noreferrer"
                       style={{ color: '#636EFA', textDecoration: 'none', fontWeight: 600 }}>
                      {row.no}
                    </a>
                  </td>
                  <td style={{ padding: '7px 10px', color: '#666', whiteSpace: 'nowrap' }}>{row.receiveDate || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#666', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.projectName || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#444', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.title || ''}>{row.title || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#666' }}>{row.receiveMon || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#666' }}>{row.region || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#666' }}>{row.productLine || '-'}</td>
                  <td style={{ padding: '7px 10px' }}><LevelBadge level={row.level} /></td>
                  <td style={{ padding: '7px 10px', maxWidth: 200 }}>
                    {dispPhenMain
                      ? <><CodeTag code={dispPhenMain} />{dispPhenSub && <span style={{ color: '#999', fontSize: 11 }}> › {dispPhenSub}</span>}</>
                      : <span style={{ color: '#ccc' }}>-</span>}
                  </td>
                  <td style={{ padding: '7px 10px', maxWidth: 200 }}>
                    {dispRcPending
                      ? <span style={{ color: '#ccc', fontSize: 11 }}>根因待补充</span>
                      : dispRcMain
                        ? <><CodeTag code={dispRcMain} />{dispRcSub && <span style={{ color: '#999', fontSize: 11 }}> › {dispRcSub}</span>}</>
                        : <span style={{ color: '#ccc' }}>-</span>}
                  </td>
                  <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                    <button
                      onClick={() => handleAiClick(row)}
                      disabled={isLoading}
                      style={{
                        padding: '2px 10px', fontSize: 11, fontWeight: 600, borderRadius: 4, cursor: isLoading ? 'default' : 'pointer',
                        border: '1px solid', transition: 'all 0.15s',
                        borderColor: isExpanded ? '#636EFA' : '#ddd',
                        background: isExpanded ? '#636EFA' : '#fff',
                        color: isExpanded ? '#fff' : '#636EFA',
                      }}>
                      {isLoading ? '分析中…' : isExpanded ? '收起' : 'AI 排查'}
                    </button>
                  </td>
                  <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>
                    <button
                      onClick={() => isEditing ? setEditingNo(null) : startVocEdit(row)}
                      title={isEditing ? '取消编辑' : '修改分类'}
                      style={{ padding: '2px 7px', fontSize: 12, borderRadius: 4, border: '1px solid', cursor: 'pointer', transition: 'all 0.15s',
                        borderColor: isEditing ? '#ef553b' : '#ddd',
                        background: isEditing ? '#fff0ee' : '#fff',
                        color: isEditing ? '#ef553b' : '#888' }}>
                      {isEditing ? '✕' : '✎'}
                    </button>
                  </td>
                </tr>,
                isExpanded && (
                  <tr key={`${row.no}-ai`} style={{ borderBottom: isEditing ? 'none' : '1px solid #f5f5f5' }}>
                    <td colSpan={COL_COUNT} style={{ padding: 0 }}>
                      <div style={{ background: '#f7f8ff', borderLeft: '3px solid #636EFA', padding: '16px 20px', margin: '0 0 2px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#636EFA' }}>
                            AI 排查分析 · {row.no}
                            {isCached && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 400, color: '#aaa', border: '1px solid #e0e0e0', borderRadius: 3, padding: '1px 5px' }}>已缓存</span>}
                          </span>
                          {hasResult && !isLoading && (
                            <button onClick={() => handleReanalyze(row.no)}
                              style={{ fontSize: 11, padding: '2px 8px', border: '1px solid #ddd', borderRadius: 3, cursor: 'pointer', background: '#fff', color: '#888' }}>
                              重新分析
                            </button>
                          )}
                        </div>
                        {isLoading && !hasResult
                          ? <div style={{ color: '#aaa', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid #636EFA', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                              正在调用 AI 分析，请稍候…
                            </div>
                          : <MdBlock text={aiResults[row.no]?.content} />
                        }
                      </div>
                    </td>
                  </tr>
                ),
                isEditing && (
                  <tr key={`${row.no}-edit`} style={{ borderBottom: '1px solid #f5f5f5' }}>
                    <td colSpan={COL_COUNT} style={{ padding: 0 }}>
                      <div style={{ background: '#fffbf0', borderLeft: '3px solid #f5a623', padding: '12px 20px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12, color: '#888', whiteSpace: 'nowrap', fontWeight: 600 }}>修改分类：</span>
                        <span style={{ fontSize: 11, color: '#aaa', whiteSpace: 'nowrap' }}>现象主类</span>
                        <select value={editValues.phenomenonMain || ''} onChange={e => setEditValues(v => ({ ...v, phenomenonMain: e.target.value, phenomenonSub: '' }))}
                          style={{ fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid #ddd', minWidth: 140 }}>
                          <option value="">（未分类）</option>
                          {phenMains.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                        <select value={editValues.phenomenonSub || ''} onChange={e => setEditValues(v => ({ ...v, phenomenonSub: e.target.value }))}
                          style={{ fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid #ddd', minWidth: 140 }}>
                          <option value="">（现象子类）</option>
                          {phenSubsForMain.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <span style={{ fontSize: 11, color: '#aaa', whiteSpace: 'nowrap', marginLeft: 8 }}>根因主类</span>
                        <select value={editValues.rootCauseMain || ''} onChange={e => setEditValues(v => ({ ...v, rootCauseMain: e.target.value, rootCauseSub: '' }))}
                          style={{ fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid #ddd', minWidth: 140 }}>
                          <option value="">（未分类）</option>
                          {rcMains.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                        <select value={editValues.rootCauseSub || ''} onChange={e => setEditValues(v => ({ ...v, rootCauseSub: e.target.value }))}
                          style={{ fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid #ddd', minWidth: 140 }}>
                          <option value="">（根因子类）</option>
                          {rcSubsForMain.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <button onClick={() => handleVocSave(row.no)} disabled={savingEdit}
                          style={{ fontSize: 11, padding: '3px 12px', borderRadius: 4, border: '1px solid #00b87a', background: '#00b87a', color: '#fff', cursor: 'pointer', opacity: savingEdit ? 0.7 : 1, marginLeft: 8 }}>
                          {savingEdit ? '保存中…' : '确认'}
                        </button>
                        <button onClick={() => setEditingNo(null)}
                          style={{ fontSize: 11, padding: '3px 12px', borderRadius: 4, border: '1px solid #ddd', background: '#fff', cursor: 'pointer' }}>
                          取消
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              ]
            })}
            {rows.length === 0 && !loading && (
              <tr><td colSpan={COL_COUNT} style={{ textAlign: 'center', color: '#ccc', padding: 24 }}>暂无数据</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="table-pagination">
        <VocPageSizeSelect value={pageSize} onChange={v => { setPageSize(v); setPage(1) }} />
        <button className="pg-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>‹</button>
        {pageNums.map((p, i) => typeof p === 'string'
          ? <span key={`e${i}`} className="pg-ellipsis">{p}</span>
          : <button key={p} className={`pg-btn${p === page ? ' active' : ''}`} onClick={() => setPage(p)}>{p}</button>
        )}
        <button className="pg-btn" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>›</button>
        <span style={{ fontSize: 12, color: '#aaa', marginLeft: 8 }}>共 {rows.length} 条</span>
      </div>
    </div>
  )
}

// ── VocDrillSection ────────────────────────────────────────────────────────

const DRILL_TABS = [
  { key: 'phenomenon', label: '现象视角', mainKey: 'phenomenonMain', subKey: 'phenomenonSub' },
  { key: 'rootcause',  label: '根因视角', mainKey: 'rootCauseMain',  subKey: 'rootCauseSub'  },
]

function VocDrillSection({ vocList, drillTab, setDrillTab, drillExpandedMain, setDrillExpandedMain, drillExpandedSub, setDrillExpandedSub }) {
  const [subRegionFilter, setSubRegionFilter] = useState(null)
  const [treeCache, setTreeCache]             = useState({})   // "main|||sub" -> { content, recordCount, generatedAt } | 'loading' | 'error'
  const subTableRef = useRef(null)

  const tabCfg = DRILL_TABS.find(t => t.key === drillTab)

  useEffect(() => { setDrillExpandedSub(null); setSubRegionFilter(null) }, [drillTab])
  useEffect(() => { setDrillExpandedSub(prev => prev?.main === drillExpandedMain ? prev : null) }, [drillExpandedMain])
  useEffect(() => { setSubRegionFilter(null) }, [drillExpandedSub])

  // 子类展开时自动查排查树（只在现象视角）
  useEffect(() => {
    if (!drillExpandedSub || drillTab !== 'phenomenon') return
    const { main, sub } = drillExpandedSub
    const key = `${main}|||${sub}`
    if (treeCache[key]) return   // 已有缓存
    setTreeCache(prev => ({ ...prev, [key]: 'loading' }))
    getVocTreeContent(main, sub)
      .then(data => {
        setTreeCache(prev => ({ ...prev, [key]: data?.content ? data : null }))
      })
      .catch(() => setTreeCache(prev => ({ ...prev, [key]: null })))
  }, [drillExpandedSub, drillTab])

  const mainDist = useMemo(() => {
    const counts = {}
    vocList.forEach(r => {
      const k = r[tabCfg.mainKey] || '未分类'
      counts[k] = (counts[k] || 0) + 1
    })
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([key, cnt]) => ({ key, cnt }))
  }, [vocList, tabCfg.mainKey])

  const subDist = useMemo(() => {
    if (!drillExpandedMain) return []
    const counts = {}
    vocList
      .filter(r => (r[tabCfg.mainKey] || '未分类') === drillExpandedMain)
      .forEach(r => { const k = r[tabCfg.subKey] || '未细分'; counts[k] = (counts[k] || 0) + 1 })
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([key, cnt]) => ({ key, cnt }))
  }, [vocList, tabCfg, drillExpandedMain])

  const subRows = useMemo(() => {
    if (!drillExpandedSub) return []
    return vocList.filter(r =>
      (r[tabCfg.mainKey] || '未分类') === drillExpandedSub.main &&
      (r[tabCfg.subKey]  || '未细分') === drillExpandedSub.sub
    )
  }, [vocList, tabCfg, drillExpandedSub])

  const regionData = useMemo(() => {
    const counts = {}
    subRows.forEach(r => { const k = r.region || '未知'; counts[k] = (counts[k] || 0) + 1 })
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([key, cnt]) => ({ key, cnt }))
  }, [subRows])

  const maxRegion = regionData[0]?.cnt || 1
  const displayRows = subRegionFilter ? subRows.filter(r => r.region === subRegionFilter) : subRows

  if (!vocList.length) return null

  return (
    <div>
      {/* Tab bar */}
      <div style={{ display: 'flex', gap: 0, marginBottom: 16, borderBottom: '1px solid #f0f0f0' }}>
        {DRILL_TABS.map(({ key, label }) => (
          <button key={key} onClick={() => setDrillTab(key)} style={{
            padding: '7px 18px', border: 'none', background: 'none', cursor: 'pointer',
            fontSize: 13, fontWeight: 600,
            color: drillTab === key ? '#636EFA' : '#888',
            borderBottom: drillTab === key ? '2px solid #636EFA' : '2px solid transparent',
            marginBottom: -1,
          }}>{label}</button>
        ))}
      </div>

      {/* Accordion */}
      <div>
        {mainDist.map(({ key: main, cnt }) => (
          <div key={main} style={{ marginBottom: 6 }}>
            <div
              onClick={() => { setDrillExpandedMain(prev => prev === main ? null : main); setDrillExpandedSub(null) }}
              style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
                background: '#fafafa', borderRadius: drillExpandedMain === main ? '6px 6px 0 0' : 6,
                cursor: 'pointer', borderLeft: `4px solid ${vocColor(main)}`, userSelect: 'none',
              }}
            >
              <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: '#222' }}>{main}</span>
              <span style={{ fontSize: 13, color: '#666' }}>{cnt} 条</span>
              <span style={{ fontSize: 12, color: '#aaa' }}>{drillExpandedMain === main ? '▲' : '▼'}</span>
            </div>

            {drillExpandedMain === main && (
              <div style={{ border: '1px solid #eee', borderTop: 'none', borderRadius: '0 0 6px 6px', padding: '8px 12px' }}>
                {subDist.map(({ key: sub, cnt: subCnt }) => {
                  const isSubExpanded = drillExpandedSub?.main === main && drillExpandedSub?.sub === sub
                  const treeKey = `${main}|||${sub}`
                  const treeVal = treeCache[treeKey]
                  const treeLoading = treeVal === 'loading'
                  const treeContent = treeVal && treeVal !== 'loading' && treeVal !== 'error' ? treeVal.content : null

                  return (
                    <div key={sub} style={{ marginBottom: 4 }}>
                      <div
                        onClick={() => setDrillExpandedSub(prev =>
                          prev?.main === main && prev?.sub === sub ? null : { main, sub }
                        )}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px',
                          background: isSubExpanded ? '#f0f2ff' : '#fff',
                          border: '1px solid #f0f0f0', borderRadius: 4,
                          cursor: 'pointer', userSelect: 'none',
                        }}
                      >
                        <span style={{ flex: 1, fontSize: 12, color: '#444' }}>{sub}</span>
                        <span style={{ fontSize: 12, color: '#888' }}>{subCnt} 条</span>
                        <span style={{ fontSize: 11, color: '#aaa' }}>{isSubExpanded ? '▲' : '▼'}</span>
                      </div>

                      {isSubExpanded && (
                        <div style={{ padding: '12px 10px 8px', background: '#fafbff', border: '1px solid #eef', borderRadius: '0 0 4px 4px' }}>

                          {/* ── 排查树面板（仅现象视角） ── */}
                          {drillTab === 'phenomenon' && (
                            <div style={{ marginBottom: 16, border: '1px solid #e0e7ff', borderRadius: 6, overflow: 'hidden' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', background: '#f0f2ff', borderBottom: treeContent ? '1px solid #e0e7ff' : 'none' }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: '#636EFA' }}>排查手册 · {sub}</span>
                              </div>
                              {treeLoading && (
                                <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 8, color: '#aaa', fontSize: 13 }}>
                                  <span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid #636EFA', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                                  加载中…
                                </div>
                              )}
                              {treeContent && (
                                <div style={{ padding: '14px 16px', maxHeight: 480, overflowY: 'auto' }}>
                                  <TreePreview content={treeContent} color={vocColor(main)} />
                                </div>
                              )}
                              {!treeContent && !treeLoading && (
                                <div style={{ padding: '12px 16px', color: '#bbb', fontSize: 13 }}>
                                  该分类暂无排查手册，请前往「故障排查树」页面创建。
                                </div>
                              )}
                            </div>
                          )}

                          {/* ── 大区分布 ── */}
                          {regionData.length > 0 && (
                            <div style={{ marginBottom: 14 }}>
                              <div style={{ fontSize: 12, fontWeight: 600, color: '#555', marginBottom: 8 }}>「{sub}」大区分布</div>
                              {regionData.map(({ key: region, cnt: rCnt }) => (
                                <div key={region}
                                  onClick={() => setSubRegionFilter(p => p === region ? null : region)}
                                  style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5, cursor: 'pointer', opacity: subRegionFilter && subRegionFilter !== region ? 0.35 : 1 }}
                                >
                                  <span style={{ minWidth: 72, fontSize: 12, textAlign: 'right', color: '#555', flexShrink: 0 }}>{region}</span>
                                  <div style={{ flex: 1, height: 14, background: '#f0f0f0', borderRadius: 3, overflow: 'hidden' }}>
                                    <div style={{ width: `${(rCnt / maxRegion) * 100}%`, height: '100%', background: vocColor(main), borderRadius: 3, opacity: 0.8 }} />
                                  </div>
                                  <span style={{ minWidth: 28, fontSize: 12, color: vocColor(main), fontWeight: 600, textAlign: 'right' }}>{rCnt}</span>
                                </div>
                              ))}
                              {subRegionFilter && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                                  <span style={{ fontSize: 12, color: '#636EFA' }}>已选大区：{subRegionFilter}</span>
                                  <button onClick={e => { e.stopPropagation(); setSubRegionFilter(null) }}
                                    style={{ fontSize: 11, padding: '1px 6px', border: '1px solid #ddd', borderRadius: 3, cursor: 'pointer', background: '#fff' }}>×</button>
                                </div>
                              )}
                            </div>
                          )}

                          {/* ── 明细表 ── */}
                          <div ref={subTableRef}>
                            <VocDetailTable rows={displayRows} loading={false} defaultPageSize={10} />
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
