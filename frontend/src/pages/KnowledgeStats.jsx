import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import {
  getKnowledgeStats, getKnowledgeTrend, getKnowledgeTypeDist,
  getKnowledgeList, getKnowledgeContent,
  getKnowledgeStateSourceMatrix, getKnowledgeProjectCoverage, getKnowledgeConversionRate,
} from '../api'
import { DateRangePicker } from '../components/DateRangePicker'
import ProblemStats from './ProblemStats'
import { AutoSizePlot } from '../components/Charts'

const PALETTE = ['#636EFA','#00CC96','#FFA15A','#AB63FA','#EF553B','#19D3F3','#FF6692','#FECB52']
const TYPE_LABEL = { KN: '知识文章', CA: '案例分析', OP: '操作指南' }
const STATE_LABEL = { PASS: '已发布', EDIT: '编辑中', DRAFT: '草稿', TRASH: '已删除', CREATE: '新建', REJECT: '已驳回', STOP: '已停止' }
const SOURCE_LABEL = { PROBLEM: '问题', TICKET: '工单', OTHER: '其他' }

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

// ── 知识库内容弹窗 ────────────────────────────────────────────────────────────
function ContentModal({ article, onClose }) {
  const [content, setContent] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getKnowledgeContent(article.id)
      .then(r => setContent(r.content))
      .catch(() => setContent('<p style="color:#999">内容加载失败</p>'))
      .finally(() => setLoading(false))
  }, [article.id])

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}
      onClick={onClose}
    >
      <div
        style={{ background: '#fff', borderRadius: 8, width: '100%', maxWidth: 860, boxShadow: '0 8px 32px rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column' }}
        onClick={e => e.stopPropagation()}
      >
        {/* 弹窗头部 */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #f0f0f0', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#1a1a1a', lineHeight: 1.4 }}>{article.title}</div>
            <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>
              {article.code} · {TYPE_LABEL[article.type] || article.type} · {STATE_LABEL[article.state] || article.state} · {article.createdDay}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 22, color: '#999', cursor: 'pointer', lineHeight: 1, padding: '0 4px', flexShrink: 0 }}>×</button>
        </div>
        {/* 内容区 */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', maxHeight: '70vh' }}>
          {loading
            ? <div style={{ color: '#999', textAlign: 'center', padding: 40 }}>加载中…</div>
            : content
              ? <div className="knowledge-content" dangerouslySetInnerHTML={{ __html: content }} />
              : <div style={{ color: '#999', textAlign: 'center', padding: 40 }}>暂无内容</div>
          }
        </div>
      </div>
    </div>
  )
}

