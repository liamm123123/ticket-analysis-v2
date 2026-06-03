import { useState, useEffect, useCallback, useRef } from 'react'
import {
  getMyWeeklyReport, saveMyWeeklyReport, saveWeeklyReportForMember,
  getAllWeeklyReports, generateWeeklyReportSummary, getWeeklyReportSummary,
  getWeeklyReportProblems,
} from '../api'
import { WEEKLY_REPORT_MEMBERS, getMemberName, buildReportItems } from '../utils/weeklyReportMembers'

const MANAGER_EMAIL = 'guangna.yue@geekplus.com'

function getCurrentWeek() {
  const now = new Date()
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

function buildGrouped(items) {
  const groups = []
  items.forEach((item, flatIdx) => {
    const last = groups[groups.length - 1]
    if (last && last.category === item.category) {
      last.rows.push({ ...item, flatIdx })
    } else {
      groups.push({ category: item.category, rows: [{ ...item, flatIdx }] })
    }
  })
  return groups
}

const ACCENT_COLORS = ['#4f46e5', '#0284c7', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#64748b']

const fieldBase = {
  width: '100%', padding: '2px 8px',
  border: '1px solid #e5e7eb', borderRadius: 4,
  fontSize: 13, color: '#1f2937', background: '#fff',
  boxSizing: 'border-box', outline: 'none', lineHeight: 1.6,
  fontFamily: 'inherit',
}

function AutoTextarea({ value, onChange, placeholder, style }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [value])
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      style={{ ...style, overflow: 'hidden', resize: 'none' }}
    />
  )
}

