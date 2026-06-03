import { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react'
import { flushSync } from 'react-dom'
import { getStats, getTickets, getAutoUpdateLatest, markAutoUpdateRead, getAutoUpdateHistory, getSubTypeCounts } from '../api'
import { TrendChart, PieChart, BarChart, MonthlyLineChart, StackedIssueBarChart } from '../components/Charts'
import { StatCard, TicketTable, ProgressBar, SearchableSelect } from '../components/Common'
import { getColor, sortMainsByOrder, currentMonth, ticketUrl, mainLabel, sortProductLines, sortRegions } from '../utils/colors'
import { DateRangePicker } from '../components/DateRangePicker'
import { useAnalysisProgress } from '../hooks/useAnalysisProgress'
import { triggerAnalysis, triggerAnalysisByMonth, retryFailedAnalysis, cancelAnalysis } from '../api'

const PL_LABELS = { P: 'Picking', O: 'PopPick', R: 'Robot Shuttle', X: 'SkyCube', M: 'Moving', S: 'Sorting' }

export default function Dashboard({ type = 'sa' }) {
  const [stats, setStats] = useState(null)
  const [tickets, setTickets] = useState([])
  const [selectedMon, setSelectedMon] = useState(currentMonth())
  const [datePreset, setDatePreset] = useState('thisMonth')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')

  const [expandedMain, setExpandedMain] = useState(null)
  const [expandedSub, setExpandedSub] = useState(null)
  const [subProjectFilter, setSubProjectFilter] = useState(null)
  const subTableRef = useRef(null)
  const [activeView, setActiveView] = useState('issue') // 'issue' | 'project' | 'productLine'
  const [filterMethod, setFilterMethod] = useState('')
  const [filterMain, setFilterMain] = useState('')
  const [filterSub, setFilterSub] = useState('')
  const [filterProject, setFilterProject] = useState('')
  const [hiddenMains, setHiddenMains] = useState(new Set())
  const [showFailedWarning, setShowFailedWarning] = useState(true)
  const [retryMsg, setRetryMsg] = useState('')
  const [analysisMonth, setAnalysisMonth] = useState(currentMonth())
  const [autoUpdateNotif, setAutoUpdateNotif] = useState(null)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [historyData, setHistoryData] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [subTypeCounts, setSubTypeCounts] = useState({ fault_count: 0, req_count: 0 })
  const { status: analysisStatus, startPolling } = useAnalysisProgress()

  const progress = analysisStatus[type]

  const prevProgressStatus = useRef(null)
  const afterRetryRef = useRef(false)
  const prevFailedCountRef = useRef(0)
  useEffect(() => {
    if (prevProgressStatus.current === 'running' && progress?.status === 'done') {
      loadData(afterRetryRef.current)
    }
    prevProgressStatus.current = progress?.status ?? null
  }, [progress?.status])

  const handleStartAnalysis = async () => {
    try { await triggerAnalysis(type, false); startPolling() } catch (e) { /* ignore */ }
  }

  const handleFullAnalysis = async () => {
    if (!window.confirm('全量重新分析将清除已有分类结果，确认继续？')) return
    try {
      await triggerAnalysis(type, true)
      startPolling()
      setTickets([])
    } catch (e) { /* ignore */ }
  }

  const handleCancelAnalysis = () => { cancelAnalysis(type).catch(() => {}) }

  const handleByMonthAnalysis = async () => {
    if (!analysisMonth) return
    try { await triggerAnalysisByMonth(type, analysisMonth); startPolling() }
    catch (e) { alert('启动失败：' + (e.response?.data?.message || e.message)) }
  }

  // 生成从 2026-01 到当前月的月份列表
  const deepseekMonths = useMemo(() => {
    const months = []
    const start = new Date(2026, 0, 1)
    const now = new Date()
    let d = new Date(start.getFullYear(), start.getMonth(), 1)
    while (d <= now) {
      const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      months.unshift(m)
      d.setMonth(d.getMonth() + 1)
    }
    return months
  }, [])

  const loadData = async (afterRetry = false) => {
    setLoading(true)
    try {
      const [s, t] = await Promise.all([
        getStats(type),
        getTickets(type),
      ])
      setStats(s)
      setTickets(t)
      setShowFailedWarning(true)
      if (afterRetry) {
        afterRetryRef.current = false
        const newFailed = t.filter(tk =>
          tk.method === 'llm_failed' || tk.method === 'llm_v2_failed' || tk.method === 'llm_deepseek_failed'
        ).length
        if (newFailed === 0) {
          setRetryMsg('重试成功，所有工单已完成分类')
        } else if (newFailed < prevFailedCountRef.current) {
          setRetryMsg(`部分成功：还有 ${newFailed} 条工单分类失败`)
        } else {
          setRetryMsg('重试失败：LLM API 持续返回错误，请检查接口配置')
        }
        setTimeout(() => setRetryMsg(''), 10000)
      }
    } catch (e) {
      console.error(e)
      if (afterRetry) {
        afterRetryRef.current = false
        setRetryMsg('重试完成，数据刷新失败')
        setTimeout(() => setRetryMsg(''), 5000)
      }
    } finally {
      setLoading(false)
      // Plotly may have initialized while container was display:none (e.g. after
      // analysis remounts this component). Dispatch resize so charts recalculate.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
      })
    }
  }

  useEffect(() => { loadData() }, [type])

  const deferredTickets = useDeferredValue(tickets)

  // mount 时检查定时自动更新通知
  useEffect(() => {
    const logType = type.includes('deepseek')
      ? (type.startsWith('sa') ? 'sa_deepseek' : 'nsa_deepseek')
      : (type.startsWith('sa') ? 'sa' : 'nsa')
    getAutoUpdateLatest(logType).then(data => {
      if (data) setAutoUpdateNotif(data)
    }).catch(() => {})
  }, [type])

  const handleDismissAutoUpdate = async () => {
    if (autoUpdateNotif) {
      await markAutoUpdateRead(autoUpdateNotif.id).catch(() => {})
      setAutoUpdateNotif(null)
    }
  }

  const handleOpenHistory = async () => {
    const logType = type.startsWith('sa') ? 'sa' : 'nsa'
    setShowHistoryModal(true)
    setHistoryLoading(true)
    try {
      const data = await getAutoUpdateHistory(logType, 30)
      setHistoryData(data || [])
    } catch (e) {
      setHistoryData([])
    } finally {
      setHistoryLoading(false)
    }
  }

  const handleDismissAndOpenHistory = async () => {
    if (autoUpdateNotif) {
      await markAutoUpdateRead(autoUpdateNotif.id).catch(() => {})
      setAutoUpdateNotif(null)
    }
    handleOpenHistory()
  }

  // Reset sub-project filter when the expanded sub changes
  useEffect(() => { setSubProjectFilter(null) }, [expandedSub])

  // Scroll ticket table into view when a bar filter is applied
  useEffect(() => {
    if (subProjectFilter && subTableRef.current) {
      subTableRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [subProjectFilter])

  // 独立于 AI 分类：直接从 MySQL 按 sub_type 统计服务请求 / 系统故障单数
  useEffect(() => {
    const range = datePresetToRange(datePreset, selectedMon, customStart, customEnd)
    if (!range) { setSubTypeCounts({ fault_count: 0, req_count: 0 }); return }
    getSubTypeCounts(type, range.startMs, range.endMs)
      .then(data => setSubTypeCounts(data))
      .catch(() => setSubTypeCounts({ fault_count: 0, req_count: 0 }))
  }, [type, datePreset, selectedMon, customStart, customEnd])

  const handleAnalyze = async (full) => {
    await triggerAnalysis(type, full)
    startPolling()
  }

  const months = stats?.months || []

  const handlePreset = (preset) => {
    setDatePreset(preset)
    setCustomStart('')
    setCustomEnd('')
    if (preset === 'thisMonth') setSelectedMon(currentMonth())
    else if (preset === 'lastMonth') setSelectedMon(prevMonth(currentMonth()))
    else setSelectedMon('')
  }

  const handleCustomDate = (start, end) => {
    setCustomStart(start)
    setCustomEnd(end)
    if (start || end) { setDatePreset('custom'); setSelectedMon('') }
  }

  // Date-only filtered tickets (used by issue/project views above)
  const dateFilteredTickets = useMemo(() => {
    return deferredTickets.filter(t => {
      if (t.method === 'llm_failed') return false  // exclude API failures, shown via warning banner
      if (datePreset === 'thisWeek' || datePreset === 'lastWeek') {
        const range = datePreset === 'thisWeek' ? thisWeekRange() : lastWeekRange()
        const d = t.createdDate?.substring(0, 10)
        if (!d || d < range.start || d > range.end) return false
      } else if (datePreset === 'thisMonth') {
        if (t.mon !== currentMonth()) return false
      } else if (datePreset === 'lastMonth') {
        if (t.mon !== prevMonth(currentMonth())) return false
      } else if (datePreset === 'thisQuarter') {
        if (!thisQuarterMonths().includes(t.mon)) return false
      } else if (datePreset === 'lastQuarter') {
        if (!lastQuarterMonths().includes(t.mon)) return false
      } else if (datePreset === 'thisYear') {
        if (!t.mon?.startsWith(thisYear())) return false
      } else if (datePreset === 'lastYear') {
        if (!t.mon?.startsWith(lastYear())) return false
      } else if (datePreset === 'custom') {
        const d = t.createdDate?.substring(0, 10)
        if (!d) return false
        if (customStart && d < customStart) return false
        if (customEnd && d > customEnd) return false
      } else {
        if (selectedMon && t.mon !== selectedMon) return false
      }
      return true
    })
  }, [deferredTickets, selectedMon, datePreset, customStart, customEnd])

  // Detail table filters applied on top of date filter
  const filteredTickets = useMemo(() => {
    return dateFilteredTickets.filter(t => {
      if (filterMethod && t.method !== filterMethod) return false
      if (filterMain && t.main !== filterMain) return false
      if (filterSub && t.sub !== filterSub) return false
      if (filterProject && t.projectName !== filterProject) return false
      return true
    })
  }, [dateFilteredTickets, filterMethod, filterMain, filterSub, filterProject])

  const filteredMainDistribution = useMemo(() => {
    return dateFilteredTickets.reduce((acc, t) => {
      const key = t.main || '未分类'
      acc[key] = (acc[key] || 0) + 1
      return acc
    }, {})
  }, [dateFilteredTickets])

  const filteredRegionCounts = useMemo(() => {
    return dateFilteredTickets.reduce((acc, t) => {
      const key = t.region?.trim() ? t.region : '未知'
      acc[key] = (acc[key] || 0) + 1
      return acc
    }, {})
  }, [dateFilteredTickets])

  const filteredProductLineCounts = useMemo(() => {
    return dateFilteredTickets.reduce((acc, t) => {
      const key = t.productLine?.trim() ? t.productLine : '未知'
      acc[key] = (acc[key] || 0) + 1
      return acc
    }, {})
  }, [dateFilteredTickets])

  // Sub distribution from the currently date-filtered tickets
  const subDist = useMemo(() => {
    const grouped = {}
    dateFilteredTickets.forEach(t => {
      const main = t.main || '未分类'
      const sub = t.sub || '未分类'
      const key = `${main}|${sub}`
      if (!grouped[key]) grouped[key] = { main, sub, count: 0 }
      grouped[key].count++
    })
    return Object.values(grouped).sort((a, b) => b.count - a.count)
  }, [dateFilteredTickets])

  const editSubsByMain = useMemo(() => {
    const m = {}
    subDist.forEach(d => {
      if (!m[d.main]) m[d.main] = []
      if (d.sub && !m[d.main].includes(d.sub)) m[d.main].push(d.sub)
    })
    return m
  }, [subDist])

  // Region/ProductLine breakdown for stacked charts, based on the current date filter
  const regionBreakdown = useMemo(() => {
    const grouped = {}
    dateFilteredTickets.forEach(t => {
      const region = t.region?.trim() ? t.region : '未知'
      const main = t.main || '未分类'
      const key = `${region}|${main}`
      grouped[key] = (grouped[key] || 0) + 1
    })
    return Object.entries(grouped).map(([key, count]) => {
      const [region, main] = key.split('|')
      return { region, main, count }
    })
  }, [dateFilteredTickets])

  const plBreakdown = useMemo(() => {
    const grouped = {}
    dateFilteredTickets.forEach(t => {
      const pl = t.productLine?.trim() ? t.productLine : '未知'
      const main = t.main || '未分类'
      const key = `${pl}|${main}`
      grouped[key] = (grouped[key] || 0) + 1
    })
    return Object.entries(grouped).map(([key, count]) => {
      const [pl, main] = key.split('|')
      return { pl, main, count }
    })
  }, [dateFilteredTickets])

  // Sub → project top 10
  const subProjectData = useMemo(() => {
    if (!expandedSub) return []
    const dist = {}
    dateFilteredTickets
      .filter(t => t.main === expandedSub.main && t.sub === expandedSub.sub)
      .forEach(t => {
        const project = t.projectName?.trim() ? t.projectName : '未知'
        dist[project] = (dist[project] || 0) + 1
      })
    return Object.entries(dist)
      .map(([project, count]) => ({ project, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
  }, [expandedSub, dateFilteredTickets])

  // Tickets for selected sub
  const subTickets = useMemo(() => {
    if (!expandedSub) return []
    return dateFilteredTickets.filter(t =>
      t.main === expandedSub.main && t.sub === expandedSub.sub)
  }, [dateFilteredTickets, expandedSub])

  const isV2 = type.endsWith('_v2') || type.includes('deepseek')
  const isDeepSeek = type.includes('deepseek')

  const filteredStats = useMemo(() => ({
    total: dateFilteredTickets.length,
    keywordClassified: isV2 ? null : dateFilteredTickets.filter(t => t.method === 'keyword').length,
    llmClassified: dateFilteredTickets.filter(t => isV2 ? (t.method === 'llm_v2' || t.method === 'llm_deepseek') : t.method === 'llm').length,
    aiUnclassified: dateFilteredTickets.filter(t => !t.main || t.main === 'NEW' || t.main === '未分类').length,
  }), [dateFilteredTickets, isV2])

  const failedCount = useMemo(() =>
    tickets.filter(t => t.method === 'llm_failed' || t.method === 'llm_v2_failed' || t.method === 'llm_deepseek_failed').length
  , [tickets])

  const mainOrder = stats?.mainOrder?.length ? stats.mainOrder : undefined

  const mains = useMemo(() => {
    const ordered = sortMainsByOrder([...new Set(subDist.map(d => d.main))], mainOrder)
    const normal = ordered.filter(main => main !== 'AI无法分类' && main !== 'NEW' && main !== '未分类')
    const aiLast = ordered.filter(main => main === 'AI无法分类' || main === 'NEW' || main === '未分类')
    return [...normal, ...aiLast]
  }, [subDist, mainOrder])

  const pieLegendMains = useMemo(() => {
    const ordered = sortMainsByOrder(Object.keys(filteredMainDistribution || {}), mainOrder)
    const normal = ordered.filter(main => main !== 'AI无法分类' && main !== 'NEW' && main !== '未分类')
    const aiLast = ordered.filter(main => main === 'AI无法分类' || main === 'NEW' || main === '未分类')
    return [...normal, ...aiLast]
  }, [filteredMainDistribution, mainOrder])

  const stackedChartMains = useMemo(() => {
    const ordered = sortMainsByOrder(
      [...new Set([...regionBreakdown.map(d => d.main), ...plBreakdown.map(d => d.main)])],
      mainOrder
    )
    const normal = ordered.filter(main => main !== 'AI无法分类' && main !== 'NEW' && main !== '未分类')
    const aiLast = ordered.filter(main => main === 'AI无法分类' || main === 'NEW' || main === '未分类')
    return [...normal, ...aiLast]
  }, [regionBreakdown, plBreakdown, mainOrder])

  const stackedLegendMains = useMemo(() => {
    const original = [...stackedChartMains]
    const normal = original.filter(main => main !== 'AI无法分类' && main !== 'NEW' && main !== '未分类')
    const aiLast = original.filter(main => main === 'AI无法分类' || main === 'NEW' || main === '未分类')
    return [...normal, ...aiLast]
  }, [stackedChartMains])

  // Sub-categories for selected main (for filter dropdown)
  const subsForMain = useMemo(() => {
    if (!filterMain) return []
    return subDist.filter(d => d.main === filterMain).map(d => d.sub).sort()
  }, [subDist, filterMain])

  // All projects for filter dropdown
  const allProjects = useMemo(() =>
    [...new Set(dateFilteredTickets.map(t => t.projectName).filter(Boolean))].sort()
  , [dateFilteredTickets])

  // Human-readable label for the active filter
  const filterLabel = useMemo(() => {
    const presetLabels = {
      thisWeek: '本周', lastWeek: '上周',
      thisMonth: `本月 · ${currentMonth()}`,
      lastMonth: `上月 · ${prevMonth(currentMonth())}`,
      thisQuarter: `本季 · Q${Math.ceil(new Date().getMonth() / 3 + 0.01)} ${thisYear()}`,
      lastQuarter: (() => { const m = lastQuarterMonths(); return `上季 · ${m[0]} ~ ${m[2]}` })(),
      thisYear: `今年 · ${thisYear()}`,
      lastYear: `去年 · ${lastYear()}`,
    }
    if (datePreset && presetLabels[datePreset]) return presetLabels[datePreset]
    if (datePreset === 'custom') {
      if (customStart && customEnd) return `自定义 · ${customStart} ~ ${customEnd}`
      if (customStart) return `自定义 · ${customStart} 起`
      if (customEnd) return `自定义 · 截至 ${customEnd}`
    }
    if (selectedMon) return `月份 · ${selectedMon}`
    return '全量'
  }, [datePreset, customStart, customEnd, selectedMon])

  const handleCategoryClick = (main) => {
    const isNew = main === 'NEW'
    flushSync(() => {
      setActiveView('issue')
      if (!isNew) setExpandedMain(main)
      setExpandedSub(null)
    })
    const el = document.getElementById(`section-${type}-${encodeURIComponent(main)}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('highlight-flash')
      setTimeout(() => el.classList.remove('highlight-flash'), 2000)
    }
  }

  // Which presets have data (based on available months)
  const enabledPresets = useMemo(() => {
    const monSet = new Set(months)
    const cur = currentMonth(), prev = prevMonth(currentMonth())
    return new Set([
      monSet.has(cur)                                       && 'thisMonth',
      monSet.has(prev)                                      && 'lastMonth',
      thisQuarterMonths().some(m => monSet.has(m))          && 'thisQuarter',
      lastQuarterMonths().some(m => monSet.has(m))          && 'lastQuarter',
      months.some(m => m.startsWith(thisYear()))            && 'thisYear',
      months.some(m => m.startsWith(lastYear()))            && 'lastYear',
      monSet.has(cur)                                       && 'thisWeek',
      (monSet.has(cur) || monSet.has(prev))                 && 'lastWeek',
    ].filter(Boolean))
  }, [months])

  if (loading && !stats && !isDeepSeek) {
    return (
      <div className="dashboard" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 300, color: '#6b7280', fontSize: 15, gap: 10 }}>
        <span style={{ display: 'inline-block', width: 18, height: 18, border: '2px solid #d1d5db', borderTopColor: '#00ADEF', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
        数据加载中...
      </div>
    )
  }

  return (
    <div className="dashboard">
      {/* 定时自动更新通知弹窗 */}
      {autoUpdateNotif && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
          zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <div style={{
            background: '#fff', borderRadius: 10, padding: '28px 32px',
            maxWidth: 420, width: '90%', boxShadow: '0 8px 32px rgba(0,0,0,0.2)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <span style={{ fontSize: 22 }}>{autoUpdateNotif.status === 'success' ? '✅' : '❌'}</span>
              <h3 style={{ margin: 0, color: autoUpdateNotif.status === 'success' ? '#16a34a' : '#dc2626' }}>
                {autoUpdateNotif.status === 'success' ? '自动更新完成' : '自动更新失败'}
              </h3>
            </div>
            <p style={{ margin: '0 0 8px', color: '#374151', lineHeight: 1.6 }}>
              {autoUpdateNotif.status === 'success'
                ? `本次自动更新共处理 ${autoUpdateNotif.new_count + autoUpdateNotif.reanalyzed_count} 条工单：新增 ${autoUpdateNotif.new_count} 条，重新分析 ${autoUpdateNotif.reanalyzed_count} 条（近期有修改）。`
                : `凌晨定时更新失败，请手动增量更新。\n错误信息：${autoUpdateNotif.message}`}
            </p>
            <p style={{ margin: '0 0 20px', fontSize: 12, color: '#9ca3af' }}>
              {autoUpdateNotif.created_at}
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={handleDismissAutoUpdate}
                style={{
                  background: autoUpdateNotif.status === 'success' ? '#16a34a' : '#dc2626',
                  color: '#fff', border: 'none', borderRadius: 6,
                  padding: '8px 24px', cursor: 'pointer', fontSize: 14, fontWeight: 500
                }}
              >
                知道了
              </button>
              <button
                onClick={handleDismissAndOpenHistory}
                style={{
                  background: 'transparent', color: '#6b7280',
                  border: '1px solid #d1d5db', borderRadius: 6,
                  padding: '8px 16px', cursor: 'pointer', fontSize: 14
                }}
              >
                查看历史记录
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 更新历史 Modal */}
      {showHistoryModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
          zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <div style={{
            background: '#fff', borderRadius: 10, padding: '24px 28px',
            maxWidth: 640, width: '95%', maxHeight: '80vh',
            display: 'flex', flexDirection: 'column',
            boxShadow: '0 8px 32px rgba(0,0,0,0.2)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <h3 style={{ margin: 0, fontSize: 16, color: '#111827' }}>自动更新历史记录</h3>
              <button onClick={() => setShowHistoryModal(false)}
                style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: '#9ca3af', lineHeight: 1 }}>✕</button>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {historyLoading ? (
                <p style={{ color: '#9ca3af', textAlign: 'center', padding: '32px 0' }}>加载中...</p>
              ) : historyData.length === 0 ? (
                <p style={{ color: '#9ca3af', textAlign: 'center', padding: '32px 0' }}>暂无历史记录</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                      <th style={{ padding: '8px 12px', textAlign: 'left', color: '#6b7280', fontWeight: 500 }}>时间</th>
                      <th style={{ padding: '8px 12px', textAlign: 'center', color: '#6b7280', fontWeight: 500 }}>状态</th>
                      <th style={{ padding: '8px 12px', textAlign: 'right', color: '#6b7280', fontWeight: 500 }}>新增</th>
                      <th style={{ padding: '8px 12px', textAlign: 'right', color: '#6b7280', fontWeight: 500 }}>重新分析</th>
                      <th style={{ padding: '8px 12px', textAlign: 'left', color: '#6b7280', fontWeight: 500 }}>备注</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyData.map((row, i) => (
                      <tr key={row.id} style={{ borderBottom: '1px solid #f3f4f6', background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                        <td style={{ padding: '8px 12px', color: '#374151', whiteSpace: 'nowrap' }}>{row.created_at}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                          {row.status === 'success'
                            ? <span style={{ color: '#16a34a', fontWeight: 500 }}>✓ 成功</span>
                            : <span style={{ color: '#dc2626', fontWeight: 500 }}>✗ 失败</span>}
                        </td>
                        <td style={{ padding: '8px 12px', textAlign: 'right', color: '#111827' }}>{row.new_count ?? '-'}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right', color: '#111827' }}>{row.reanalyzed_count ?? '-'}</td>
                        <td style={{ padding: '8px 12px', color: '#6b7280', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.message || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Analysis Progress (non-deepseek) */}
      {!isDeepSeek && progress?.running && (
        <div className="analysis-controls">
          <ProgressBar {...progress} />
        </div>
      )}

      {/* DeepSeek analysis controls */}
      {isDeepSeek && (
        <div className="analysis-controls" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {progress?.running ? (
            <>
              <div style={{ flex: 1, minWidth: 200 }}><ProgressBar {...progress} /></div>
              <button className="btn-outline btn-sm" onClick={handleCancelAnalysis}>取消</button>
            </>
          ) : (
            <>
              {progress?.status === 'done' && (
                <span style={{ color: '#2e7d32', fontSize: 13 }}>✓ {progress.message}</span>
              )}
              {progress?.status === 'error' && (
                <span style={{ color: '#c62828', fontSize: 13 }}>⚠ {progress.message}</span>
              )}
              {/* 按月分析 */}
              <select
                value={analysisMonth}
                onChange={e => setAnalysisMonth(e.target.value)}
                style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13, background: '#fff' }}
              >
                {deepseekMonths.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              <button className="btn-primary btn-sm" onClick={handleByMonthAnalysis}>
                按月分析
              </button>
              <span style={{ color: '#d1d5db', fontSize: 13 }}>|</span>
              <button className="btn-outline btn-sm" onClick={handleStartAnalysis}>继续/增量分析</button>
              <button className="btn-outline btn-sm" onClick={handleFullAnalysis}>全量重新分析</button>
            </>
          )}
        </div>
      )}

      {/* API failure warning */}
      {failedCount > 0 && showFailedWarning && (
        <div className="failed-warning">
          <div className="failed-warning-content">
            <span className="failed-warning-icon">⚠</span>
            <span className="failed-warning-text">
              有 <strong>{failedCount}</strong> 条工单因 API 调用失败未能完成分类，已从看板中隐藏。
            </span>
          </div>
          <div className="failed-warning-actions">
            <button className="btn-outline btn-sm" onClick={async () => {
              prevFailedCountRef.current = failedCount
              afterRetryRef.current = true
              setRetryMsg('重试中，请稍候...')
              try {
                await retryFailedAnalysis(type)
                startPolling()
              } catch (e) {
                afterRetryRef.current = false
                setRetryMsg('触发失败：' + (e.response?.data?.error || e.message))
                setTimeout(() => setRetryMsg(''), 5000)
              }
            }} disabled={progress?.running}>
              重试失败工单
            </button>
            {retryMsg && <span className="v2-analysis-msg">{retryMsg}</span>}
            <button className="failed-warning-close" onClick={() => setShowFailedWarning(false)}>✕</button>
          </div>
        </div>
      )}

      {/* Year Overview: Region & ProductLine */}
      {stats && (
        <section className="section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 className="section-title" style={{ margin: 0 }}>年度总览</h3>
            <button
              onClick={handleOpenHistory}
              style={{
                background: 'transparent', color: '#6b7280',
                border: '1px solid #e5e7eb', borderRadius: 6,
                padding: '4px 12px', cursor: 'pointer', fontSize: 12,
                display: 'flex', alignItems: 'center', gap: 5
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
              更新记录
            </button>
          </div>
          <div className="two-col">
            <div>
              <h4 className="overview-subtitle">大区分布</h4>
              <div className="mini-cards">
                {sortRegions(Object.keys(stats.regionCounts || {})).map(r => (
                  <div key={r} className="mini-card"><span>{r}</span><strong>{stats.regionCounts[r]}</strong></div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="overview-subtitle">产品线分布</h4>
              <div className="mini-cards">
                {sortProductLines(Object.keys(stats.productLineCounts || {})).map(p => (
                  <div key={p} className="mini-card"><span>{PL_LABELS[p] || p}</span><strong>{stats.productLineCounts[p]}</strong></div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Year Trend */}
      {stats?.monthlyTrend && (
        <section className="section">
          <TrendChart monthlyTrend={stats.monthlyTrend} mainOrder={mainOrder} />
        </section>
      )}

      {/* Region & ProductLine monthly trend */}
      {stats && (
        <div className="two-col">
          <section className="section">
            <MonthlyLineChart data={stats.monthlyRegion} groupField="region" title="各大区月度工单趋势" />
          </section>
          <section className="section">
            <MonthlyLineChart data={stats.monthlyProductLine} groupField="pl" title="各产品线月度工单趋势" />
          </section>
        </div>
      )}

      {/* Month Filter */}
      <section className="section month-filter-section">
        <div className="month-filter-row">
          <label>筛选：</label>
          <select value={selectedMon} onChange={e => { setSelectedMon(e.target.value); setDatePreset('') }}>
            <option value="">全部</option>
            {months.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          {[
            { label: '本周', preset: 'thisWeek' },
            { label: '本月', preset: 'thisMonth' },
            { label: '本季', preset: 'thisQuarter' },
            { label: '今年', preset: 'thisYear' },
            { label: '上周', preset: 'lastWeek' },
            { label: '上月', preset: 'lastMonth' },
            { label: '上季', preset: 'lastQuarter' },
            { label: '去年', preset: 'lastYear' },
          ].map(p => (
            <button key={p.preset}
              className={`preset-btn ${datePreset === p.preset ? 'active' : ''}`}
              disabled={!enabledPresets.has(p.preset)}
              onClick={() => handlePreset(p.preset)}>{p.label}</button>
          ))}
          <DateRangePicker
            start={customStart} end={customEnd}
            onChange={(s, e) => handleCustomDate(s, e)}
          />
        </div>
      </section>

      {/* Filtered Summary Cards */}
      <div className="metric-grid">
        <StatCard label="工单总数" value={filteredStats.total} color="#00ADEF" />
        <StatCard label="服务请求" value={Number(subTypeCounts.req_count) || 0} color="#FF7F0E" />
        <StatCard label="系统故障" value={Number(subTypeCounts.fault_count) || 0} color="#D62728" />
      </div>

      {/* Month Overview */}
      {stats && (
        <section className="section">
          <div className="overview-title-bar">
            <h3 className="overview-main-title">概览</h3>
            <span className="overview-filter-tag">{filterLabel}</span>
          </div>
          <div className="two-col">
            <div>
              <h4 className="overview-subtitle">大区分布</h4>
              <div className="mini-cards">
                {sortRegions(Object.keys(filteredRegionCounts || {})).map(r => (
                  <div key={r} className="mini-card"><span>{r}</span><strong>{filteredRegionCounts[r]}</strong></div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="overview-subtitle">产品线分布</h4>
              <div className="mini-cards">
                {sortProductLines(Object.keys(filteredProductLineCounts || {})).map(p => (
                  <div key={p} className="mini-card"><span>{PL_LABELS[p] || p}</span><strong>{filteredProductLineCounts[p]}</strong></div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Pie Chart + Category Links */}
      {Object.keys(filteredMainDistribution).length > 0 && (
        <section className="section">
          <div className="pie-section">
            <div className="pie-chart-wrap">
              <PieChart mainDistribution={filteredMainDistribution} onSliceClick={handleCategoryClick} mainOrder={mainOrder} />
            </div>
            <div className="cat-list">
              {pieLegendMains.map(main => {
                const count = filteredMainDistribution?.[main] || 0
                const total = Object.values(filteredMainDistribution).reduce((a, b) => a + b, 0)
                const pct = total > 0 ? (count / total * 100).toFixed(1) : '0.0'
                return (
                  <a key={main} href="#!"
                    className="cat-row"
                    onClick={e => { e.preventDefault(); handleCategoryClick(main) }}>
                    <span className="cat-dot" style={{ background: getColor(main) }} />
                    <span className="cat-name">{mainLabel(main)}</span>
                    <span className="cat-count">{count}</span>
                    <span className="cat-pct">{pct}%</span>
                  </a>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* Region & ProductLine Stacked Charts */}
      {regionBreakdown.length > 0 && (
        <section className="section">
          <div className="two-col">
            <BarChart data={regionBreakdown.filter(d => !hiddenMains.has(d.main))} xField="region" colorField="main" title="大区分布" mainOrder={stackedChartMains} />
            <BarChart data={plBreakdown.filter(d => !hiddenMains.has(d.main))} xField="pl" colorField="main" title="产品线分布" mainOrder={stackedChartMains} />
          </div>
          <div className="trend-legend">
            {stackedLegendMains.map(m => (
              <span key={m}
                className={`trend-tag${hiddenMains.has(m) ? ' dim' : ''}`}
                style={{ '--c': getColor(m) }}
                onClick={() => setHiddenMains(prev => {
                  const next = new Set(prev)
                  next.has(m) ? next.delete(m) : next.add(m)
                  return next
                })}>
                <i style={{ background: hiddenMains.has(m) ? '#ccc' : getColor(m) }} />
                {mainLabel(m)}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Detail Section */}
      <section className="section detail-section" id="detail">
        <div className="detail-tabs">
          <button className={activeView === 'issue' ? 'active' : ''} onClick={() => setActiveView('issue')}>问题视角</button>
          <button className={activeView === 'project' ? 'active' : ''} onClick={() => setActiveView('project')}>项目视角</button>
          <button className={activeView === 'productLine' ? 'active' : ''} onClick={() => setActiveView('productLine')}>产品线视角</button>
          {isV2 && <button className={activeView === 'system' ? 'active' : ''} onClick={() => setActiveView('system')}>影响系统视角</button>}
          {isV2 && <button className={activeView === 'pic' ? 'active' : ''} onClick={() => setActiveView('pic')}>负责人视角</button>}
          {isDeepSeek && <button className={activeView === 'newClass' ? 'active' : ''} onClick={() => setActiveView('newClass')}>新增分类</button>}
        </div>

        {activeView === 'issue' && (
          <div className="issue-view">
            {mains.map(main => (
              <div key={main} id={`section-${type}-${encodeURIComponent(main)}`} className="main-group">
                <div className="main-group-header" style={{ borderLeft: `4px solid ${getColor(main)}` }}
                  onClick={(e) => {
                    const header = e.currentTarget
                    const scrollEl = header.closest('.main-content') || window
                    const prevTop = header.getBoundingClientRect().top
                    flushSync(() => {
                      setExpandedMain(expandedMain === main ? null : main)
                      setExpandedSub(null)
                    })
                    scrollEl.scrollBy(0, header.getBoundingClientRect().top - prevTop)
                  }}>
                  <span className="main-name">{mainLabel(main)}</span>
                  <span className="main-count">{filteredMainDistribution?.[main] || 0} 条</span>
                  <span className="toggle">{expandedMain === main ? '▲' : '▼'}</span>
                </div>
                {expandedMain === main && (
                  <div className="sub-list">
                    {subDist.filter(d => d.main === main).map(d => (
                      <div key={d.sub} className="sub-item">
                        <div className="sub-item-header"
                          onClick={(e) => {
                            const header = e.currentTarget
                            const scrollEl = header.closest('.main-content') || window
                            const prevTop = header.getBoundingClientRect().top
                            flushSync(() => {
                              setExpandedSub(expandedSub?.sub === d.sub && expandedSub?.main === main ? null : d)
                            })
                            scrollEl.scrollBy(0, header.getBoundingClientRect().top - prevTop)
                          }}>
                          <span className="sub-name">{d.sub}</span>
                          <span className="sub-count">{d.count} 条</span>
                        </div>
                        {expandedSub?.sub === d.sub && expandedSub?.main === main && (
                          <div className="sub-detail">
                            {subProjectData.length > 0 && (
                              <BarChart
                                data={subProjectData}
                                xField="project" yField="count"
                                color={getColor(main)}
                                title={`「${d.sub}」各项目分布 Top10`}
                                horizontal
                                onBarClick={(project) => setSubProjectFilter(prev => prev === project ? null : project)}
                              />
                            )}
                            {subProjectFilter && (
                              <div className="chart-filter-chip">
                                <span>已选项目：{subProjectFilter}</span>
                                <button className="chip-clear" onClick={() => setSubProjectFilter(null)}>×</button>
                              </div>
                            )}
                            <div ref={subTableRef}>
                              <TicketTable tickets={subProjectFilter
                                ? subTickets.filter(t => t.projectName === subProjectFilter)
                                : subTickets}
                                showV2Cols={isV2}
                                editMainOptions={mains} editSubsByMain={editSubsByMain}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {activeView === 'project' && <ProjectView tickets={dateFilteredTickets} isV2={isV2} mains={mains} editSubsByMain={editSubsByMain} />}
        {activeView === 'productLine' && <ProductLineView tickets={dateFilteredTickets} isV2={isV2} mains={mains} editSubsByMain={editSubsByMain} />}
        {activeView === 'system' && <AffectedSystemView tickets={dateFilteredTickets} mains={mains} editSubsByMain={editSubsByMain} />}
        {activeView === 'pic' && <PicView tickets={dateFilteredTickets} mains={mains} editSubsByMain={editSubsByMain} />}
        {activeView === 'newClass' && isDeepSeek && <NewClassificationView tickets={dateFilteredTickets} />}
      </section>

      {/* Full Ticket Table */}
      <section className="section">
        <h3 className="section-title">工单明细</h3>
        <div className="table-box">
          <div className="table-filters">
            <select value={filterMain} onChange={e => { setFilterMain(e.target.value); setFilterSub('') }}>
              <option value="">全部主类别</option>
              {mains.map(m => <option key={m} value={m}>{mainLabel(m)}</option>)}
            </select>
            {filterMain && subsForMain.length > 0 && (
              <select value={filterSub} onChange={e => setFilterSub(e.target.value)}>
                <option value="">全部子类别</option>
                {subsForMain.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
            <SearchableSelect
              value={filterProject}
              onChange={setFilterProject}
              options={allProjects}
              placeholder="全部项目"
            />
            <select value={filterMethod} onChange={e => setFilterMethod(e.target.value)}>
              <option value="">全部分类方式</option>
              {isV2 ? (
                <>
                  <option value="llm_v2">LLM分类</option>
                  <option value="llm_v2_failed">分类失败</option>
                </>
              ) : (
                <>
                  <option value="keyword">关键词</option>
                  <option value="llm">AI语义分类</option>
                  <option value="NEW">AI无法分类</option>
                </>
              )}
            </select>
            {(filterMain || filterSub || filterProject || filterMethod) && (
              <button className="btn-clear-filter" onClick={() => { setFilterMain(''); setFilterSub(''); setFilterProject(''); setFilterMethod('') }}>
                清除筛选
              </button>
            )}
          </div>
          <TicketTable tickets={filteredTickets} showV2Cols={isV2} editMainOptions={mains} editSubsByMain={editSubsByMain} />
        </div>
      </section>
    </div>
  )
}

function ProjectView({ tickets, isV2 = false, mains, editSubsByMain }) {
  const [selectedRegion, setSelectedRegion] = useState(null)
  const [selectedProject, setSelectedProject] = useState(null)
  const [projectQuery, setProjectQuery] = useState('')
  const [projectIssueFilter, setProjectIssueFilter] = useState(null)
  const projectTableRef = useRef(null)

  const regions = useMemo(() =>
    sortRegions([...new Set(tickets.map(t => t.region).filter(Boolean))]), [tickets])

  const regionCounts = useMemo(() => {
    const counts = {}
    tickets.forEach(t => { if (t.region) counts[t.region] = (counts[t.region] || 0) + 1 })
    return counts
  }, [tickets])

  const projectCounts = useMemo(() => {
    if (!selectedRegion) return {}
    const counts = {}
    tickets.filter(t => t.region === selectedRegion)
      .forEach(t => { if (t.projectName) counts[t.projectName] = (counts[t.projectName] || 0) + 1 })
    return counts
  }, [tickets, selectedRegion])

  const projects = useMemo(() => {
    return Object.entries(projectCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([project]) => project)
  }, [projectCounts])

  const filteredProjects = useMemo(() =>
    projectQuery ? projects.filter(p => p.toLowerCase().includes(projectQuery.toLowerCase())) : projects
  , [projects, projectQuery])

  const projectTickets = useMemo(() => {
    if (!selectedProject) return []
    return tickets.filter(t => t.projectName === selectedProject)
  }, [tickets, selectedProject])

  const projectDist = useMemo(() => {
    const byMain = {}
    projectTickets.forEach(t => {
      if (!t.main || t.main === 'NEW' || t.main === 'AI无法分类') return
      const key = (t.main || '未分类') + '|' + (t.sub || '未分类')
      if (!byMain[key]) byMain[key] = { main: t.main, sub: t.sub, count: 0 }
      byMain[key].count++
    })
    return Object.values(byMain).sort((a, b) => b.count - a.count).slice(0, 10)
  }, [projectTickets])

  const regionColors = ['#00ADEF', '#00CC96', '#AB63FA', '#FFA15A', '#EF553B', '#19D3F3']

  // Reset issue filter when selected project changes
  useEffect(() => { setProjectIssueFilter(null) }, [selectedProject])

  // Scroll ticket table into view when a bar filter is applied
  useEffect(() => {
    if (projectIssueFilter && projectTableRef.current) {
      projectTableRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [projectIssueFilter])

  const displayProjectTickets = useMemo(() => {
    if (!projectIssueFilter) return projectTickets
    return projectTickets.filter(t => t.main === projectIssueFilter.main && t.sub === projectIssueFilter.sub)
  }, [projectTickets, projectIssueFilter])

  return (
    <div className="project-view">
      {regions.map((region, i) => (
        <div key={region} className="main-group">
          <div className="main-group-header"
            style={{ borderLeft: `4px solid ${regionColors[i % regionColors.length]}` }}
            onClick={(e) => {
              const header = e.currentTarget
              const scrollEl = header.closest('.main-content') || window
              const prevTop = header.getBoundingClientRect().top
              flushSync(() => {
                setSelectedRegion(selectedRegion === region ? null : region)
                setSelectedProject(null)
                setProjectQuery('')
              })
              scrollEl.scrollBy(0, header.getBoundingClientRect().top - prevTop)
            }}>
            <span className="main-name">{region}</span>
            <span className="main-count">{regionCounts[region] || 0} 条</span>
            <span className="toggle">{selectedRegion === region ? '▲' : '▼'}</span>
          </div>
          {selectedRegion === region && (
            <div className="sub-list">
              <input
                className="project-search"
                placeholder="搜索项目..."
                value={projectQuery}
                onChange={e => { setProjectQuery(e.target.value); setSelectedProject(null) }}
              />
              {filteredProjects.map(project => (
                <div key={project} className="sub-item">
                  <div className="sub-item-header"
                    onClick={(e) => {
                      const header = e.currentTarget
                      const scrollEl = header.closest('.main-content') || window
                      const prevTop = header.getBoundingClientRect().top
                      flushSync(() => {
                        setSelectedProject(selectedProject === project ? null : project)
                      })
                      scrollEl.scrollBy(0, header.getBoundingClientRect().top - prevTop)
                    }}>
                    <span className="sub-name">{project}</span>
                    <span className="sub-count">{projectCounts[project] || 0} 条</span>
                  </div>
                  {selectedProject === project && (
                    <div className="sub-detail">
                      <p className="pv-detail-title">{region} › {project} · 问题分布 Top10</p>
                      {projectDist.length > 0 && (
                        <StackedIssueBarChart
                          data={projectDist}
                          onBarClick={(item) => {
                            setProjectIssueFilter(prev =>
                              prev?.main === item.main && prev?.sub === item.sub ? null : item
                            )
                          }}
                        />
                      )}
                      {projectIssueFilter && (
                        <div className="chart-filter-chip">
                          <span>已选：{projectIssueFilter.sub}</span>
                          <button className="chip-clear" onClick={() => setProjectIssueFilter(null)}>×</button>
                        </div>
                      )}
                      <div ref={projectTableRef}>
                        <TicketTable tickets={displayProjectTickets} showV2Cols={isV2} editMainOptions={mains} editSubsByMain={editSubsByMain} />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function ProductLineView({ tickets, isV2 = false, mains, editSubsByMain }) {
  const [selectedPL, setSelectedPL] = useState(null)
  const [plIssueFilter, setPlIssueFilter] = useState(null)
  const plTableRef = useRef(null)

  const PL_COLORS = { P: '#00ADEF', O: '#00CC96', R: '#AB63FA', X: '#FFA15A', M: '#EF553B', S: '#19D3F3' }

  const plCounts = useMemo(() => {
    const counts = {}
    tickets.forEach(t => {
      const pl = t.productLine?.trim() || '未知'
      counts[pl] = (counts[pl] || 0) + 1
    })
    return counts
  }, [tickets])

  const productLines = useMemo(() => {
    const pls = [...new Set(tickets.map(t => t.productLine?.trim() || '未知'))]
    return sortProductLines(pls)
  }, [tickets])

  const plTickets = useMemo(() => {
    if (!selectedPL) return []
    return tickets.filter(t => (t.productLine?.trim() || '未知') === selectedPL)
  }, [tickets, selectedPL])

  const plDist = useMemo(() => {
    const byKey = {}
    plTickets.forEach(t => {
      if (!t.main || t.main === 'NEW' || t.main === 'AI无法分类') return
      const key = (t.main || '未分类') + '|' + (t.sub || '未分类')
      if (!byKey[key]) byKey[key] = { main: t.main, sub: t.sub, count: 0 }
      byKey[key].count++
    })
    return Object.values(byKey).sort((a, b) => b.count - a.count).slice(0, 10)
  }, [plTickets])

  useEffect(() => { setPlIssueFilter(null) }, [selectedPL])

  useEffect(() => {
    if (plIssueFilter && plTableRef.current) {
      plTableRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [plIssueFilter])

  const displayPlTickets = useMemo(() => {
    if (!plIssueFilter) return plTickets
    return plTickets.filter(t => t.main === plIssueFilter.main && t.sub === plIssueFilter.sub)
  }, [plTickets, plIssueFilter])

  return (
    <div className="product-line-view">
      {productLines.map(pl => (
        <div key={pl} className="main-group">
          <div className="main-group-header"
            style={{ borderLeft: `4px solid ${PL_COLORS[pl] || '#AAAAAA'}` }}
            onClick={(e) => {
              const header = e.currentTarget
              const scrollEl = header.closest('.main-content') || window
              const prevTop = header.getBoundingClientRect().top
              flushSync(() => { setSelectedPL(selectedPL === pl ? null : pl) })
              scrollEl.scrollBy(0, header.getBoundingClientRect().top - prevTop)
            }}>
            <span className="main-name">{PL_LABELS[pl] || pl}</span>
            <span className="main-count">{plCounts[pl] || 0} 条</span>
            <span className="toggle">{selectedPL === pl ? '▲' : '▼'}</span>
          </div>
          {selectedPL === pl && (
            <div className="sub-detail" style={{ paddingLeft: 0 }}>
              {plDist.length > 0 && (
                <StackedIssueBarChart
                  data={plDist}
                  title={`${PL_LABELS[pl] || pl} · 问题分布`}
                  onBarClick={(item) => {
                    setPlIssueFilter(prev =>
                      prev?.main === item.main && prev?.sub === item.sub ? null : item
                    )
                  }}
                />
              )}
              {plIssueFilter && (
                <div className="chart-filter-chip">
                  <span>已选：{plIssueFilter.sub}</span>
                  <button className="chip-clear" onClick={() => setPlIssueFilter(null)}>×</button>
                </div>
              )}
              <div ref={plTableRef}>
                <TicketTable tickets={displayPlTickets} showV2Cols={isV2} editMainOptions={mains} editSubsByMain={editSubsByMain} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function AffectedSystemView({ tickets, mains, editSubsByMain }) {
  const [selectedSystem, setSelectedSystem] = useState(null)
  const [sysIssueFilter, setSysIssueFilter] = useState(null)
  const sysTableRef = useRef(null)

  const SYSTEM_COLORS = {
    WES: '#00ADEF', RMS: '#00CC96', WCS: '#AB63FA', IOP: '#FFA15A',
    IPS: '#EF553B', API: '#19D3F3', GMS: '#636EFA', Mantis: '#FF6692',
    iwms: '#B6E880', DMP: '#FF97FF', ARK: '#FECB52', IMS: '#72B7B2',
  }

  const systemGroups = useMemo(() => {
    const counts = {}
    tickets.forEach(t => {
      if (!t.affectedSystems) return
      t.affectedSystems.split(',').forEach(s => {
        const sys = s.trim()
        if (sys) counts[sys] = (counts[sys] || 0) + 1
      })
    })
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([sys, count]) => ({ sys, count }))
  }, [tickets])

  const sysTickets = useMemo(() => {
    if (!selectedSystem) return []
    return tickets.filter(t =>
      t.affectedSystems?.split(',').map(s => s.trim()).includes(selectedSystem)
    )
  }, [tickets, selectedSystem])

  const sysDist = useMemo(() => {
    const byKey = {}
    sysTickets.forEach(t => {
      if (!t.main || t.main === 'NEW' || t.main === 'AI无法分类') return
      const key = (t.main || '未分类') + '|' + (t.sub || '未分类')
      if (!byKey[key]) byKey[key] = { main: t.main, sub: t.sub, count: 0 }
      byKey[key].count++
    })
    return Object.values(byKey).sort((a, b) => b.count - a.count).slice(0, 10)
  }, [sysTickets])

  useEffect(() => { setSysIssueFilter(null) }, [selectedSystem])

  useEffect(() => {
    if (sysIssueFilter && sysTableRef.current) {
      sysTableRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [sysIssueFilter])

  const displaySysTickets = useMemo(() => {
    if (!sysIssueFilter) return sysTickets
    return sysTickets.filter(t => t.main === sysIssueFilter.main && t.sub === sysIssueFilter.sub)
  }, [sysTickets, sysIssueFilter])

  if (systemGroups.length === 0) return <div className="empty">暂无影响系统数据</div>

  return (
    <div className="system-view">
      {systemGroups.map(({ sys, count }) => (
        <div key={sys} className="main-group">
          <div className="main-group-header"
            style={{ borderLeft: `4px solid ${SYSTEM_COLORS[sys] || '#AAAAAA'}` }}
            onClick={(e) => {
              const header = e.currentTarget
              const scrollEl = header.closest('.main-content') || window
              const prevTop = header.getBoundingClientRect().top
              flushSync(() => { setSelectedSystem(selectedSystem === sys ? null : sys) })
              scrollEl.scrollBy(0, header.getBoundingClientRect().top - prevTop)
            }}>
            <span className="main-name">{sys}</span>
            <span className="main-count">{count} 条</span>
            <span className="toggle">{selectedSystem === sys ? '▲' : '▼'}</span>
          </div>
          {selectedSystem === sys && (
            <div className="sub-detail" style={{ paddingLeft: 0 }}>
              {sysDist.length > 0 && (
                <StackedIssueBarChart
                  data={sysDist}
                  title={`${sys} · 问题分布 Top10`}
                  onBarClick={(item) => {
                    setSysIssueFilter(prev =>
                      prev?.main === item.main && prev?.sub === item.sub ? null : item
                    )
                  }}
                />
              )}
              {sysIssueFilter && (
                <div className="chart-filter-chip">
                  <span>已选：{sysIssueFilter.sub}</span>
                  <button className="chip-clear" onClick={() => setSysIssueFilter(null)}>×</button>
                </div>
              )}
              <div ref={sysTableRef}>
                <TicketTable tickets={displaySysTickets} showV2Cols editMainOptions={mains} editSubsByMain={editSubsByMain} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

const PIC_COLORS = ['#636EFA','#EF553B','#00CC96','#AB63FA','#FFA15A','#19D3F3','#FF6692','#B6E880','#FF97FF','#FECB52','#00ADEF','#72B7B2']

function PicView({ tickets, mains, editSubsByMain }) {
  const [selectedPic, setSelectedPic] = useState(null)
  const [picIssueFilter, setPicIssueFilter] = useState(null)
  const picTableRef = useRef(null)

  const picGroups = useMemo(() => {
    const counts = {}
    tickets.forEach(t => {
      const pic = t.picName?.trim()
      if (!pic) return
      counts[pic] = (counts[pic] || 0) + 1
    })
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([pic, count], i) => ({ pic, count, color: PIC_COLORS[i % PIC_COLORS.length] }))
  }, [tickets])

  const picTickets = useMemo(() => {
    if (!selectedPic) return []
    return tickets.filter(t => t.picName?.trim() === selectedPic)
  }, [tickets, selectedPic])

  const picDist = useMemo(() => {
    const byKey = {}
    picTickets.forEach(t => {
      if (!t.main || t.main === 'NEW' || t.main === 'AI无法分类') return
      const key = (t.main || '未分类') + '|' + (t.sub || '未分类')
      if (!byKey[key]) byKey[key] = { main: t.main, sub: t.sub, count: 0 }
      byKey[key].count++
    })
    return Object.values(byKey).sort((a, b) => b.count - a.count).slice(0, 10)
  }, [picTickets])

  useEffect(() => { setPicIssueFilter(null) }, [selectedPic])

  useEffect(() => {
    if (picIssueFilter && picTableRef.current) {
      picTableRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [picIssueFilter])

  const displayPicTickets = useMemo(() => {
    if (!picIssueFilter) return picTickets
    return picTickets.filter(t => t.main === picIssueFilter.main && t.sub === picIssueFilter.sub)
  }, [picTickets, picIssueFilter])

  if (picGroups.length === 0) return <div className="empty">暂无负责人数据</div>

  return (
    <div className="system-view">
      {picGroups.map(({ pic, count, color }) => (
        <div key={pic} className="main-group">
          <div className="main-group-header"
            style={{ borderLeft: `4px solid ${color}` }}
            onClick={(e) => {
              const header = e.currentTarget
              const scrollEl = header.closest('.main-content') || window
              const prevTop = header.getBoundingClientRect().top
              flushSync(() => { setSelectedPic(selectedPic === pic ? null : pic) })
              scrollEl.scrollBy(0, header.getBoundingClientRect().top - prevTop)
            }}>
            <span className="main-name">{pic}</span>
            <span className="main-count">{count} 条</span>
            <span className="toggle">{selectedPic === pic ? '▲' : '▼'}</span>
          </div>
          {selectedPic === pic && (
            <div className="sub-detail" style={{ paddingLeft: 0 }}>
              {picDist.length > 0 && (
                <StackedIssueBarChart
                  data={picDist}
                  title={`${pic} · 问题分布 Top10`}
                  onBarClick={(item) => {
                    setPicIssueFilter(prev =>
                      prev?.main === item.main && prev?.sub === item.sub ? null : item
                    )
                  }}
                />
              )}
              {picIssueFilter && (
                <div className="chart-filter-chip">
                  <span>已选：{picIssueFilter.sub}</span>
                  <button className="chip-clear" onClick={() => setPicIssueFilter(null)}>×</button>
                </div>
              )}
              <div ref={picTableRef}>
                <TicketTable tickets={displayPicTickets} showV2Cols editMainOptions={mains} editSubsByMain={editSubsByMain} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function prevMonth(mon) {
  if (!mon) return ''
  const [y, m] = mon.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function thisWeekRange() {
  const today = new Date()
  const day = today.getDay() || 7
  const mon = new Date(today)
  mon.setDate(today.getDate() - day + 1)
  const sun = new Date(mon)
  sun.setDate(mon.getDate() + 6)
  return { start: fmtDate(mon), end: fmtDate(sun) }
}

function lastWeekRange() {
  const { start } = thisWeekRange()
  const s = new Date(start)
  s.setDate(s.getDate() - 7)
  const e = new Date(s)
  e.setDate(s.getDate() + 6)
  return { start: fmtDate(s), end: fmtDate(e) }
}

function thisQuarterMonths() {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth() + 1
  const q = Math.ceil(m / 3), start = (q - 1) * 3 + 1
  return [start, start + 1, start + 2].map(mo => `${y}-${String(mo).padStart(2, '0')}`)
}

function lastQuarterMonths() {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth() + 1
  const q = Math.ceil(m / 3)
  const pq = q === 1 ? 4 : q - 1, py = q === 1 ? y - 1 : y
  const start = (pq - 1) * 3 + 1
  return [start, start + 1, start + 2].map(mo => `${py}-${String(mo).padStart(2, '0')}`)
}

function thisYear() { return String(new Date().getFullYear()) }
function lastYear() { return String(new Date().getFullYear() - 1) }

// 把 datePreset / selectedMon / customStart / customEnd 转成 { startMs, endMs }（毫秒时间戳）
function datePresetToRange(datePreset, selectedMon, customStart, customEnd) {
  const dayStart = d => new Date(d + 'T00:00:00+08:00').getTime()
  const dayEnd   = d => new Date(d + 'T23:59:59.999+08:00').getTime()

  if (datePreset === 'thisWeek') {
    const r = thisWeekRange(); return { startMs: dayStart(r.start), endMs: dayEnd(r.end) }
  }
  if (datePreset === 'lastWeek') {
    const r = lastWeekRange(); return { startMs: dayStart(r.start), endMs: dayEnd(r.end) }
  }
  if (datePreset === 'custom') {
    if (!customStart && !customEnd) return null
    const s = customStart || '2000-01-01'
    const e = customEnd   || fmtDate(new Date())
    return { startMs: dayStart(s), endMs: dayEnd(e) }
  }

  let months = []
  if      (datePreset === 'thisMonth')    months = [currentMonth()]
  else if (datePreset === 'lastMonth')    months = [prevMonth(currentMonth())]
  else if (datePreset === 'thisQuarter')  months = thisQuarterMonths()
  else if (datePreset === 'lastQuarter')  months = lastQuarterMonths()
  else if (datePreset === 'thisYear')     months = Array.from({ length: 12 }, (_, i) => `${thisYear()}-${String(i+1).padStart(2,'0')}`)
  else if (datePreset === 'lastYear')     months = Array.from({ length: 12 }, (_, i) => `${lastYear()}-${String(i+1).padStart(2,'0')}`)
  else if (selectedMon)                   months = [selectedMon]
  else return null

  const first = months[0], last = months[months.length - 1]
  const [ly, lm] = last.split('-').map(Number)
  const lastDay = new Date(ly, lm, 0).getDate()
  return {
    startMs: dayStart(`${first}-01`),
    endMs:   dayEnd(`${ly}-${String(lm).padStart(2,'0')}-${lastDay}`),
  }
}

function NewClassificationView({ tickets }) {
  const newClassTickets = tickets.filter(t => t.reviewReason?.startsWith('新增分类'))
  if (newClassTickets.length === 0) {
    return (
      <div style={{ padding: '32px 0', textAlign: 'center', color: '#888' }}>
        当前时间范围内无新增分类工单
      </div>
    )
  }
  return (
    <div className="new-class-view">
      <p style={{ marginBottom: 12, color: '#666', fontSize: 13 }}>
        共 <strong>{newClassTickets.length}</strong> 条工单被 DeepSeek 归入新增分类（未命中现有15类）
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table className="new-class-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#f5f5f5', textAlign: 'left' }}>
              <th style={{ padding: '8px 10px', borderBottom: '1px solid #e0e0e0', whiteSpace: 'nowrap' }}>工单号</th>
              <th style={{ padding: '8px 10px', borderBottom: '1px solid #e0e0e0', whiteSpace: 'nowrap' }}>项目</th>
              <th style={{ padding: '8px 10px', borderBottom: '1px solid #e0e0e0', whiteSpace: 'nowrap' }}>月份</th>
              <th style={{ padding: '8px 10px', borderBottom: '1px solid #e0e0e0', whiteSpace: 'nowrap' }}>新分类名</th>
              <th style={{ padding: '8px 10px', borderBottom: '1px solid #e0e0e0', whiteSpace: 'nowrap' }}>子分类</th>
              <th style={{ padding: '8px 10px', borderBottom: '1px solid #e0e0e0' }}>新增原因</th>
              <th style={{ padding: '8px 10px', borderBottom: '1px solid #e0e0e0' }}>标题</th>
            </tr>
          </thead>
          <tbody>
            {newClassTickets.map(t => (
              <tr key={t.no} style={{ borderBottom: '1px solid #f0f0f0' }}>
                <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                  {t.ticketId
                    ? <a href={ticketUrl(t.ticketId)} target="_blank" rel="noopener noreferrer" style={{ color: '#1976d2' }}>{t.no}</a>
                    : t.no}
                </td>
                <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>{t.projectName}</td>
                <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>{t.mon}</td>
                <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', fontWeight: 500 }}>{t.main}</td>
                <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>{t.sub}</td>
                <td style={{ padding: '7px 10px', color: '#555' }}>{t.reviewReason}</td>
                <td style={{ padding: '7px 10px', color: '#333' }}>{t.title}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