// ── 知识库列表 ────────────────────────────────────────────────────────────────
function KnowledgeList() {
  const [keyword, setKeyword]     = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [page, setPage]           = useState(1)
  const [listData, setListData]   = useState(null)
  const [listLoading, setListLoading] = useState(false)
  const [selectedArticle, setSelectedArticle] = useState(null)
  const inputRef = useRef(null)

  const fetchList = useCallback(async (kw, type, p) => {
    setListLoading(true)
    try {
      const res = await getKnowledgeList({ keyword: kw || undefined, type: type || undefined, page: p, size: 20 })
      setListData(res)
    } catch (e) {
      console.error(e)
    } finally {
      setListLoading(false)
    }
  }, [])

  useEffect(() => { fetchList(keyword, typeFilter, page) }, [keyword, typeFilter, page, fetchList])

  const handleSearch = (e) => {
    e.preventDefault()
    const kw = inputRef.current?.value ?? ''
    setKeyword(kw)
    setPage(1)
  }

  const totalPages = listData ? Math.ceil(listData.total / 20) : 0

  return (
    <div>
      {/* 搜索栏 */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: 6 }}>
          <input
            ref={inputRef}
            defaultValue={keyword}
            placeholder="搜索标题或编号…"
            style={{ padding: '5px 10px', border: '1px solid #ddd', borderRadius: 4, fontSize: 13, width: 200 }}
          />
          <button type="submit" className="btn-primary btn-sm">搜索</button>
          {keyword && <button type="button" className="btn-outline btn-sm" onClick={() => { setKeyword(''); setPage(1); if (inputRef.current) inputRef.current.value = '' }}>清除</button>}
        </form>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: '#888' }}>类型：</span>
          {[['', '全部'], ['KN', '知识'], ['CA', '案例']].map(([val, label]) => (
            <button key={val} className={typeFilter === val ? 'btn-primary btn-sm' : 'btn-outline btn-sm'} onClick={() => { setTypeFilter(val); setPage(1) }}>{label}</button>
          ))}
        </div>
        {listData && <span style={{ fontSize: 12, color: '#aaa', marginLeft: 4 }}>共 {listData.total} 条</span>}
      </div>

      {/* 列表 */}
      {listLoading && !listData && <div style={{ color: '#aaa', fontSize: 13, padding: '20px 0', textAlign: 'center' }}>加载中…</div>}
      {!listLoading && listData?.items?.length === 0 && <div style={{ color: '#aaa', fontSize: 13, padding: '20px 0', textAlign: 'center' }}>暂无数据</div>}
      {listData?.items?.length > 0 && (
        <div style={{ border: '1px solid #f0f0f0', borderRadius: 6, overflow: 'hidden', opacity: listLoading ? 0.5 : 1, transition: 'opacity 0.15s', pointerEvents: listLoading ? 'none' : 'auto' }}>
          {/* 表头 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 72px 64px 72px 96px', gap: 0, background: '#fafafa', padding: '8px 14px', borderBottom: '1px solid #f0f0f0', fontSize: 12, color: '#888', fontWeight: 600 }}>
            <span>标题</span><span style={{ textAlign: 'center' }}>类型</span><span style={{ textAlign: 'center' }}>状态</span><span style={{ textAlign: 'right' }}>浏览量</span><span style={{ textAlign: 'right' }}>创建日期</span>
          </div>
          {listData.items.map((item, idx) => (
            <div
              key={item.id}
              onClick={() => setSelectedArticle(item)}
              style={{ display: 'grid', gridTemplateColumns: '1fr 72px 64px 72px 96px', gap: 0, padding: '9px 14px', borderBottom: idx < listData.items.length - 1 ? '1px solid #f5f5f5' : 'none', cursor: 'pointer', transition: 'background .15s' }}
              onMouseEnter={e => e.currentTarget.style.background = '#f8f9ff'}
              onMouseLeave={e => e.currentTarget.style.background = ''}
            >
              <span style={{ fontSize: 13, color: '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingRight: 8 }} title={item.title}>{item.title}</span>
              <span style={{ fontSize: 12, color: '#666', textAlign: 'center' }}>{TYPE_LABEL[item.type] || item.type || '—'}</span>
              <span style={{ fontSize: 12, textAlign: 'center' }}>
                <span style={{ padding: '2px 6px', borderRadius: 3, fontSize: 11, background: item.state === 'PASS' ? '#e6f9f0' : '#fff3e0', color: item.state === 'PASS' ? '#1a8a4e' : '#b45309' }}>{STATE_LABEL[item.state] || item.state}</span>
              </span>
              <span style={{ fontSize: 12, color: '#888', textAlign: 'right' }}>{item.viewCount}</span>
              <span style={{ fontSize: 12, color: '#aaa', textAlign: 'right' }}>{item.createdDay}</span>
            </div>
          ))}
        </div>
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 14, flexWrap: 'wrap' }}>
          <button className="btn-outline btn-sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>上一页</button>
          {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
            let p
            if (totalPages <= 7) p = i + 1
            else if (page <= 4) p = i + 1
            else if (page >= totalPages - 3) p = totalPages - 6 + i
            else p = page - 3 + i
            return (
              <button key={p} className={page === p ? 'btn-primary btn-sm' : 'btn-outline btn-sm'} onClick={() => setPage(p)}>{p}</button>
            )
          })}
          <button className="btn-outline btn-sm" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>下一页</button>
        </div>
      )}

      {selectedArticle && <ContentModal article={selectedArticle} onClose={() => setSelectedArticle(null)} />}
    </div>
  )
}

// ── 主组件 ────────────────────────────────────────────────────────────────────
export default function KnowledgeStats() {
  const [subTab, setSubTab]     = useState('knowledge')
  const [datePreset, setDatePreset] = useState('thisMonth')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd]   = useState('')
  const [data, setData]         = useState(null)
  const [trendData, setTrendData]   = useState(null)
  const [typeDist, setTypeDist]     = useState(null)
  const [matrixData, setMatrixData] = useState(null)
  const [coverageData, setCoverageData] = useState(null)
  const [coverageSaOnly, setCoverageSaOnly] = useState(true)
  const [coverageShowZero, setCoverageShowZero] = useState(false)
  const [conversionData, setConversionData] = useState(null)
  const [loading, setLoading]   = useState(false)
  const [copied, setCopied]     = useState(false)
  const reqId = useRef(0)

  const { start: startDate, end: endDate } = useMemo(() => {
    if (datePreset === 'custom') return { start: customStart, end: customEnd || customStart }
    return presetToRange(datePreset) || { start: '', end: '' }
  }, [datePreset, customStart, customEnd])

  const handlePreset = (preset) => { setDatePreset(preset); setCustomStart(''); setCustomEnd('') }
  const handleCustomDate = (s, e) => { setCustomStart(s); setCustomEnd(e); if (s || e) setDatePreset('custom') }

  const fetchData = useCallback(async (start, end) => {
    const id = ++reqId.current
    setLoading(true)
    try {
      const [stats, trend, type, matrix, conversion] = await Promise.all([
        getKnowledgeStats(start, end),
        getKnowledgeTrend(start, end),
        getKnowledgeTypeDist(start, end),
        getKnowledgeStateSourceMatrix(start, end),
        getKnowledgeConversionRate(start, end, false),
      ])
      if (reqId.current !== id) return
      setData(stats)
      setTrendData(trend)
      setTypeDist(type)
      setMatrixData(matrix)
      setConversionData(conversion)
    } catch (e) {
      console.error(e)
    } finally {
      if (reqId.current === id) setLoading(false)
    }
  }, [])

  useEffect(() => { if (startDate && endDate) fetchData(startDate, endDate) }, [startDate, endDate, fetchData])

  // 项目覆盖独立加载（不依赖日期，仅依赖 SA 切换）
  useEffect(() => {
    let cancelled = false
    getKnowledgeProjectCoverage(coverageSaOnly)
      .then(d => { if (!cancelled) setCoverageData(d) })
      .catch(e => console.error(e))
    return () => { cancelled = true }
  }, [coverageSaOnly])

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

  const SectionTitle = ({ label, color = '#636EFA' }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 14 }}>
      <div style={{ width: 4, height: 16, borderRadius: 2, background: color, flexShrink: 0 }} />
      <span style={{ fontSize: 14, fontWeight: 600, color: '#2c2c2c', letterSpacing: 0.2 }}>{label}</span>
    </div>
  )

  const handleCopy = () => {
    if (!data) return
    const statusLines = data.statusDistribution.map(r => {
      const pct = data.total ? ((r.count / data.total) * 100).toFixed(1) : 0
      return `  ${STATE_LABEL[r.state] || r.state}  ${r.count}条（${pct}%）`
    })
    const typeTotal = typeDist?.reduce((s, r) => s + r.count, 0) || 1
    const typeLines = (typeDist || []).map(r => {
      const pct = ((r.count / typeTotal) * 100).toFixed(1)
      return `  ${TYPE_LABEL[r.type] || r.type}  ${r.count}条（${pct}%）`
    })
    const creatorLines = data.byCreator.map(r => `  ${r.creator}  ${r.count}条`)
    const lines = [
      `📚 知识库新增统计（${startDate} → ${endDate}）`,
      `合计 ${data.total} 条`, '',
      '▌ 状态分布', ...statusLines, '',
      '▌ 类型分布', ...typeLines, '',
      '▌ 按创建人', ...creatorLines,
    ]
    navigator.clipboard.writeText(lines.join('\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) })
  }

  return (
    <div style={{ padding: '0 8px' }}>
      <div className="sub-tabs" style={{ marginBottom: 24 }}>
        <button className={subTab === 'knowledge' ? 'active' : ''} onClick={() => setSubTab('knowledge')}>知识库</button>
        <button className={subTab === 'l2problem' ? 'active' : ''} onClick={() => setSubTab('l2problem')}>问题</button>
      </div>

      {subTab === 'l2problem' && <ProblemStats />}

      {subTab === 'knowledge' && (
        <div>
          {/* 时间范围 */}
          <div style={{ background: '#f5f7fa', border: '1px solid #e8eaf0', borderRadius: 8, padding: '12px 16px', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: '#888', minWidth: 52 }}>时间范围：</span>
              {PRESETS.map(p => (
                <button key={p.preset} className={`preset-btn ${datePreset === p.preset ? 'active' : ''}`}
                  onClick={() => handlePreset(p.preset)}>{p.label}</button>
              ))}
              <DateRangePicker start={customStart} end={customEnd} onChange={handleCustomDate} />
            </div>
          </div>

          {loading && !data && <div className="empty" style={{ padding: '60px 0' }}>加载中…</div>}

          {data && (
            <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 0.15s', pointerEvents: loading ? 'none' : 'auto' }}>
              {loading && <div style={{ textAlign: 'right', fontSize: 12, color: '#636EFA', marginBottom: 8 }}>更新中…</div>}

              {/* 状态分布 */}
              <div className="chart-card" style={{ marginBottom: 20 }}>
                <SectionTitle label="状态分布" color="#636EFA" />
                {data.statusDistribution.length ? (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: '#fafafa', borderBottom: '1px solid #ebebeb' }}>
                        <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12 }}>状态</th>
                        <th style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 600, color: '#666', fontSize: 12, width: 80 }}>数量</th>
                        <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12, width: 300 }}>占比</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.statusDistribution.map((r, i) => {
                        const pct = data.total ? +((r.count / data.total) * 100).toFixed(1) : 0
                        return (
                          <tr key={r.state} style={{ borderBottom: '1px solid #f5f5f5' }}>
                            <td style={{ padding: '10px 14px', color: '#333' }}>{STATE_LABEL[r.state] || r.state}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a' }}>{r.count}</td>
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
                    </tbody>
                    <tfoot>
                      <tr style={{ borderTop: '2px solid #ebebeb', background: '#fafafa' }}>
                        <td style={{ padding: '10px 14px', fontWeight: 700, color: '#333' }}>合计</td>
                        <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a' }}>{data.total}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                ) : <div className="empty-chart">暂无数据</div>}
              </div>

              {/* 按创建人统计 */}
              <div className="chart-card" style={{ marginBottom: 20 }}>
                <SectionTitle label="按创建人统计" color="#00CC96" />
                {data.byCreator.length ? (() => {
                  const maxCount = Math.max(...data.byCreator.map(r => r.count), 1)
                  return (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ background: '#fafafa', borderBottom: '1px solid #ebebeb' }}>
                          <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12 }}>创建人</th>
                          <th style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 600, color: '#666', fontSize: 12, width: 80 }}>数量</th>
                          <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12, width: 300 }}>占比</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...data.byCreator].sort((a, b) => b.count - a.count).map((r, i) => {
                          const pct = data.total ? +((r.count / data.total) * 100).toFixed(1) : 0
                          const barPct = +((r.count / maxCount) * 100).toFixed(1)
                          return (
                            <tr key={r.creator} style={{ borderBottom: '1px solid #f5f5f5' }}>
                              <td style={{ padding: '10px 14px', color: '#333' }}>{r.creator}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a' }}>{r.count}</td>
                              <td style={{ padding: '10px 14px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <div style={{ flex: 1, height: 6, background: '#ebebeb', borderRadius: 3, overflow: 'hidden' }}>
                                    <div style={{ width: `${barPct}%`, height: '100%', background: PALETTE[i % PALETTE.length], borderRadius: 3 }} />
                                  </div>
                                  <span style={{ color: '#888', fontSize: 12, minWidth: 40, textAlign: 'right' }}>{pct}%</span>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )
                })() : <div className="empty-chart">暂无数据</div>}
              </div>

              {/* 新增趋势 */}
              <div className="chart-card" style={{ marginBottom: 20 }}>
                <SectionTitle label="新增趋势" color="#FFA15A" />
                {chartTrendData?.length ? (() => {
                  const maxY = Math.max(...chartTrendData.map(r => r.count))
                  const dtick = maxY <= 10 ? 1 : maxY <= 50 ? 5 : maxY <= 200 ? 20 : maxY <= 500 ? 50 : maxY <= 1000 ? 100 : maxY <= 3000 ? 300 : maxY <= 5000 ? 500 : 1000
                  const xLabels = chartTrendData.map(r => monthlyPresets.has(datePreset) ? r.day : r.day.slice(8))
                  const monthLabel = monthlyPresets.has(datePreset) ? [] : [{
                    text: [...new Set(chartTrendData.map(r => r.day.slice(0, 7)))].join(' / '),
                    xref: 'paper', yref: 'paper', x: 0.99, y: 0.99,
                    xanchor: 'right', yanchor: 'top',
                    showarrow: false, font: { size: 13, color: '#555' },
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

              {/* 类型分布 */}
              <div className="chart-card" style={{ marginBottom: 20 }}>
                <SectionTitle label="类型分布" color="#AB63FA" />
                {typeDist?.length ? (() => {
                  const typeTotal = typeDist.reduce((s, r) => s + r.count, 0) || 1
                  return (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ background: '#fafafa', borderBottom: '1px solid #ebebeb' }}>
                          <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12 }}>类型</th>
                          <th style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 600, color: '#666', fontSize: 12, width: 80 }}>数量</th>
                          <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12, width: 300 }}>占比</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...typeDist].sort((a, b) => b.count - a.count).map((r, i) => {
                          const pct = +((r.count / typeTotal) * 100).toFixed(1)
                          return (
                            <tr key={r.type} style={{ borderBottom: '1px solid #f5f5f5' }}>
                              <td style={{ padding: '10px 14px', color: '#333' }}>{TYPE_LABEL[r.type] || r.type}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a' }}>{r.count}</td>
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
                      </tbody>
                    </table>
                  )
                })() : <div className="empty-chart">暂无数据</div>}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 40 }}>
                <button className="btn-outline" onClick={handleCopy}>{copied ? '已复制 ✓' : '复制结果'}</button>
              </div>

              {/* 状态 × 来源 二维分布 */}
              <div className="chart-card" style={{ marginBottom: 20 }}>
                <SectionTitle label="状态 × 来源 分布" color="#19D3F3" />
                {matrixData && matrixData.total > 0 ? (() => {
                  const states = matrixData.states || []
                  const FIXED_SOURCE_ORDER = ['TICKET', 'PROBLEM', 'OTHER']
                  const rawSources = matrixData.sourceTypes || []
                  const sources = [
                    ...FIXED_SOURCE_ORDER.filter(s => rawSources.includes(s)),
                    ...rawSources.filter(s => !FIXED_SOURCE_ORDER.includes(s)),
                  ]
                  const grid = {}
                  matrixData.rows.forEach(r => {
                    grid[`${r.state}__${r.sourceType}`] = r.count
                  })
                  const colTotals = {}
                  const rowTotals = {}
                  let grandTotal = 0
                  states.forEach(s => {
                    rowTotals[s] = 0
                    sources.forEach(src => {
                      const v = grid[`${s}__${src}`] || 0
                      rowTotals[s] += v
                      colTotals[src] = (colTotals[src] || 0) + v
                      grandTotal += v
                    })
                  })
                  const fmt = v => grandTotal ? `${v} (${((v / grandTotal) * 100).toFixed(1)}%)` : `${v}`
                  return (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ background: '#fafafa', borderBottom: '1px solid #ebebeb' }}>
                          <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12 }}>状态 \ 来源</th>
                          {sources.map(src => (
                            <th key={src} style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 600, color: '#666', fontSize: 12 }}>
                              {SOURCE_LABEL[src] || src || '未分类'}
                            </th>
                          ))}
                          <th style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 700, color: '#444', fontSize: 12, background: '#f0f4ff' }}>合计</th>
                        </tr>
                      </thead>
                      <tbody>
                        {states.map(s => (
                          <tr key={s} style={{ borderBottom: '1px solid #f5f5f5' }}>
                            <td style={{ padding: '10px 14px', color: '#333', fontWeight: 500 }}>{STATE_LABEL[s] || s || '未分类'}</td>
                            {sources.map(src => {
                              const v = grid[`${s}__${src}`] || 0
                              return (
                                <td key={src} style={{ padding: '10px 14px', textAlign: 'center', color: v ? '#1a1a1a' : '#bbb' }}>
                                  {v ? fmt(v) : '-'}
                                </td>
                              )
                            })}
                            <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a', background: '#f0f4ff' }}>{rowTotals[s]}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ borderTop: '2px solid #ebebeb', background: '#fafafa' }}>
                          <td style={{ padding: '10px 14px', fontWeight: 700, color: '#333' }}>合计</td>
                          {sources.map(src => (
                            <td key={src} style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a' }}>{colTotals[src] || 0}</td>
                          ))}
                          <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 800, color: '#1a1a1a', background: '#f0f4ff' }}>{grandTotal}</td>
                        </tr>
                      </tfoot>
                    </table>
                  )
                })() : <div className="empty-chart">暂无数据</div>}
              </div>

              {/* 工单 / 问题 → 知识 转化率 */}
              <div className="chart-card" style={{ marginBottom: 20 }}>
                <SectionTitle label="工单 / 问题 → 知识 转化率" color="#EF553B" />
                {conversionData ? (() => {
                  const t = conversionData.ticket || { analyzed: 0, fromTicket: 0, rate: 0 }
                  const p = conversionData.problem || { analyzed: 0, fromProblem: 0, rate: 0, byStatus: [] }
                  const RateCard = ({ title, color, rate, num, den, numLabel, denLabel }) => (
                    <div style={{ flex: 1, border: '1px solid #ebebeb', borderRadius: 8, padding: '14px 18px', background: '#fff' }}>
                      <div style={{ fontSize: 13, color: '#666', marginBottom: 6 }}>{title}</div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
                        <span style={{ fontSize: 28, fontWeight: 700, color }}>{(rate * 100).toFixed(1)}%</span>
                      </div>
                      <div style={{ fontSize: 12, color: '#888' }}>
                        {numLabel}：<b style={{ color: '#333' }}>{num}</b> / {denLabel}：<b style={{ color: '#333' }}>{den}</b>
                      </div>
                    </div>
                  )
                  return (
                    <div>
                      <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
                        <RateCard
                          title="工单 → 知识 转化率"
                          color="#FFA15A"
                          rate={t.rate || 0}
                          num={t.fromTicket || 0}
                          den={t.analyzed || 0}
                          numLabel="工单来源知识"
                          denLabel="已分析工单"
                        />
                        <RateCard
                          title="问题 → 知识 转化率"
                          color="#EF553B"
                          rate={p.rate || 0}
                          num={p.fromProblem || 0}
                          den={p.analyzed || 0}
                          numLabel="问题来源知识"
                          denLabel="已分析问题"
                        />
                      </div>
                      {p.byStatus && p.byStatus.length > 0 && (
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                          <thead>
                            <tr style={{ background: '#fafafa', borderBottom: '1px solid #ebebeb' }}>
                              <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12 }}>已分析问题状态明细</th>
                              <th style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 600, color: '#666', fontSize: 12, width: 100 }}>数量</th>
                              <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12, width: 300 }}>占比</th>
                            </tr>
                          </thead>
                          <tbody>
                            {p.byStatus.map((r, i) => {
                              const pct = p.analyzed ? +((r.count / p.analyzed) * 100).toFixed(1) : 0
                              return (
                                <tr key={r.status} style={{ borderBottom: '1px solid #f5f5f5' }}>
                                  <td style={{ padding: '10px 14px', color: '#333' }}>{r.statusLabel || r.status}</td>
                                  <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a' }}>{r.count}</td>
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
                          </tbody>
                        </table>
                      )}
                    </div>
                  )
                })() : <div className="empty-chart">暂无数据</div>}
              </div>

              {/* 项目知识覆盖（不依赖日期） */}
              <div className="chart-card" style={{ marginBottom: 40 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <div style={{ width: 4, height: 16, borderRadius: 2, background: '#00CC96', flexShrink: 0 }} />
                    <span style={{ fontSize: 14, fontWeight: 600, color: '#2c2c2c', letterSpacing: 0.2 }}>项目知识覆盖</span>
                    <span style={{ fontSize: 12, color: '#aaa', marginLeft: 6 }}>（该部分不受日期筛选器影响）</span>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button className={`preset-btn ${coverageSaOnly ? 'active' : ''}`} onClick={() => setCoverageSaOnly(true)}>仅 SA</button>
                    <button className={`preset-btn ${!coverageSaOnly ? 'active' : ''}`} onClick={() => setCoverageSaOnly(false)}>所有项目</button>
                  </div>
                </div>
                {coverageData ? (() => {
                  const sorted = [...(coverageData.items || [])]
                    .sort((a, b) => (b.knowledgeCount || 0) - (a.knowledgeCount || 0))
                    .map((r, idx) => ({ ...r, _key: idx }))
                  const withKnowledge = sorted.filter(r => (r.knowledgeCount || 0) > 0)
                  const withoutKnowledge = sorted.filter(r => (r.knowledgeCount || 0) === 0)
                  const maxCount = Math.max(...withKnowledge.map(r => r.knowledgeCount || 0), 1)
                  const rate = ((coverageData.coverageRate || 0) * 100).toFixed(1)
                  return (
                    <div>
                      <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
                        <div style={{ flex: 1, border: '1px solid #ebebeb', borderRadius: 8, padding: '14px 18px', background: '#fff' }}>
                          <div style={{ fontSize: 13, color: '#666', marginBottom: 6 }}>覆盖率</div>
                          <div style={{ fontSize: 28, fontWeight: 700, color: '#00CC96' }}>{rate}%</div>
                          <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
                            <b style={{ color: '#333' }}>{coverageData.coveredProjects || 0}</b> / <b style={{ color: '#333' }}>{coverageData.totalProjects || 0}</b> 个项目有知识沉淀
                          </div>
                        </div>
                      </div>
                      <div style={{ maxHeight: coverageShowZero ? 760 : 480, overflowY: 'auto', border: '1px solid #f0f0f0', borderRadius: 6, transition: 'max-height 0.3s ease' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                          <thead style={{ position: 'sticky', top: 0, background: '#fafafa', zIndex: 1 }}>
                            <tr style={{ borderBottom: '1px solid #ebebeb' }}>
                              <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12 }}>项目</th>
                              <th style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 600, color: '#666', fontSize: 12, width: 100 }}>知识数</th>
                              <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 600, color: '#666', fontSize: 12, width: 360 }}>分布</th>
                            </tr>
                          </thead>
                          <tbody>
                            {withKnowledge.map((r) => {
                              const cnt = r.knowledgeCount || 0
                              const barPct = +((cnt / maxCount) * 100).toFixed(1)
                              return (
                                <tr key={r._key} style={{ borderBottom: '1px solid #f5f5f5' }}>
                                  <td style={{ padding: '8px 14px', color: '#333' }}>{r.projectName}</td>
                                  <td style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 700, color: '#1a1a1a' }}>{cnt}</td>
                                  <td style={{ padding: '8px 14px' }}>
                                    <div style={{ height: 6, background: '#ebebeb', borderRadius: 3, overflow: 'hidden' }}>
                                      <div style={{ width: `${barPct}%`, height: '100%', background: '#00CC96', borderRadius: 3 }} />
                                    </div>
                                  </td>
                                </tr>
                              )
                            })}
                            {withoutKnowledge.length > 0 && (
                              <>
                                <tr
                                  style={{ borderBottom: '1px solid #f5f5f5', cursor: 'pointer', background: '#fafafa' }}
                                  onClick={() => setCoverageShowZero(v => !v)}
                                >
                                  <td colSpan={3} style={{ padding: '8px 14px', color: '#999', fontSize: 12, userSelect: 'none' }}>
                                    {coverageShowZero ? '▲' : '▶'} 暂无知识的项目（{withoutKnowledge.length} 个）
                                  </td>
                                </tr>
                                {coverageShowZero && (
                                  <>
                                    {withoutKnowledge.map((r) => (
                                      <tr key={r._key} style={{ borderBottom: '1px solid #f5f5f5' }}>
                                        <td style={{ padding: '8px 14px', color: '#aaa' }}>{r.projectName}</td>
                                        <td style={{ padding: '8px 14px', textAlign: 'center', fontWeight: 700, color: '#bbb' }}>0</td>
                                        <td style={{ padding: '8px 14px' }}>
                                          <div style={{ height: 6, background: '#ebebeb', borderRadius: 3 }} />
                                        </td>
                                      </tr>
                                    ))}
                                    <tr
                                      style={{ cursor: 'pointer', background: '#f5f5f5', position: 'sticky', bottom: 0, boxShadow: '0 -1px 0 #e8e8e8' }}
                                      onClick={() => setCoverageShowZero(false)}
                                    >
                                      <td colSpan={3} style={{ padding: '8px 14px', color: '#999', fontSize: 12, userSelect: 'none' }}>
                                        ▲ 收起
                                      </td>
                                    </tr>
                                  </>
                                )}
                              </>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )
                })() : <div className="empty-chart">加载中…</div>}
              </div>
            </div>
          )}

          {!loading && !data && <div className="empty">暂无数据</div>}

{/* ── 知识库列表 ── */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 14 }}>
              <div style={{ width: 4, height: 16, borderRadius: 2, background: '#19D3F3', flexShrink: 0 }} />
              <span style={{ fontSize: 15, fontWeight: 700, color: '#2c2c2c', letterSpacing: 0.2 }}>浏览知识库</span>
            </div>
            <KnowledgeList />
          </div>
        </div>
      )}
    </div>
  )
}
