import { useState, useEffect } from 'react'
import { getSkill, updateSkill, getSkillDeltaProjects, getSaClientSkills, updateSaClientSkills, getSkillTicketId } from '../api'
import { ticketUrl } from '../utils/colors'

const SA_CLIENTS = ['纵腾', '希音', '联合利华', '万邑通', 'Coupang', 'Inditex', 'Tesco', 'LPP', 'IKEA', 'UPS', 'Walmart']

export default function SkillManager() {
  // ── Skill editor state ──────────────────────────────────────────────────
  const [skillOpen, setSkillOpen] = useState(false)
  const [content, setContent] = useState('')
  const [original, setOriginal] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)

  // ── Project delta state ─────────────────────────────────────────────────
  const [deltaProjects, setDeltaProjects] = useState([])
  const [deltaLoading, setDeltaLoading] = useState(true)
  const [expandedProject, setExpandedProject] = useState(null)
  const [projectSearch, setProjectSearch] = useState('')
  const [openSections, setOpenSections] = useState({})

  // ── SA client skill state ───────────────────────────────────────────────
  const [saSkills, setSaSkills] = useState({})
  const [saOriginal, setSaOriginal] = useState({})
  const [saLoading, setSaLoading] = useState(true)
  const [saExpanded, setSaExpanded] = useState(null)
  const [saSaving, setSaSaving] = useState(null)
  const [saMsg, setSaMsg] = useState({})

  useEffect(() => {
    getSkill()
      .then(d => { setContent(d.content); setOriginal(d.content) })
      .catch(() => setMsg({ type: 'err', text: '加载失败' }))
      .finally(() => setLoading(false))

    getSkillDeltaProjects()
      .then(data => setDeltaProjects(data || []))
      .catch(() => {})
      .finally(() => setDeltaLoading(false))

    getSaClientSkills()
      .then(d => { setSaSkills(d.clients || {}); setSaOriginal(d.clients || {}) })
      .catch(() => {})
      .finally(() => setSaLoading(false))
  }, [])

  const handleSave = async () => {
    setSaving(true)
    setMsg(null)
    try {
      await updateSkill(content)
      setOriginal(content)
      setMsg({ type: 'ok', text: '已更新，下次分析生效' })
    } catch {
      setMsg({ type: 'err', text: '更新失败，请重试' })
    } finally {
      setSaving(false)
    }
  }

  const handleExport = () => {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'skill_v2.md'
    a.click()
  }

  const dirty = content !== original

  const handleSaClientSave = async (clientName) => {
    setSaSaving(clientName)
    setSaMsg(m => ({ ...m, [clientName]: null }))
    try {
      const updated = { ...saSkills }
      await updateSaClientSkills(updated)
      setSaOriginal(updated)
      setSaMsg(m => ({ ...m, [clientName]: { type: 'ok', text: '已保存，工单分析调用后生效' } }))
    } catch {
      setSaMsg(m => ({ ...m, [clientName]: { type: 'err', text: '保存失败，请重试' } }))
    } finally {
      setSaSaving(null)
    }
  }

  const filteredProjects = projectSearch.trim()
    ? deltaProjects.filter(p => p.projectName?.toLowerCase().includes(projectSearch.toLowerCase()))
    : deltaProjects

  const toggleSection = (proj, section) => {
    const key = `${proj}|${section}`
    setOpenSections(s => ({ ...s, [key]: !s[key] }))
  }

  return (
    <div className="skill-manager">
      {/* ── Section 1: 基础 Skill ── */}
      <div className="skill-section-card">
        <div
          className="skill-section-header"
          onClick={() => setSkillOpen(o => !o)}
        >
          <span className="skill-section-toggle">{skillOpen ? '▼' : '▶'}</span>
          <span className="skill-section-title">项目通用提示词</span>
          <span className="skill-section-hint">点击{skillOpen ? '收起' : '展开'}编辑</span>
        </div>
        {skillOpen && (
          <div className="skill-editor-body">
            <div className="skill-toolbar">
              <div className="skill-meta">
                <span className="skill-char-count">{content.length.toLocaleString()} 字符</span>
                {dirty && <span className="skill-dirty-badge">未保存</span>}
              </div>
              <div className="skill-actions">
                <button className="btn-outline btn-sm" onClick={handleExport}>导出 .md</button>
                <button
                  className="btn-primary btn-sm"
                  onClick={handleSave}
                  disabled={saving || !dirty}
                >
                  {saving ? '更新中…' : '更新'}
                </button>
              </div>
            </div>
            {msg && <div className={`skill-msg skill-msg-${msg.type}`}>{msg.text}</div>}
            {loading
              ? <div className="skill-loading">加载中…</div>
              : <textarea
                  className="skill-editor"
                  value={content}
                  onChange={e => { setContent(e.target.value); setMsg(null) }}
                  spellCheck={false}
                />
            }
          </div>
        )}
      </div>

      {/* ── Section 2: SA大客户专属提示词 ── */}
      <div className="skill-section-card" style={{ marginTop: 16 }}>
        <div className="skill-section-header" style={{ cursor: 'default' }}>
          <span className="skill-section-title">SA客户提示词</span>
          <span className="skill-section-hint" style={{ marginLeft: 'auto' }}>
            {SA_CLIENTS.length} 个SA客户
          </span>
        </div>
        <div style={{ padding: '8px 16px 12px' }}>
          {saLoading && <div style={{ color: '#aaa', fontSize: 13 }}>加载中…</div>}
          {!saLoading && SA_CLIENTS.map(clientName => {
            const val = saSkills[clientName] ?? ''
            const origVal = saOriginal[clientName] ?? ''
            const isDirty = val !== origVal
            const isOpen = saExpanded === clientName
            const msg = saMsg[clientName]
            const charCount = val.length
            return (
              <div key={clientName} style={{ borderBottom: '1px solid #f0f0f0', marginBottom: 2 }}>
                <div
                  className="delta-project-header"
                  onClick={() => setSaExpanded(isOpen ? null : clientName)}
                >
                  <span className="delta-project-toggle">{isOpen ? '▼' : '▶'}</span>
                  <span className="delta-project-name">{clientName}</span>
                  {charCount > 0 && !isOpen && (
                    <span className="delta-project-count">{charCount.toLocaleString()} 字符</span>
                  )}
                  {isDirty && <span className="skill-dirty-badge" style={{ marginLeft: 8 }}>未保存</span>}
                </div>
                {isOpen && (
                  <div style={{ padding: '8px 0 12px 16px' }}>
                    <div className="skill-toolbar" style={{ marginBottom: 6 }}>
                      <span className="skill-char-count">{charCount.toLocaleString()} 字符</span>
                      <button
                        className="btn-primary btn-sm"
                        onClick={() => handleSaClientSave(clientName)}
                        disabled={saSaving === clientName || !isDirty}
                      >
                        {saSaving === clientName ? '保存中…' : '保存'}
                      </button>
                    </div>
                    {msg && <div className={`skill-msg skill-msg-${msg.type}`} style={{ marginBottom: 6 }}>{msg.text}</div>}
                    <textarea
                      className="skill-editor"
                      style={{ minHeight: 160, width: '100%', boxSizing: 'border-box' }}
                      value={val}
                      placeholder={`填写 ${clientName} 的专属分析提示词…`}
                      onChange={e => {
                        setSaSkills(s => ({ ...s, [clientName]: e.target.value }))
                        setSaMsg(m => ({ ...m, [clientName]: null }))
                      }}
                      spellCheck={false}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Section 3: 项目新增知识 ── */}
      <div className="skill-section-card" style={{ marginTop: 16 }}>
        <div className="skill-section-header" style={{ cursor: 'default' }}>
          <span className="skill-section-title">项目新增知识</span>
          <span className="skill-section-hint" style={{ marginLeft: 'auto' }}>
            {deltaProjects.length} 个项目
          </span>
        </div>
        <div style={{ padding: '12px 16px' }}>
          <input
            className="lookup-input"
            style={{ width: '100%', boxSizing: 'border-box', marginBottom: 12 }}
            placeholder="搜索项目名称..."
            value={projectSearch}
            onChange={e => setProjectSearch(e.target.value)}
          />
          {deltaLoading && <div style={{ color: '#aaa', fontSize: 13 }}>加载中…</div>}
          {!deltaLoading && filteredProjects.length === 0 && (
            <div style={{ color: '#aaa', fontSize: 13 }}>
              {deltaProjects.length === 0 ? '暂无数据，运行增量/全量分析后将自动收集' : '无匹配项目'}
            </div>
          )}
          {filteredProjects.map(p => {
            const delta = p.delta || {}
            const termCount = (delta.new_term_mappings || []).length
            const sceneCount = (delta.new_scenarios || []).length
            const sysCount = (delta.new_system_relations || []).length
            const corrCount = (delta.classification_corrections || []).length
            const totalCount = termCount + sceneCount + sysCount + corrCount
            const isOpen = expandedProject === p.projectName

            return (
              <div key={p.projectName} className="delta-project-item">
                <div
                  className="delta-project-header"
                  onClick={() => setExpandedProject(isOpen ? null : p.projectName)}
                >
                  <span className="delta-project-toggle">{isOpen ? '▼' : '▶'}</span>
                  <span className="delta-project-name">{p.projectName}</span>
                  <span className="delta-project-count">{totalCount} 条</span>
                  {p.updatedAt && <span className="delta-project-time">{p.updatedAt}</span>}
                </div>
                {isOpen && (
                  <div className="delta-project-body">
                    <DeltaSection
                      title={`新口语术语映射（${termCount} 条）`}
                      open={!!openSections[`${p.projectName}|terms`]}
                      onToggle={() => toggleSection(p.projectName, 'terms')}
                      items={delta.new_term_mappings || []}
                      renderItem={item => (
                        <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                          <strong>{item.colloquial}</strong> → {item.standard}
                          {item.source_ticket && <span style={{ color: '#999', marginLeft: 6 }}>来源：<a style={{ color: '#1976d2', cursor: 'pointer' }} onClick={async e => { e.preventDefault(); try { const d = await getSkillTicketId(item.source_ticket); window.open(ticketUrl(d.ticketId), '_blank'); } catch {} }}>{item.source_ticket}</a></span>}
                        </div>
                      )}
                    />
                    <DeltaSection
                      title={`新场景（${sceneCount} 条）`}
                      open={!!openSections[`${p.projectName}|scenarios`]}
                      onToggle={() => toggleSection(p.projectName, 'scenarios')}
                      items={delta.new_scenarios || []}
                      renderItem={item => (
                        <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                          <strong>[{item.product_line}] {item.scenario}</strong>：{item.description}
                          {item.source_ticket && <span style={{ color: '#999', marginLeft: 6 }}>来源：<a style={{ color: '#1976d2', cursor: 'pointer' }} onClick={async e => { e.preventDefault(); try { const d = await getSkillTicketId(item.source_ticket); window.open(ticketUrl(d.ticketId), '_blank'); } catch {} }}>{item.source_ticket}</a></span>}
                        </div>
                      )}
                    />
                    <DeltaSection
                      title={`新系统关系（${sysCount} 条）`}
                      open={!!openSections[`${p.projectName}|sysrel`]}
                      onToggle={() => toggleSection(p.projectName, 'sysrel')}
                      items={delta.new_system_relations || []}
                      renderItem={item => (
                        <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                          <strong>{item.system}</strong>：{item.relation}
                          {item.source_ticket && <span style={{ color: '#999', marginLeft: 6 }}>来源：<a style={{ color: '#1976d2', cursor: 'pointer' }} onClick={async e => { e.preventDefault(); try { const d = await getSkillTicketId(item.source_ticket); window.open(ticketUrl(d.ticketId), '_blank'); } catch {} }}>{item.source_ticket}</a></span>}
                        </div>
                      )}
                    />
                    <DeltaSection
                      title={`分类修正建议（${corrCount} 条）`}
                      open={!!openSections[`${p.projectName}|corrections`]}
                      onToggle={() => toggleSection(p.projectName, 'corrections')}
                      items={delta.classification_corrections || []}
                      renderItem={item => (
                        <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                          <strong>{item.pattern}</strong> → {item.suggested_rule}
                          <span style={{ color: '#888', marginLeft: 6 }}>（{item.reason}）</span>
                        </div>
                      )}
                    />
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

function DeltaSection({ title, open, onToggle, items, renderItem }) {
  return (
    <div style={{ borderBottom: '1px solid #f0f0f0', paddingBottom: 6, marginBottom: 6 }}>
      <div
        onClick={onToggle}
        style={{ cursor: 'pointer', fontSize: 13, fontWeight: 500, padding: '5px 0', display: 'flex', alignItems: 'center', gap: 6 }}
      >
        <span style={{ fontSize: 11, color: '#aaa' }}>{open ? '▼' : '▶'}</span>
        {title}
      </div>
      {open && (
        items.length === 0
          ? <div style={{ color: '#aaa', fontSize: 12, paddingLeft: 16 }}>无新发现</div>
          : <div style={{ paddingLeft: 16 }}>
              {items.map((item, i) => (
                <div key={i} style={{ padding: '3px 0', borderBottom: '1px dashed #f5f5f5' }}>
                  {renderItem(item)}
                </div>
              ))}
            </div>
      )}
    </div>
  )
}
