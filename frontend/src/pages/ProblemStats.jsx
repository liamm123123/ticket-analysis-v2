import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { getProblemStats, getProblemTrend, getProblemSaAnalysis, getProblemList } from '../api'
import { DateRangePicker } from '../components/DateRangePicker'
import { AutoSizePlot } from '../components/Charts'

const PALETTE = ['#636EFA','#00CC96','#FFA15A','#AB63FA','#EF553B','#19D3F3','#FF6692','#FECB52']

const PRESETS = [
  { label: '本周', preset: 'thisWeek' },
  { label: '本月', preset: 'thisMonth' },
  { label: '本季', preset: 'thisQuarter' },
  { label: '今年', preset: 'thisYear' },
  { label: '上周', preset: 'lastWeek' },
  { label: '上月', preset: 'lastMonth' },
  { label: '上季', preset: 'lastQuarter' },
  { label: '去年', preset: 'lastYear' },
]

function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function currentMonthStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function prevMonthStr(mon) {
  const [y, m] = mon.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function monthRange(yyyyMM) {
  const [y, m] = yyyyMM.split('-').map(Number)
  return { start: `${yyyyMM}-01`, end: fmtDate(new Date(y, m, 0)) }
}
function thisWeekRange() {
  const today = new Date(), day = today.getDay() || 7
  const mon = new Date(today); mon.setDate(today.getDate() - day + 1)
  const sun = new Date(mon); sun.setDate(mon.getDate() + 6)
  return { start: fmtDate(mon), end: fmtDate(sun) }
}
function lastWeekRange() {
  const { start } = thisWeekRange()
  const s = new Date(start); s.setDate(s.getDate() - 7)
  const e = new Date(s); e.setDate(s.getDate() + 6)
  return { start: fmtDate(s), end: fmtDate(e) }
}
function thisQuarterRange() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1
  const q = Math.ceil(m / 3), s = (q - 1) * 3 + 1
  const months = [s, s + 1, s + 2].map(mo => `${y}-${String(mo).padStart(2, '0')}`)
  return { start: months[0] + '-01', end: monthRange(months[2]).end }
}
function lastQuarterRange() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1
  const q = Math.ceil(m / 3), pq = q === 1 ? 4 : q - 1, py = q === 1 ? y - 1 : y
  const s = (pq - 1) * 3 + 1
  const months = [s, s + 1, s + 2].map(mo => `${py}-${String(mo).padStart(2, '0')}`)
  return { start: months[0] + '-01', end: monthRange(months[2]).end }
}
function presetToRange(preset) {
  const cur = currentMonthStr()
  switch (preset) {
    case 'thisWeek':    return thisWeekRange()
    case 'lastWeek':    return lastWeekRange()
    case 'thisMonth':   return monthRange(cur)
    case 'lastMonth':   return monthRange(prevMonthStr(cur))
    case 'thisQuarter': return thisQuarterRange()
    case 'lastQuarter': return lastQuarterRange()
    case 'thisYear':    { const y = new Date().getFullYear(); return { start: `${y}-01-01`, end: `${y}-12-31` } }
    case 'lastYear':    { const y = new Date().getFullYear() - 1; return { start: `${y}-01-01`, end: `${y}-12-31` } }
    default: return null
  }
}