export default function WeeklyReport() {
  const currentUser = (() => {
    try { return JSON.parse(localStorage.getItem('auth_user') || 'null') } catch { return null }
  })()
  const currentEmail = currentUser?.email || ''
  const isManager = currentEmail === MANAGER_EMAIL

  const [week, setWeek] = useState(getCurrentWeek)
  const [selectedEmail, setSelectedEmail] = useState(() => {
    if (isManager) {
      return WEEKLY_REPORT_MEMBERS.find(m => m.email !== MANAGER_EMAIL)?.email || MANAGER_EMAIL
    }
    return currentEmail || WEEKLY_REPORT_MEMBERS[0]?.email || ''
  })

  const [myItems, setMyItems] = useState(() => buildReportItems(currentEmail))
  const [myNextWeekPlan, setMyNextWeekPlan] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState(null)

  const [allReports, setAllReports] = useState({})
  const [loading, setLoading] = useState(false)

  // Manager-only: editable state for the currently selected member
  const [editingItems, setEditingItems] = useState([])
  const [editingNextWeekPlan, setEditingNextWeekPlan] = useState('')

  const lastLoadTime = useRef(0)
  const autoSaveTimer = useRef(null)
  const [autoSaveLabel, setAutoSaveLabel] = useState('')

  const [summary, setSummary] = useState('')
  const [summaryTime, setSummaryTime] = useState('')
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryMsg, setSummaryMsg] = useState(null)

  const [importModal, setImportModal] = useState({ open: false, loading: false, problems: [], selected: new Set() })
  const [confirmDialog, setConfirmDialog] = useState(null) // { message, onConfirm }

  const loadData = useCallback(async (w) => {
    lastLoadTime.current = Date.now()
    setLoading(true)
    try {
      const [myData, allData] = await Promise.all([
        getMyWeeklyReport(w),
        getAllWeeklyReports(w),
      ])
      setMyItems(buildReportItems(currentEmail, myData.items || []))
      setMyNextWeekPlan(myData.next_week_plan || myData.nextWeekPlan || '')
      const reportMap = {}
      for (const r of allData) {
        const email = r.user_email || ''
        if (email && email !== currentEmail) {
          reportMap[email] = {
            items: buildReportItems(email, r.items || []),
            nextWeekPlan: r.next_week_plan || r.nextWeekPlan || '',
          }
        }
      }
      setAllReports(reportMap)
    } catch (e) {
      console.error('loadData error', e)
    } finally {
      setLoading(false)
    }
  }, [currentEmail, isManager])

  const loadSummary = useCallback(async (w) => {
    try {
      const data = await getWeeklyReportSummary(w)
      setSummary(data.summary || '')
      setSummaryTime(data.generated_at || '')
    } catch {
      setSummary('')
    }
  }, [])

  useEffect(() => {
    loadData(week)
    if (isManager) loadSummary(week)
  }, [week, loadData, loadSummary, isManager])

  // When manager switches to a member, load their data into editing state
  useEffect(() => {
    if (!isManager || selectedEmail === currentEmail) return
    lastLoadTime.current = Date.now()
    const report = allReports[selectedEmail]
    setEditingItems(report?.items || buildReportItems(selectedEmail))
    setEditingNextWeekPlan(report?.nextWeekPlan || '')
  }, [selectedEmail, allReports, isManager, currentEmail])

  // Auto-save for own report (both regular user and manager viewing own)
  useEffect(() => {
    if (isManager && selectedEmail !== currentEmail) return
    if (Date.now() - lastLoadTime.current < 1000) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(async () => {
      setAutoSaveLabel('自动保存中…')
      try {
        await saveMyWeeklyReport({ yearWeek: week, nextWeekPlan: myNextWeekPlan, items: myItems })
        const t = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        setAutoSaveLabel(`已自动保存 ${t}`)
      } catch {
        setAutoSaveLabel('自动保存失败')
      }
    }, 2000)
    return () => clearTimeout(autoSaveTimer.current)
  }, [myItems, myNextWeekPlan]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-save for manager editing a member's report
  useEffect(() => {
    if (!isManager || selectedEmail === currentEmail) return
    if (Date.now() - lastLoadTime.current < 1000) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(async () => {
      setAutoSaveLabel('自动保存中…')
      try {
        await saveWeeklyReportForMember({ email: selectedEmail, yearWeek: week, nextWeekPlan: editingNextWeekPlan, items: editingItems })
        setAllReports(prev => ({ ...prev, [selectedEmail]: { items: editingItems, nextWeekPlan: editingNextWeekPlan } }))
        const t = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        setAutoSaveLabel(`已自动保存 ${t}`)
      } catch {
        setAutoSaveLabel('自动保存失败')
      }
    }, 2000)
    return () => clearTimeout(autoSaveTimer.current)
  }, [editingItems, editingNextWeekPlan]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    setSaving(true)
    setSaveMsg(null)
    try {
      await saveMyWeeklyReport({ yearWeek: week, nextWeekPlan: myNextWeekPlan, items: myItems })
      setSaveMsg({ type: 'ok', text: '已保存' })
      setTimeout(() => setSaveMsg(null), 4000)
    } catch {
      setSaveMsg({ type: 'err', text: '保存失败，请重试' })
      setTimeout(() => setSaveMsg(null), 4000)
    } finally {
      setSaving(false)
    }
  }

  const handleManagerSave = async () => {
    setSaving(true)
    setSaveMsg(null)
    try {
      await saveWeeklyReportForMember({
        email: selectedEmail, yearWeek: week,
        nextWeekPlan: editingNextWeekPlan, items: editingItems,
      })
      setAllReports(prev => ({
        ...prev,
        [selectedEmail]: { items: editingItems, nextWeekPlan: editingNextWeekPlan },
      }))
      setSaveMsg({ type: 'ok', text: '已保存' })
      setTimeout(() => setSaveMsg(null), 4000)
    } catch {
      setSaveMsg({ type: 'err', text: '保存失败，请重试' })
      setTimeout(() => setSaveMsg(null), 4000)
    } finally {
      setSaving(false)
    }
  }

  const handleGenerateSummary = async () => {
    setSummaryLoading(true)
    setSummaryMsg(null)
    try {
      const data = await generateWeeklyReportSummary(week)
      setSummary(data.summary || '')
      setSummaryTime(data.generated_at || '')
      setSummaryMsg({ type: 'ok', text: 'AI 汇总已生成' })
      setTimeout(() => setSummaryMsg(null), 4000)
    } catch {
      setSummaryMsg({ type: 'err', text: '生成失败，请检查 LLM 配置' })
    } finally {
      setSummaryLoading(false)
    }
  }

  const updateMyItem = (flatIdx, field, value) => {
    setMyItems(prev => prev.map((it, i) => i === flatIdx ? { ...it, [field]: value } : it))
  }

  const updateEditingItem = (flatIdx, field, value) => {
    setEditingItems(prev => prev.map((it, i) => i === flatIdx ? { ...it, [field]: value } : it))
  }

  const addRow = (category, setter) => {
    setter(prev => {
      const next = [...prev]
      let insertAfter = -1
      for (let i = 0; i < next.length; i++) {
        if (next[i].category === category) insertAfter = i
      }
      next.splice(insertAfter + 1, 0, { category, content: '', currentProgress: '', completionTime: '', status: '' })
      return next
    })
  }

  const removeRow = (flatIdx, setter) => {
    setter(prev => prev.filter((_, i) => i !== flatIdx))
  }

  const renameCategory = (oldName, newName, setter) => {
    setter(prev => prev.map(it => it.category === oldName ? { ...it, category: newName } : it))
  }

  const deleteCategory = (category, setter) => {
    setter(prev => prev.filter(it => it.category !== category))
  }

  const pinCategoryToTop = (category, setter) => {
    setter(prev => {
      const pinned = prev.filter(it => it.category === category)
      const rest = prev.filter(it => it.category !== category)
      return [...pinned, ...rest]
    })
  }

  const addCategory = (setter) => {
    setter(prev => [...prev, { category: '新分类', content: '', currentProgress: '', completionTime: '', status: '' }])
  }

  const openImportModal = async () => {
    setImportModal({ open: true, loading: true, problems: [], selected: new Set() })
    try {
      const data = await getWeeklyReportProblems(week, selectedEmail)
      const selected = new Set(data.map((_, i) => i))
      setImportModal({ open: true, loading: false, problems: data, selected })
    } catch {
      setImportModal({ open: true, loading: false, problems: [], selected: new Set() })
    }
  }

  const closeImportModal = () => setImportModal({ open: false, loading: false, problems: [], selected: new Set() })

  const toggleImportSelect = (idx) => {
    setImportModal(prev => {
      const next = new Set(prev.selected)
      next.has(idx) ? next.delete(idx) : next.add(idx)
      return { ...prev, selected: next }
    })
  }

  const toggleImportAll = () => {
    setImportModal(prev => {
      const allSelected = prev.selected.size === prev.problems.length
      return { ...prev, selected: allSelected ? new Set() : new Set(prev.problems.map((_, i) => i)) }
    })
  }

  const confirmImport = () => {
    const { problems, selected } = importModal
    const newRows = problems
      .filter((_, i) => selected.has(i))
      .map(p => ({
        category: 'jira/SS问题排查',
        content: [p.no, p.ticket_nos, p.projects, p.title].filter(Boolean).join(' '),
        currentProgress: '',
        completionTime: '',
        status: p.statusLabel || '',
      }))
    if (newRows.length === 0) { closeImportModal(); return }
    activeItemSetter(prev => {
      const next = [...prev]
      const isEmptyRow = r => !r.content && !r.currentProgress && !r.completionTime && !r.status
      const indices = next.map((r, i) => r.category === 'jira/SS问题排查' ? i : -1).filter(i => i >= 0)
      const allEmpty = indices.length > 0 && indices.every(i => isEmptyRow(next[i]))
      if (allEmpty) {
        // Replace all empty placeholder rows with imported rows
        const first = indices[0]
        next.splice(first, indices.length, ...newRows)
      } else {
        // Append after last existing row of this category
        const insertAfter = indices[indices.length - 1] ?? -1
        next.splice(insertAfter + 1, 0, ...newRows)
      }
      return next
    })
    closeImportModal()
  }

  const isOwn = selectedEmail === currentEmail
  const canEdit = isOwn || isManager
  const selectedName = getMemberName(selectedEmail, selectedEmail)
  const displayItems = (isManager && !isOwn) ? editingItems : isOwn ? myItems : (allReports[selectedEmail]?.items || buildReportItems(selectedEmail))
  const displayNextWeekPlan = (isManager && !isOwn) ? editingNextWeekPlan : isOwn ? myNextWeekPlan : (allReports[selectedEmail]?.nextWeekPlan || '')
  const hasSubmitted = !isOwn && Boolean(allReports[selectedEmail])
  const groups = buildGrouped(displayItems)

  const activeItemSetter = (isManager && !isOwn) ? setEditingItems : setMyItems
  const activeUpdateItem = (isManager && !isOwn) ? updateEditingItem : updateMyItem
  const activeNextWeekPlanSetter = (isManager && !isOwn) ? setEditingNextWeekPlan : setMyNextWeekPlan

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '0 4px' }}>

      {/* 周选择器 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <label style={{ fontWeight: 600, color: '#374151', whiteSpace: 'nowrap' }}>选择周：</label>
        <input
          type="week"
          value={week}
          onChange={e => { if (e.target.value) setWeek(e.target.value) }}
          style={{ padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 14, color: '#374151', background: '#fff' }}
        />
        <span style={{ fontSize: 13, color: '#6b7280' }}>{week}</span>
        {loading && <span style={{ fontSize: 13, color: '#9ca3af' }}>加载中…</span>}
      </div>

      {/* AI 汇总（仅管理员可见，置顶） */}
      {isManager && (
        <section style={{ marginBottom: 28 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: '#1f2937', marginBottom: 10, borderBottom: '2px solid #e5e7eb', paddingBottom: 6 }}>
            AI 汇总
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <button onClick={handleGenerateSummary} disabled={summaryLoading} className="btn-primary">
              {summaryLoading ? 'AI 生成中…' : '生成 AI 汇总'}
            </button>
            {summaryTime && <span style={{ fontSize: 12, color: '#9ca3af' }}>上次生成：{summaryTime}</span>}
            {summaryMsg && (
              <span style={{ fontSize: 13, color: summaryMsg.type === 'ok' ? '#16a34a' : '#dc2626' }}>
                {summaryMsg.type === 'ok' ? '✓ ' : '✗ '}{summaryMsg.text}
              </span>
            )}
          </div>
          {summary
            ? <div style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, fontSize: 14, color: '#374151', whiteSpace: 'pre-wrap', lineHeight: 1.8 }}>{summary}</div>
            : <p style={{ color: '#9ca3af', fontSize: 14, margin: 0 }}>暂无汇总，点击「生成 AI 汇总」生成本周团队周报摘要</p>
          }
        </section>
      )}

      {/* 成员选择 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 24 }}>
        {([
            ...WEEKLY_REPORT_MEMBERS.filter(m => m.email === currentEmail),
            ...WEEKLY_REPORT_MEMBERS.filter(m => m.email !== currentEmail),
          ]
        ).map(m => {
          const isSelected = selectedEmail === m.email
          const submitted = isManager
            ? Boolean(allReports[m.email])
            : (m.email === currentEmail || Boolean(allReports[m.email]))
          return (
            <button
              key={m.email}
              onClick={() => setSelectedEmail(m.email)}
              style={{
                padding: '5px 16px', borderRadius: 20, fontSize: 13, cursor: 'pointer',
                border: isSelected ? '2px solid #4f46e5' : '1px solid #d1d5db',
                background: isSelected ? '#eef2ff' : (submitted ? '#f0fdf4' : '#fff'),
                color: isSelected ? '#4338ca' : '#374151',
                fontWeight: isSelected ? 600 : 400,
              }}
            >
              {m.name}
              {submitted && !isSelected && (
                <span style={{ marginLeft: 4, fontSize: 10, color: '#16a34a' }}>✓</span>
              )}
            </button>
          )
        })}
      </div>

      {/* 成员 + 周 标题行 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700, color: '#1f2937', margin: 0 }}>
          {selectedName} — {week}
          {!hasSubmitted && !isOwn && (
            <span style={{ marginLeft: 8, fontSize: 12, color: '#9ca3af', fontWeight: 400 }}>（本周暂未提交）</span>
          )}
        </h3>
        {canEdit && (
          <>
            <button onClick={(isManager && !isOwn) ? handleManagerSave : handleSave} disabled={saving} className="btn-primary">
              {saving ? '保存中…' : '保存周报'}
            </button>
            {saveMsg && (
              <span style={{ fontSize: 13, color: saveMsg.type === 'ok' ? '#16a34a' : '#dc2626' }}>
                {saveMsg.type === 'ok' ? '✓ ' : '✗ '}{saveMsg.text}
              </span>
            )}
            {!saveMsg && autoSaveLabel && (
              <span style={{ fontSize: 12, color: autoSaveLabel.includes('失败') ? '#dc2626' : '#9ca3af' }}>
                {autoSaveLabel}
              </span>
            )}
          </>
        )}
      </div>

      {/* 分类卡片列表 */}
      <>
          {groups.map((group, groupIdx) => {
            const accent = ACCENT_COLORS[groupIdx % ACCENT_COLORS.length]
            return (
              <div
                key={group.category}
                style={{
                  background: '#fff', borderRadius: 8, marginBottom: 12,
                  boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
                  borderLeft: `3px solid ${accent}`,
                  overflow: 'hidden',
                }}
              >
                {/* 分类标题 */}
                <div style={{
                  padding: '6px 12px 6px 16px',
                  background: '#f9fafb',
                  borderBottom: '1px solid #f0f0f0',
                  display: 'flex', alignItems: 'center', gap: 8,
                }}>
                  {canEdit ? (
                    <input
                      key={group.category}
                      defaultValue={group.category}
                      onBlur={e => {
                        const v = e.target.value.trim()
                        if (v && v !== group.category) renameCategory(group.category, v, activeItemSetter)
                        else e.target.value = group.category
                      }}
                      style={{
                        fontWeight: 700, fontSize: 14, color: accent,
                        border: '1px solid transparent', borderRadius: 4,
                        background: 'transparent', outline: 'none', padding: '1px 6px',
                        fontFamily: 'inherit', flex: 1, minWidth: 0,
                        transition: 'border-color 0.15s, background 0.15s',
                      }}
                      onFocus={e => { e.target.style.borderColor = `${accent}80`; e.target.style.background = '#fff' }}
                      onBlurCapture={e => { e.target.style.borderColor = 'transparent'; e.target.style.background = 'transparent' }}
                    />
                  ) : (
                    <span style={{ fontWeight: 700, fontSize: 14, color: accent, flex: 1 }}>{group.category}</span>
                  )}
                  {canEdit && groupIdx > 0 && (
                    <button
                      onClick={() => pinCategoryToTop(group.category, activeItemSetter)}
                      title="置顶此分类"
                      style={{
                        fontSize: 11, padding: '2px 8px', borderRadius: 4, cursor: 'pointer',
                        border: '1px solid #a5b4fc', background: '#eef2ff',
                        color: '#4338ca', flexShrink: 0,
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#4f46e5'; e.currentTarget.style.color = '#fff'; e.currentTarget.style.borderColor = '#4f46e5' }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#eef2ff'; e.currentTarget.style.color = '#4338ca'; e.currentTarget.style.borderColor = '#a5b4fc' }}
                    >↑ 置顶</button>
                  )}
                  {canEdit && group.category === 'jira/SS问题排查' && (
                    <button
                      onClick={openImportModal}
                      title="从数据库导入本周问题"
                      style={{
                        fontSize: 11, padding: '2px 8px', borderRadius: 4, cursor: 'pointer',
                        border: '1px solid #a5b4fc', background: '#eef2ff',
                        color: '#4338ca', flexShrink: 0,
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#4f46e5'; e.currentTarget.style.color = '#fff'; e.currentTarget.style.borderColor = '#4f46e5' }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#eef2ff'; e.currentTarget.style.color = '#4338ca'; e.currentTarget.style.borderColor = '#a5b4fc' }}
                    >↓ 导入本周问题</button>
                  )}
                </div>

                {/* 列标题 */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr 88px 88px 28px',
                  borderBottom: '1px solid #f0f0f0',
                  background: '#fafafa',
                }}>
                  {['本周工作内容', '当前阶段进展', '完成时间', '状态'].map((label, i) => (
                    <div key={label} style={{
                      fontSize: 11, color: '#9ca3af', fontWeight: 600,
                      padding: '4px 10px',
                      borderRight: i < 3 ? '1px solid #f0f0f0' : 'none',
                      textAlign: i >= 2 ? 'center' : 'left',
                    }}>{label}</div>
                  ))}
                  <div />
                </div>

                {/* 数据行 */}
                {group.rows.map((row, rowIdx) => (
                  <div
                    key={rowIdx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr 88px 88px 28px',
                      borderBottom: rowIdx < group.rows.length - 1 ? '1px solid #f5f5f5' : 'none',
                      alignItems: 'stretch',
                      background: rowIdx % 2 === 1 ? '#fafcff' : '#fff',
                    }}
                  >
                    {/* 本周工作内容 */}
                    <div style={{ padding: '2px 6px', borderRight: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column' }}>
                      {canEdit
                        ? <AutoTextarea
                            value={row.content}
                            placeholder="本周工作内容…"
                            onChange={e => activeUpdateItem(row.flatIdx, 'content', e.target.value)}
                            style={{ ...fieldBase, minHeight: 32 }}
                          />
                        : <div style={{ fontSize: 13, color: '#374151', whiteSpace: 'pre-wrap', lineHeight: 1.6, padding: '2px 0', minHeight: 20 }}>{row.content}</div>
                      }
                    </div>
                    {/* 当前阶段进展 */}
                    <div style={{ padding: '2px 6px', borderRight: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column' }}>
                      {canEdit
                        ? <AutoTextarea
                            value={row.currentProgress}
                            placeholder="当前阶段进展…"
                            onChange={e => activeUpdateItem(row.flatIdx, 'currentProgress', e.target.value)}
                            style={{ ...fieldBase, minHeight: 32 }}
                          />
                        : <div style={{ fontSize: 13, color: '#374151', whiteSpace: 'pre-wrap', lineHeight: 1.6, padding: '2px 0', minHeight: 20 }}>{row.currentProgress}</div>
                      }
                    </div>
                    {/* 完成时间 */}
                    <div style={{ padding: '2px 6px', borderRight: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column' }}>
                      {canEdit
                        ? <input
                            type="text"
                            value={row.completionTime}
                            placeholder="如 5/30"
                            onChange={e => activeUpdateItem(row.flatIdx, 'completionTime', e.target.value)}
                            style={{ ...fieldBase, textAlign: 'center', flex: 1 }}
                          />
                        : <div style={{ fontSize: 13, color: '#6b7280', textAlign: 'center', width: '100%', padding: '2px 0' }}>{row.completionTime}</div>
                      }
                    </div>
                    {/* 状态 */}
                    <div style={{ padding: '2px 6px', borderRight: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column' }}>
                      {canEdit
                        ? <input
                            type="text"
                            value={row.status}
                            placeholder="状态"
                            onChange={e => activeUpdateItem(row.flatIdx, 'status', e.target.value)}
                            style={{ ...fieldBase, textAlign: 'center', flex: 1 }}
                          />
                        : <div style={{ fontSize: 13, color: '#6b7280', textAlign: 'center', width: '100%', padding: '2px 0' }}>{row.status}</div>
                      }
                    </div>
                    {/* 删除按钮 */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {canEdit && group.rows.length > 1 && (
                        <button
                          onClick={() => setConfirmDialog({ message: '确定删除此行？', onConfirm: () => removeRow(row.flatIdx, activeItemSetter) })}
                          title="删除此行"
                          style={{
                            fontSize: 15, fontWeight: 700, lineHeight: 1, width: 24, height: 24,
                            border: '1px solid #fca5a5', background: '#fef2f2',
                            color: '#ef4444', cursor: 'pointer', borderRadius: 4,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            flexShrink: 0,
                          }}
                          onMouseEnter={e => { e.currentTarget.style.background = '#dc2626'; e.currentTarget.style.color = '#fff'; e.currentTarget.style.borderColor = '#dc2626' }}
                          onMouseLeave={e => { e.currentTarget.style.background = '#fef2f2'; e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.borderColor = '#fca5a5' }}
                        >×</button>
                      )}
                    </div>
                  </div>
                ))}

                {/* 添加行按钮 */}
                {canEdit && (
                  <div style={{ padding: '8px 12px', borderTop: '1px solid #f0f0f0', background: '#fafafa' }}>
                    <button
                      onClick={() => addRow(group.category, activeItemSetter)}
                      style={{
                        fontSize: 12, padding: '3px 12px',
                        border: `1px dashed ${accent}80`, borderRadius: 4,
                        background: 'transparent', color: accent, cursor: 'pointer',
                      }}
                    >+ 添加行</button>
                  </div>
                )}
              </div>
            )
          })}

          {/* 新增分类 */}
          {canEdit && (
            <div style={{ marginBottom: 12 }}>
              <button
                onClick={() => addCategory(activeItemSetter)}
                style={{
                  fontSize: 13, padding: '5px 16px',
                  border: '1px dashed #9ca3af', borderRadius: 6,
                  background: 'transparent', color: '#6b7280', cursor: 'pointer',
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = '#4f46e5'; e.currentTarget.style.color = '#4f46e5' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = '#9ca3af'; e.currentTarget.style.color = '#6b7280' }}
              >+ 新增分类</button>
            </div>
          )}

          {/* 下周工作计划卡片 */}
          <div style={{
            background: '#fff', borderRadius: 8, marginBottom: 28,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
            borderLeft: '3px solid #f59e0b',
            overflow: 'hidden',
          }}>
            <div style={{ padding: '9px 16px', background: '#fffbeb', borderBottom: '1px solid #fef3c7' }}>
              <span style={{ fontWeight: 700, fontSize: 14, color: '#b45309' }}>下周工作计划</span>
            </div>
            <div style={{ padding: '10px 12px' }}>
              {canEdit
                ? <AutoTextarea
                    value={displayNextWeekPlan}
                    placeholder="填写下周工作计划…"
                    onChange={e => activeNextWeekPlanSetter(e.target.value)}
                    style={{ ...fieldBase, minHeight: 80 }}
                  />
                : <div style={{ fontSize: 13, color: '#374151', whiteSpace: 'pre-wrap', lineHeight: 1.8, minHeight: 40, padding: '2px 0' }}>
                    {displayNextWeekPlan || <span style={{ color: '#d1d5db' }}>暂无</span>}
                  </div>
              }
            </div>
          </div>
        </>

      {/* 删除二次确认弹窗 */}
      {confirmDialog && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000,
        }} onClick={() => setConfirmDialog(null)}>
          <div style={{
            background: '#fff', borderRadius: 10, padding: '28px 32px', minWidth: 300, maxWidth: 420,
            boxShadow: '0 8px 32px rgba(0,0,0,0.18)', textAlign: 'center',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, color: '#1f2937', marginBottom: 24, lineHeight: 1.6 }}>
              {confirmDialog.message}
            </div>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
              <button
                onClick={() => setConfirmDialog(null)}
                style={{ padding: '7px 22px', borderRadius: 6, border: '1px solid #d1d5db', background: '#f9fafb', color: '#374151', fontSize: 14, cursor: 'pointer' }}
              >取消</button>
              <button
                onClick={() => { confirmDialog.onConfirm(); setConfirmDialog(null) }}
                style={{ padding: '7px 22px', borderRadius: 6, border: 'none', background: '#ef4444', color: '#fff', fontSize: 14, cursor: 'pointer' }}
              >确认删除</button>
            </div>
          </div>
        </div>
      )}

      {/* 导入本周问题弹窗 */}
      {importModal.open && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
        }} onClick={closeImportModal}>
          <div style={{
            background: '#fff', borderRadius: 10, width: 680, maxWidth: '95vw',
            maxHeight: '80vh', display: 'flex', flexDirection: 'column',
            boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
          }} onClick={e => e.stopPropagation()}>
            {/* 标题栏 */}
            <div style={{ padding: '14px 20px', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontWeight: 700, fontSize: 15, color: '#1f2937', flex: 1 }}>
                导入本周问题 — {getMemberName(selectedEmail, selectedEmail)}（{week}）
              </span>
              <button onClick={closeImportModal} style={{ fontSize: 18, lineHeight: 1, border: 'none', background: 'none', color: '#9ca3af', cursor: 'pointer', padding: '0 4px' }}>×</button>
            </div>

            {/* 内容区 */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
              {importModal.loading ? (
                <div style={{ textAlign: 'center', color: '#9ca3af', padding: '40px 0', fontSize: 14 }}>加载中…</div>
              ) : importModal.problems.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#9ca3af', padding: '40px 0', fontSize: 14 }}>本周暂无处理中的问题单</div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <button onClick={toggleImportAll} style={{
                      fontSize: 12, padding: '3px 10px', borderRadius: 4, cursor: 'pointer',
                      border: '1px solid #d1d5db', background: '#f9fafb', color: '#374151',
                    }}>
                      {importModal.selected.size === importModal.problems.length ? '取消全选' : '全选'}
                    </button>
                    <span style={{ fontSize: 12, color: '#9ca3af' }}>已选 {importModal.selected.size} / {importModal.problems.length} 条</span>
                  </div>
                  {importModal.problems.map((p, i) => {
                    const checked = importModal.selected.has(i)
                    const statusColors = { '已完成': '#16a34a', '待排查': '#d97706', '研发处理中': '#2563eb', '产品处理中': '#7c3aed', '解决实施中': '#0891b2' }
                    const statusColor = statusColors[p.statusLabel] || '#6b7280'
                    return (
                      <div key={i} onClick={() => toggleImportSelect(i)} style={{
                        display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 10px',
                        borderRadius: 6, cursor: 'pointer', marginBottom: 4,
                        background: checked ? '#f0f4ff' : '#fafafa',
                        border: `1px solid ${checked ? '#c7d2fe' : '#f0f0f0'}`,
                      }}>
                        <input type="checkbox" checked={checked} onChange={() => toggleImportSelect(i)}
                          onClick={e => e.stopPropagation()}
                          style={{ marginTop: 3, flexShrink: 0, cursor: 'pointer' }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 2 }}>
                            <span style={{ fontSize: 12, fontWeight: 600, color: '#4f46e5', fontFamily: 'monospace' }}>{p.no}</span>
                            {p.jira_no && <span style={{ fontSize: 11, color: '#6b7280', background: '#f3f4f6', padding: '0 5px', borderRadius: 3 }}>{p.jira_no}</span>}
                            <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 10, background: statusColor + '18', color: statusColor, fontWeight: 600 }}>{p.statusLabel}</span>
                          </div>
                          <div style={{ fontSize: 12, color: '#374151', lineHeight: 1.5 }}>{p.title}</div>
                          {p.projects && <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 1 }}>{p.projects}</div>}
                          {p.ticket_nos && <div style={{ fontSize: 11, color: '#6b7280', marginTop: 1 }}>工单：{p.ticket_nos}</div>}
                          {p.operations && <div style={{ fontSize: 11, color: '#0891b2', marginTop: 1 }}>操作：{p.operations}</div>}
                        </div>
                      </div>
                    )
                  })}
                </>
              )}
            </div>

            {/* 底部按钮 */}
            <div style={{ padding: '12px 20px', borderTop: '1px solid #e5e7eb', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button onClick={closeImportModal} style={{ padding: '6px 16px', borderRadius: 6, border: '1px solid #d1d5db', background: '#fff', color: '#374151', fontSize: 13, cursor: 'pointer' }}>取消</button>
              <button onClick={confirmImport} disabled={importModal.loading || importModal.selected.size === 0} className="btn-primary" style={{ padding: '6px 18px' }}>
                写入周报（{importModal.selected.size} 条）
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