export default function ProblemStats() {
  const supportLevel = 'L2'
  const [projectType, setProjectType] = useState('all')
  const [datePreset, setDatePreset] = useState('thisMonth')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd]   = useState('')
  const [data, setData]               = useState(null)
  const [trendData, setTrendData]     = useState(null)
  const [saAnalysis, setSaAnalysis]   = useState(null)
  const [loading, setLoading]         = useState(false)
  const [saLoading, setSaLoading]     = useState(false)
  const [copied, setCopied]           = useState(false)
  const [projectPage, setProjectPage] = useState(0)
  const [selectedCell, setSelectedCell] = useState(null)
  const [problemList, setProblemList] = useState([])
  const [problemListLoading, setProblemListLoading] = useState(false)
  const [filterProject, setFilterProject] = useState('')
  const [detailPage, setDetailPage] = useState(0)
  const [otherAllData, setOtherAllData] = useState(null)
  const [otherExpanded, setOtherExpanded] = useState(false)
  const [otherPage, setOtherPage] = useState(0)
  const reqId = useRef(0)
  const listReqId = useRef(0)

  const DETAIL_PAGE_SIZE = 10
  const projectOptions = useMemo(() => {
    const set = new Set()
    problemList.forEach(p => {
      if (p.projectNames) p.projectNames.split(', ').forEach(pn => { if (pn.trim()) set.add(pn.trim()) })
    })
    return [...set].sort()
  }, [problemList])
  const filteredProblemList = useMemo(() =>
    filterProject ? problemList.filter(p => p.projectNames && p.projectNames.split(', ').map(s => s.trim()).includes(filterProject)) : problemList,
    [problemList, filterProject]
  )
  const detailTotalPages = Math.ceil(filteredProblemList.length / DETAIL_PAGE_SIZE)
  const pagedProblemList = filteredProblemList.slice(detailPage * DETAIL_PAGE_SIZE, (detailPage + 1) * DETAIL_PAGE_SIZE)

  const { start: startDate, end: endDate } = useMemo(() => {
    if (datePreset === 'custom') return { start: customStart, end: customEnd || customStart }
    return presetToRange(datePreset) || { start: '', end: '' }
  }, [datePreset, customStart, customEnd])

  const handlePreset = (preset) => { setDatePreset(preset); setCustomStart(''); setCustomEnd('') }
  const handleCustomDate = (s, e) => { setCustomStart(s); setCustomEnd(e); if (s || e) setDatePreset('custom') }

  const handleCellClick = async (pic, status, statusLabel, count, levelOverride) => {
    if (selectedCell && selectedCell.pic === pic && selectedCell.status === status) {
      setSelectedCell(null); setProblemList([]); return
    }
    const id = ++listReqId.current
    setSelectedCell({ pic, status, statusLabel, count })
    setProblemListLoading(true)
    setProblemList([])
    setFilterProject('')
    setDetailPage(0)
    try {
      const list = await getProblemList(startDate, endDate, levelOverride || supportLevel, projectType === 'sa', pic || null, status || null)
      if (listReqId.current !== id) return
      setProblemList(list)
    } catch (e) {
      if (listReqId.current !== id) return
      console.error(e)
    } finally {
      if (listReqId.current === id) setProblemListLoading(false)
    }
  }

  const handleProjectCellClick = async (projectName, status, statusLabel, count) => {
    if (selectedCell?.projectName === projectName && selectedCell?.status === status) {
      setSelectedCell(null); setProblemList([]); return
    }
    const id = ++listReqId.current
    setSelectedCell({ projectName, status, statusLabel, count })
    setProblemListLoading(true)
    setProblemList([])
    setFilterProject('')
    setDetailPage(0)
    try {
      const list = await getProblemList(startDate, endDate, '%', projectType === 'sa', null, status || null, projectName, true)
      if (listReqId.current !== id) return
      setProblemList(list)
    } catch (e) {
      if (listReqId.current !== id) return
      console.error(e)
    } finally {
      if (listReqId.current === id) setProblemListLoading(false)
    }
  }

  const fetchAll = useCallback(async (level, start, end, saOnly) => {
    const id = ++reqId.current
    setLoading(true)
    setSaLoading(true)
    setProjectPage(0)
    setSelectedCell(null)
    setProblemList([])
    setFilterProject('')
    setDetailPage(0)
    setOtherPage(0)
    try {
      const [stats, trend, allStats] = await Promise.all([
        getProblemStats(start, end, false, level, saOnly),
        getProblemTrend(start, end, level, saOnly),
        getProblemStats(start, end, false, '%', saOnly),
      ])
      if (reqId.current !== id) return
      setData(stats)
      setTrendData(trend)
      setOtherAllData(allStats)
    } catch (e) {
      console.error(e)
    } finally {
      if (reqId.current === id) setLoading(false)
    }
    try {
      const sa = await getProblemSaAnalysis(start, end, saOnly)
      if (reqId.current !== id) return
      setSaAnalysis(sa)
    } catch (e) {
      console.error(e)
    } finally {
      if (reqId.current === id) setSaLoading(false)
    }
  }, [])

  useEffect(() => { if (startDate && endDate) fetchAll(supportLevel, startDate, endDate, projectType === 'sa') }, [supportLevel, projectType, startDate, endDate, fetchAll])

  const handleCopy = () => {
    if (!data) return
    const saTag = projectType === 'sa' ? 'SA ' : ''
    const picMap = {}
    data.byPic.forEach(r => { if (!picMap[r.pic]) picMap[r.pic] = []; picMap[r.pic].push(r) })
    const picLines = Object.entries(picMap)
      .sort((a, b) => b[1].reduce((s, r) => s + r.count, 0) - a[1].reduce((s, r) => s + r.count, 0))
      .flatMap(([pic, rows]) => {
        const total = rows.reduce((s, r) => s + r.count, 0)
        const statusParts = [...rows].sort((a, b) => b.count - a.count).map(r => `${r.statusLabel || r.status} ${r.count}条`)
        return [`  ${pic}（共${total}条）：${statusParts.join('、')}`]
      })
    const statusLines = data.statusDistribution.map(r => {
      const pct = data.total ? ((r.count / data.total) * 100).toFixed(1) : 0
      return `  ${r.statusLabel || r.status}  ${r.count}条（${pct}%）`
    })
    const lines = [
      `📋 ${saTag}${supportLevel} 问题统计（${startDate} → ${endDate}）`,
      `合计 ${data.total} 条`, '',
      '▌ 状态分布', ...statusLines, '',
      '▌ 按负责人', ...picLines,
    ]
    navigator.clipboard.writeText(lines.join('\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) })
  }

  const monthlyPresets = new Set(['thisQuarter', 'lastQuarter', 'thisYear', 'lastYear'])
  const chartTrendData = useMemo(() => {
    if (!trendData?.length) return []
    if (!monthlyPresets.has(datePreset)) return trendData
    const map = {}
    trendData.forEach(r => {
      const mon = r.day.slice(0, 7)
      map[mon] = (map[mon] || 0) + r.count
    })
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b)).map(([mon, count]) => ({ day: mon, count }))
  }, [trendData, datePreset])

  const otherByPicEntries = useMemo(() => {
    if (!otherAllData || !data) return []
    const l2Pics = new Set(data.byPic.map(r => r.pic))
    return otherAllData.byPic.filter(r => !l2Pics.has(r.pic))
  }, [otherAllData, data])

  const mergedStatusOrder = useMemo(() => {
    if (!data) return []
    const l2 = [...data.statusDistribution].sort((a, b) => b.count - a.count).map(r => r.status)
    const extra = [...new Set(otherByPicEntries.map(r => r.status))].filter(s => !l2.includes(s))
    return [...l2, ...extra]
  }, [data, otherByPicEntries])

  const mergedStatusLabels = useMemo(() => {
    const m = {}
    if (data) data.byPic.forEach(r => { m[r.status] = r.statusLabel || r.status })
    otherByPicEntries.forEach(r => { m[r.status] = r.statusLabel || r.status })
    return m
  }, [data, otherByPicEntries])

  const SectionTitle = ({ label, color = '#636EFA' }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 14 }}>
      <div style={{ width: 4, height: 16, borderRadius: 2, background: color, flexShrink: 0 }} />
      <span style={{ fontSize: 14, fontWeight: 600, color: '#2c2c2c', letterSpacing: 0.2 }}>{label}</span>
    </div>
  )

  return (
    <div style={{ padding: '0 8px' }}>
      {/* 筛选面板 */}
      <div style={{ background: '#f5f7fa', border: '1px solid #e8eaf0', borderRadius: 8, padding: '12px 16px', marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <span style={{ fontSize: 13, color: '#888', minWidth: 52 }}>项目级别：</span>
          {[{value:'all',label:'所有'},{value:'sa',label:'SA'}].map(o => (
            <button key={o.value} className={projectType === o.value ? 'btn-primary btn-sm' : 'btn-outline btn-sm'} onClick={() => setProjectType(o.value)}>{o.label}</button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: '#888', minWidth: 52 }}>时间范围：</span>
          {PRESETS.map(p => (
            <button key={p.preset} className={`preset-btn ${datePreset === p.preset ? 'active' : ''}`}
              onClick={() => handlePreset(p.preset)}>{p.label}</button>
          ))}
          <DateRangePicker start={customStart} end={customEnd} onChange={handleCustomDate} />
        </div>
      </div>

      {/* 首次加载：无数据时全屏 spinner */}
      {loading && !data && <div className="empty" style={{ padding: '60px 0' }}>加载中…</div>}

      {data && (
      <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 0.15s', pointerEvents: loading ? 'none' : 'auto' }}>
      {loading && (
        <div style={{ textAlign: 'right', fontSize: 12, color: '#636EFA', marginBottom: 8 }}>更新中…</div>
      )}
        {/* 状态分布 + 按负责人 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginBottom: 20 }}>
          <div className="chart-card">
            <SectionTitle label="状态分布" color="#636EFA" />
            {data.statusDistribution.length ? (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f5f7fa' }}>
                    <th style={{ padding: '8px 14px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>状态</th>
                    <th style={{ padding: '8px 14px', textAlign: 'right', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', width: 80 }}>数量</th>
                    <th style={{ padding: '8px 14px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', width: 300 }}>占比</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.statusDistribution].sort((a, b) => b.count - a.count).map((r, i) => {
                    const pct = data.total ? (r.count / data.total * 100).toFixed(1) : '0.0'
                    return (
                      <tr key={r.status} style={{ borderBottom: '1px solid #f0f2f5' }}>
                        <td style={{ padding: '10px 14px' }}>
                          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: PALETTE[i % PALETTE.length], marginRight: 8, verticalAlign: 'middle', flexShrink: 0 }} />
                          <span style={{ color: '#333' }}>{r.statusLabel || r.status}</span>
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: '#1a1a1a' }}>{r.count}</td>
                        <td style={{ padding: '10px 14px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ flex: 1, height: 6, background: '#ebebeb', borderRadius: 3, overflow: 'hidden' }}>
                              <div style={{ width: `${pct}%`, height: '100%', background: PALETTE[i % PALETTE.length], borderRadius: 3 }} />
                            </div>
                            <span style={{ color: '#888', fontSize: 12, minWidth: 40, textAlign: 'right' }}>{pct}%</span>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  <tr style={{ borderTop: '2px solid #e8eaf0', background: '#f5f7fa' }}>
                    <td style={{ padding: '10px 14px', fontWeight: 600, color: '#555' }}>合计</td>
                    <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: '#1a1a1a' }}>{data.total}</td>
                    <td style={{ padding: '10px 14px', color: '#aaa', fontSize: 12 }}>100%</td>
                  </tr>
                </tbody>
              </table>
            ) : <div className="empty-chart">暂无数据</div>}
          </div>

          <div className="chart-card">
            <SectionTitle label="按负责人统计" color="#00CC96" />
            {data.byPic.length ? (() => {
              const personMap = {}
              data.byPic.forEach(r => {
                if (!personMap[r.pic]) personMap[r.pic] = { total: 0 }
                personMap[r.pic][r.status] = (personMap[r.pic][r.status] || 0) + r.count
                personMap[r.pic].total += r.count
              })
              const persons = Object.keys(personMap).sort((a, b) => personMap[b].total - personMap[a].total)

              const otherPersonMap = {}
              otherByPicEntries.forEach(r => {
                if (!otherPersonMap[r.pic]) otherPersonMap[r.pic] = { total: 0 }
                otherPersonMap[r.pic][r.status] = (otherPersonMap[r.pic][r.status] || 0) + r.count
                otherPersonMap[r.pic].total += r.count
              })
              const otherPersons = Object.keys(otherPersonMap).sort((a, b) => otherPersonMap[b].total - otherPersonMap[a].total)
              const otherTotal = otherByPicEntries.reduce((s, r) => s + r.count, 0)
              const colSpanTotal = 2 + mergedStatusOrder.length

              const statusTotals = {}
              mergedStatusOrder.forEach(s => { statusTotals[s] = 0 })
              ;[...data.byPic, ...otherByPicEntries].forEach(r => { if (r.status in statusTotals) statusTotals[r.status] += r.count })
              const grandTotal = Object.values(statusTotals).reduce((s, v) => s + v, 0)

              return (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: '#f5f7fa' }}>
                        <th style={{ padding: '8px 14px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>负责人</th>
                        <th style={{ padding: '8px 14px', textAlign: 'right', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', width: 70 }}>合计</th>
                        {mergedStatusOrder.map((s, i) => (
                          <th key={s} style={{ padding: '8px 14px', textAlign: 'right', color: PALETTE[i % PALETTE.length], fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>{mergedStatusLabels[s]}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {persons.map(pic => (
                        <tr key={pic} style={{ borderBottom: '1px solid #f0f2f5' }}>
                          <td style={{ padding: '10px 14px', color: '#333', fontWeight: 500 }}>{pic}</td>
                          <td
                            className={`prob-cell-click${selectedCell?.pic === pic && selectedCell?.status === null ? ' prob-cell-active' : ''}`}
                            onClick={() => handleCellClick(pic, null, '合计', personMap[pic].total)}
                            style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: '#1a1a1a' }}>
                            <span style={{ borderBottom: '1px dashed #636EFA', color: '#636EFA' }}>{personMap[pic].total}</span>
                          </td>
                          {mergedStatusOrder.map((s, i) => (
                            <td key={s}
                              className={personMap[pic][s] ? `prob-cell-click${selectedCell?.pic === pic && selectedCell?.status === s ? ' prob-cell-active' : ''}` : ''}
                              onClick={() => personMap[pic][s] && handleCellClick(pic, s, mergedStatusLabels[s], personMap[pic][s])}
                              style={{ padding: '10px 14px', textAlign: 'right', color: personMap[pic][s] ? '#444' : '#d0d0d0' }}>
                              {personMap[pic][s] ? <span style={{ borderBottom: '1px dashed #aaa' }}>{personMap[pic][s]}</span> : '—'}
                            </td>
                          ))}
                        </tr>
                      ))}

                      {otherPersons.length > 0 && (
                        <tr style={{ borderTop: '2px solid #e8eaf0', background: '#f9fafb', cursor: 'pointer', userSelect: 'none' }}
                          onClick={() => setOtherExpanded(v => !v)}>
                          <td colSpan={colSpanTotal} style={{ padding: '9px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontSize: 13, fontWeight: 600, color: '#555' }}>其他人员</span>
                                <span style={{ fontSize: 12, color: '#aaa' }}>（{otherPersons.length} 人，共 {otherTotal} 条）</span>
                              </div>
                              <span style={{ fontSize: 12, color: '#aaa' }}>{otherExpanded ? '收起 ▲' : '展开 ▼'}</span>
                            </div>
                          </td>
                        </tr>
                      )}

                      {otherExpanded && otherPersons.slice(otherPage * 10, (otherPage + 1) * 10).map(pic => (
                        <tr key={pic} style={{ borderBottom: '1px solid #f0f2f5' }}>
                          <td style={{ padding: '10px 14px', color: '#333', fontWeight: 500 }}>{pic}</td>
                          <td
                            className={`prob-cell-click${selectedCell?.pic === pic && selectedCell?.status === null ? ' prob-cell-active' : ''}`}
                            onClick={() => handleCellClick(pic, null, '合计', otherPersonMap[pic].total, '%')}
                            style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: '#1a1a1a' }}>
                            <span style={{ borderBottom: '1px dashed #636EFA', color: '#636EFA' }}>{otherPersonMap[pic].total}</span>
                          </td>
                          {mergedStatusOrder.map((s, i) => (
                            <td key={s}
                              className={otherPersonMap[pic][s] ? `prob-cell-click${selectedCell?.pic === pic && selectedCell?.status === s ? ' prob-cell-active' : ''}` : ''}
                              onClick={() => otherPersonMap[pic][s] && handleCellClick(pic, s, mergedStatusLabels[s], otherPersonMap[pic][s], '%')}
                              style={{ padding: '10px 14px', textAlign: 'right', color: otherPersonMap[pic][s] ? '#444' : '#d0d0d0' }}>
                              {otherPersonMap[pic][s] ? <span style={{ borderBottom: '1px dashed #aaa' }}>{otherPersonMap[pic][s]}</span> : '—'}
                            </td>
                          ))}
                        </tr>
                      ))}

                      {otherExpanded && otherPersons.length > 10 && (
                        <tr>
                          <td colSpan={colSpanTotal} style={{ padding: '8px 0' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, fontSize: 12, color: '#666' }}>
                              <button onClick={e => { e.stopPropagation(); setOtherPage(p => p - 1) }} disabled={otherPage === 0}
                                style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: otherPage === 0 ? '#f5f5f5' : '#fff', color: otherPage === 0 ? '#bbb' : '#555', cursor: otherPage === 0 ? 'default' : 'pointer', fontSize: 12 }}>上一页</button>
                              <span style={{ color: '#888' }}>第 {otherPage + 1} / {Math.ceil(otherPersons.length / 10)} 页</span>
                              <button onClick={e => { e.stopPropagation(); setOtherPage(p => p + 1) }} disabled={otherPage === Math.ceil(otherPersons.length / 10) - 1}
                                style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: otherPage === Math.ceil(otherPersons.length / 10) - 1 ? '#f5f5f5' : '#fff', color: otherPage === Math.ceil(otherPersons.length / 10) - 1 ? '#bbb' : '#555', cursor: otherPage === Math.ceil(otherPersons.length / 10) - 1 ? 'default' : 'pointer', fontSize: 12 }}>下一页</button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr style={{ borderTop: '2px solid #e8eaf0', background: '#f5f7fa' }}>
                        <td style={{ padding: '10px 14px', fontWeight: 700, color: '#333' }}>合计</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: '#1a1a1a' }}>{grandTotal}</td>
                        {mergedStatusOrder.map(s => (
                          <td key={s} style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: statusTotals[s] ? '#333' : '#d0d0d0' }}>
                            {statusTotals[s] || '—'}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )
            })() : <div className="empty-chart">暂无数据</div>}
          </div>

        </div>

        {/* 问题明细面板（负责人点击） */}
        {selectedCell && 'pic' in selectedCell && (
          <div className="chart-card prob-detail-panel" style={{ marginBottom: 20, border: '1px solid #c7d0f8' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: '#555' }}>
                {selectedCell.pic || selectedCell.projectName} · {selectedCell.statusLabel}
                <span style={{ marginLeft: 6, color: '#636EFA' }}>
                  （{filterProject ? `${filteredProblemList.length} / ${problemList.length}` : problemList.length} 条）
                </span>
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {!problemListLoading && projectOptions.length > 1 && (
                  <select value={filterProject}
                    onChange={e => { setFilterProject(e.target.value); setDetailPage(0) }}
                    style={{ fontSize: 12, padding: '3px 7px', border: '1px solid #ddd', borderRadius: 4, color: '#555', background: '#fff', cursor: 'pointer', maxWidth: 220 }}>
                    <option value="">全部项目</option>
                    {projectOptions.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                )}
                <button className="prob-close-btn"
                  onClick={() => { setSelectedCell(null); setProblemList([]); setFilterProject(''); setDetailPage(0) }}
                  style={{ background: '#f0f0f0', border: '1px solid #ddd', borderRadius: 4, cursor: 'pointer', fontSize: 16, color: '#666', lineHeight: 1, padding: '4px 9px' }}>×</button>
              </div>
            </div>
            {problemListLoading ? (
              <div className="empty-chart" style={{ color: '#aaa' }}>加载中…</div>
            ) : filteredProblemList.length === 0 ? (
              <div className="empty-chart">暂无数据</div>
            ) : (
              <>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr style={{ background: '#f5f7fa' }}>
                        <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', whiteSpace: 'nowrap' }}>编号</th>
                        <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>标题</th>
                        <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>项目</th>
                        <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', whiteSpace: 'nowrap' }}>状态</th>
                        <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', whiteSpace: 'nowrap' }}>创建日期</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedProblemList.map(p => (
                        <tr key={p.id} className="prob-detail-row" style={{ borderBottom: '1px solid #f0f2f5' }}>
                          <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                            <a href={`https://portal.geekplus.com/static/rsmp/#/problem/problemCreate/${p.id}`}
                              target="_blank" rel="noreferrer"
                              style={{ color: '#636EFA', textDecoration: 'none', fontWeight: 500 }}>
                              {p.no}
                            </a>
                          </td>
                          <td style={{ padding: '8px 12px', color: '#333', maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            title={p.title}>{p.title}</td>
                          <td style={{ padding: '8px 12px', color: '#555', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            title={p.projectNames}>{p.projectNames || '—'}</td>
                          <td style={{ padding: '8px 12px', color: '#555', whiteSpace: 'nowrap' }}>{p.statusLabel || p.status}</td>
                          <td style={{ padding: '8px 12px', color: '#888', whiteSpace: 'nowrap' }}>{p.createdDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {detailTotalPages > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '10px 0 2px', fontSize: 12, color: '#666' }}>
                    <button onClick={() => setDetailPage(p => p - 1)} disabled={detailPage === 0}
                      style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: detailPage === 0 ? '#f5f5f5' : '#fff', color: detailPage === 0 ? '#bbb' : '#555', cursor: detailPage === 0 ? 'default' : 'pointer', fontSize: 12 }}>上一页</button>
                    <span style={{ color: '#888' }}>第 {detailPage + 1} / {detailTotalPages} 页</span>
                    <button onClick={() => setDetailPage(p => p + 1)} disabled={detailPage === detailTotalPages - 1}
                      style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: detailPage === detailTotalPages - 1 ? '#f5f5f5' : '#fff', color: detailPage === detailTotalPages - 1 ? '#bbb' : '#555', cursor: detailPage === detailTotalPages - 1 ? 'default' : 'pointer', fontSize: 12 }}>下一页</button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 时间趋势 */}
        <div className="chart-card" style={{ marginBottom: 20 }}>
          <SectionTitle label="新增问题趋势" color="#636EFA" />
          {chartTrendData?.length ? (() => {
            const maxY = Math.max(...chartTrendData.map(r => r.count))
            const dtick = maxY <= 10 ? 1 : maxY <= 50 ? 5 : maxY <= 200 ? 20 : maxY <= 500 ? 50 : 100
            const xLabels = chartTrendData.map(r => monthlyPresets.has(datePreset) ? r.day : r.day.slice(8))
            const monthLabel = monthlyPresets.has(datePreset) ? [] : [{
              text: [...new Set(chartTrendData.map(r => r.day.slice(0, 7)))].join(' / '),
              xref: 'paper', yref: 'paper', x: 0.99, y: 0.99,
              xanchor: 'right', yanchor: 'top',
              showarrow: false, font: { size: 13, color: '#555', family: 'Arial' },
              bgcolor: 'rgba(255,255,255,0.7)', borderpad: 4,
            }]
            return (
            <AutoSizePlot
              data={[{ type: 'scatter', mode: 'lines+markers', x: xLabels, y: chartTrendData.map(r => r.count), customdata: chartTrendData.map(r => r.day), line: { color: '#636EFA', width: 2 }, marker: { color: '#636EFA', size: 5 }, hovertemplate: '%{customdata}：%{y} 条<extra></extra>' }]}
              layout={{ height: 280, margin: { t: 10, b: 40, l: 50, r: 20 }, annotations: monthLabel, xaxis: { type: 'category', showgrid: false, tickangle: 0, tickfont: { size: 11 } }, yaxis: { showgrid: true, gridcolor: '#f0f0f0', rangemode: 'tozero', dtick }, plot_bgcolor: 'transparent', paper_bgcolor: 'transparent' }}
              config={{ displayModeBar: false }}
            />
            )
          })() : <div className="empty-chart">暂无数据</div>}
        </div>

        {/* 项目问题进展 */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 16 }}>
            <div style={{ width: 4, height: 16, borderRadius: 2, background: '#AB63FA', flexShrink: 0 }} />
            <span style={{ fontSize: 15, fontWeight: 700, color: '#2c2c2c', letterSpacing: 0.2 }}>{projectType === 'sa' ? 'SA ' : ''}当前活跃问题进展</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div className="chart-card">
              {saLoading && !saAnalysis ? (
                <div className="empty-chart" style={{ color: '#aaa' }}>加载中…</div>
              ) : saAnalysis?.activeProjects?.length ? (() => {
                const statusLabels = {}
                saAnalysis.activeProjects.forEach(r => { statusLabels[r.status] = r.statusLabel || r.status })
                const projectMap = {}
                saAnalysis.activeProjects.forEach(r => {
                  if (!projectMap[r.projectName]) projectMap[r.projectName] = { total: 0 }
                  projectMap[r.projectName][r.status] = (projectMap[r.projectName][r.status] || 0) + r.count
                  projectMap[r.projectName].total += r.count
                })
                const projects = Object.keys(projectMap).sort((a, b) => projectMap[b].total - projectMap[a].total)
                const statusOrder = [...new Set(saAnalysis.activeProjects.map(r => r.status))]
                  .sort((a, b) => saAnalysis.activeProjects.filter(r => r.status === b).reduce((s, r) => s + r.count, 0) - saAnalysis.activeProjects.filter(r => r.status === a).reduce((s, r) => s + r.count, 0))
                const pagedProjects = projects.slice(projectPage * 10, (projectPage + 1) * 10)
                const projTotalPages = Math.ceil(projects.length / 10)
                return (
                  <>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                        <thead>
                          <tr style={{ background: '#f5f7fa' }}>
                            <th style={{ padding: '8px 14px', textAlign: 'center', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>项目名称</th>
                            <th style={{ padding: '8px 14px', textAlign: 'center', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', width: 70 }}>合计</th>
                            {statusOrder.map((s, i) => (
                              <th key={s} style={{ padding: '8px 14px', textAlign: 'center', color: PALETTE[i % PALETTE.length], fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>{statusLabels[s]}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {pagedProjects.map(name => (
                            <tr key={name} style={{ borderBottom: '1px solid #f0f2f5' }}>
                              <td style={{ padding: '10px 14px', color: '#333', textAlign: 'center' }}>{name}</td>
                              <td
                                className={`prob-cell-click${selectedCell?.projectName === name && selectedCell?.status === null ? ' prob-cell-active' : ''}`}
                                onClick={() => handleProjectCellClick(name, null, '合计', projectMap[name].total)}
                                style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700 }}>
                                <span style={{ borderBottom: '1px dashed #636EFA', color: '#636EFA' }}>{projectMap[name].total}</span>
                              </td>
                              {statusOrder.map((s, i) => (
                                <td key={s}
                                  className={projectMap[name][s] ? `prob-cell-click${selectedCell?.projectName === name && selectedCell?.status === s ? ' prob-cell-active' : ''}` : ''}
                                  onClick={() => projectMap[name][s] && handleProjectCellClick(name, s, statusLabels[s], projectMap[name][s])}
                                  style={{ padding: '10px 14px', textAlign: 'center', color: projectMap[name][s] ? '#444' : '#d0d0d0' }}>
                                  {projectMap[name][s]
                                    ? <span style={{ borderBottom: '1px dashed #aaa' }}>{projectMap[name][s]}</span>
                                    : '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {projTotalPages > 1 && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '10px 0 2px', fontSize: 12, color: '#666' }}>
                        <button onClick={() => setProjectPage(p => p - 1)} disabled={projectPage === 0}
                          style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: projectPage === 0 ? '#f5f5f5' : '#fff', color: projectPage === 0 ? '#bbb' : '#555', cursor: projectPage === 0 ? 'default' : 'pointer', fontSize: 12 }}>上一页</button>
                        <span style={{ color: '#888' }}>第 {projectPage + 1} / {projTotalPages} 页</span>
                        <button onClick={() => setProjectPage(p => p + 1)} disabled={projectPage === projTotalPages - 1}
                          style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: projectPage === projTotalPages - 1 ? '#f5f5f5' : '#fff', color: projectPage === projTotalPages - 1 ? '#bbb' : '#555', cursor: projectPage === projTotalPages - 1 ? 'default' : 'pointer', fontSize: 12 }}>下一页</button>
                      </div>
                    )}
                  </>
                )
              })() : <div className="empty-chart">暂无活跃问题</div>}
            </div>

            {/* 问题明细面板（项目点击） */}
            {selectedCell && 'projectName' in selectedCell && (
              <div className="chart-card prob-detail-panel" style={{ border: '1px solid #c7d0f8' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <span style={{ fontSize: 12, color: '#555' }}>
                    {selectedCell.projectName} · {selectedCell.statusLabel}
                    <span style={{ marginLeft: 6, color: '#636EFA' }}>
                      （{problemList.length} 条）
                    </span>
                  </span>
                  <button className="prob-close-btn"
                    onClick={() => { setSelectedCell(null); setProblemList([]); setFilterProject(''); setDetailPage(0) }}
                    style={{ background: '#f0f0f0', border: '1px solid #ddd', borderRadius: 4, cursor: 'pointer', fontSize: 16, color: '#666', lineHeight: 1, padding: '4px 9px' }}>×</button>
                </div>
                {problemListLoading ? (
                  <div className="empty-chart" style={{ color: '#aaa' }}>加载中…</div>
                ) : pagedProblemList.length === 0 ? (
                  <div className="empty-chart">暂无数据</div>
                ) : (
                  <>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: '#f5f7fa' }}>
                            <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', whiteSpace: 'nowrap' }}>编号</th>
                            <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0' }}>标题</th>
                            <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', whiteSpace: 'nowrap' }}>状态</th>
                            <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', whiteSpace: 'nowrap' }}>负责人</th>
                            <th style={{ padding: '7px 12px', textAlign: 'left', color: '#555', fontWeight: 600, borderBottom: '2px solid #e8eaf0', whiteSpace: 'nowrap' }}>创建日期</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagedProblemList.map(p => (
                            <tr key={p.id} className="prob-detail-row" style={{ borderBottom: '1px solid #f0f2f5' }}>
                              <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                                <a href={`https://portal.geekplus.com/static/rsmp/#/problem/problemCreate/${p.id}`}
                                  target="_blank" rel="noreferrer"
                                  style={{ color: '#636EFA', textDecoration: 'none', fontWeight: 500 }}>
                                  {p.no}
                                </a>
                              </td>
                              <td style={{ padding: '8px 12px', color: '#333', maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                title={p.title}>{p.title}</td>
                              <td style={{ padding: '8px 12px', color: '#555', whiteSpace: 'nowrap' }}>{p.statusLabel || p.status}</td>
                              <td style={{ padding: '8px 12px', color: '#555', whiteSpace: 'nowrap' }}>{p.pic || '—'}</td>
                              <td style={{ padding: '8px 12px', color: '#888', whiteSpace: 'nowrap' }}>{p.createdDate}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {detailTotalPages > 1 && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '10px 0 2px', fontSize: 12, color: '#666' }}>
                        <button onClick={() => setDetailPage(p => p - 1)} disabled={detailPage === 0}
                          style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: detailPage === 0 ? '#f5f5f5' : '#fff', color: detailPage === 0 ? '#bbb' : '#555', cursor: detailPage === 0 ? 'default' : 'pointer', fontSize: 12 }}>上一页</button>
                        <span style={{ color: '#888' }}>第 {detailPage + 1} / {detailTotalPages} 页</span>
                        <button onClick={() => setDetailPage(p => p + 1)} disabled={detailPage === detailTotalPages - 1}
                          style={{ padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, background: detailPage === detailTotalPages - 1 ? '#f5f5f5' : '#fff', color: detailPage === detailTotalPages - 1 ? '#bbb' : '#555', cursor: detailPage === detailTotalPages - 1 ? 'default' : 'pointer', fontSize: 12 }}>下一页</button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="chart-card">
              <SectionTitle label={`新增 vs 已解决${projectType === 'sa' ? '（SA项目）' : ''}`} color="#EF553B" />
              {saLoading && !saAnalysis ? (
                <div className="empty-chart" style={{ color: '#aaa' }}>加载中…</div>
              ) : saAnalysis?.trend?.length ? (() => {
                const isMonthly = monthlyPresets.has(datePreset)
                const saTrend = isMonthly ? (() => {
                  const newMap = {}, resMap = {}
                  saAnalysis.trend.forEach(r => {
                    const mon = r.day.slice(0, 7)
                    newMap[mon] = (newMap[mon] || 0) + r.newCount
                    resMap[mon] = (resMap[mon] || 0) + r.resolvedCount
                  })
                  return Object.keys(newMap).sort().map(mon => ({ day: mon, newCount: newMap[mon], resolvedCount: resMap[mon] || 0 }))
                })() : saAnalysis.trend
                const xFull = saTrend.map(r => r.day)
                const xLabels = saTrend.map(r => isMonthly ? r.day : r.day.slice(8))
                const maxY = Math.max(...saTrend.map(r => Math.max(r.newCount, r.resolvedCount)))
                const dtick = maxY <= 10 ? 1 : maxY <= 50 ? 5 : maxY <= 200 ? 20 : maxY <= 500 ? 50 : 100
                const monthLabel = isMonthly ? [] : [{
                  text: [...new Set(saAnalysis.trend.map(r => r.day.slice(0, 7)))].join(' / '),
                  xref: 'paper', yref: 'paper', x: 0.99, y: 0.99,
                  xanchor: 'right', yanchor: 'top',
                  showarrow: false, font: { size: 13, color: '#555', family: 'Arial' },
                  bgcolor: 'rgba(255,255,255,0.7)', borderpad: 4,
                }]
                return (
                  <AutoSizePlot
                    data={[
                      { type: 'scatter', mode: 'lines+markers', name: '新增', x: xFull, y: saTrend.map(r => r.newCount), line: { color: '#EF553B', width: 2 }, marker: { color: '#EF553B', size: 5 }, hovertemplate: '新增：%{y} 条<extra></extra>' },
                      { type: 'scatter', mode: 'lines+markers', name: '已解决', x: xFull, y: saTrend.map(r => r.resolvedCount), line: { color: '#00CC96', width: 2 }, marker: { color: '#00CC96', size: 5 }, hovertemplate: '已解决：%{y} 条<extra></extra>' },
                    ]}
                    layout={{ height: 300, margin: { t: 10, b: 50, l: 50, r: 20 }, annotations: monthLabel, hovermode: 'x unified', showlegend: true, legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.2, font: { size: 12 } }, xaxis: { type: 'category', showgrid: false, tickangle: 0, tickfont: { size: 11 }, tickvals: xFull, ticktext: xLabels }, yaxis: { showgrid: true, gridcolor: '#f0f0f0', rangemode: 'tozero', dtick }, plot_bgcolor: 'transparent', paper_bgcolor: 'transparent' }}
                    config={{ displayModeBar: false }}
                  />
                )
              })() : <div className="empty-chart">暂无数据</div>}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', paddingBottom: 8 }}>
          <button className="btn-outline" onClick={handleCopy}>{copied ? '已复制 ✓' : '复制结果'}</button>
        </div>
      </div>)}

      {!loading && !data && <div className="empty">暂无数据</div>}
    </div>
  )
}
