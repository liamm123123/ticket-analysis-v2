import { useState, useRef, useEffect, useCallback } from 'react'
import api from '../api'

// ── Design tokens ──────────────────────────────────────────────────────────
const C = {
  blue1: '#0969DA', blue5: '#EFFAFF',
  success1: '#00B44B', success5: '#E8FFEC',
  error1: '#F24141', error5: '#FFEEEB',
  warning1: '#FF7F08', warning5: '#FFF5E5',
  text1: '#020617', text2: '#59636E', text3: '#7F8994', text4: '#A8B1B8',
  icon2: '#7F8994', icon3: '#B9C0C7',
  line2: '#D5D9DE', line3: '#E1E6EB',
  fill2: '#EFF2F5', fill3: '#F0F6FC', fill4: '#F7F8FA', fill5: '#FFFFFF',
  mask5: 'rgba(0,0,0,0.50)',
  shadow4: '0px 10px 20px rgba(0,0,0,0.10)',
}

// ── Chart palette for group headers (§9.9) ────────────────────────────────
const GROUPS = [
  {
    label: '基础信息', color: '#6590F2', bg: '#EEF3FE',
    cols: [
      { label: '文件名',     render: r => <span style={{ fontWeight: 500, color: C.text1 }}>{r.filename}</span>, csv: r => r.filename ?? '' },
      { label: '项目',       render: r => r.projectCode ?? '—', csv: r => r.projectCode ?? '' },
      { label: '主机名',     render: r => r.hostname ?? '—', csv: r => r.hostname ?? '' },
      { label: '角色',       render: r => <RoleBadge role={r.role} />, csv: r => r.role ?? '' },
      { label: 'IP地址',     render: r => r.detail?.ip_addresses ?? '—', csv: r => r.detail?.ip_addresses ?? '' },
      { label: '操作系统',   render: r => r.detail?.os_version ?? '—', csv: r => r.detail?.os_version ?? '' },
      { label: '内核版本',   render: r => r.detail?.kernel_version ?? '—', csv: r => r.detail?.kernel_version ?? '' },
      { label: 'CPU型号',    render: r => r.detail?.cpu_model ?? '—', csv: r => r.detail?.cpu_model ?? '' },
      { label: '逻辑CPU数',  render: r => r.detail?.logical_cpu_count ?? '—', csv: r => r.detail?.logical_cpu_count ?? '' },
      { label: '总内存GB',   render: r => r.totalMemoryGb ?? '—', csv: r => r.totalMemoryGb ?? '' },
      { label: '服务器品牌', render: r => r.detail?.server_brand ?? '—', csv: r => r.detail?.server_brand ?? '' },
      { label: '服务器型号', render: r => r.detail?.server_model ?? '—', csv: r => r.detail?.server_model ?? '' },
      { label: '序列号',     render: r => r.detail?.serial_number ?? '—', csv: r => r.detail?.serial_number ?? '' },
      { label: '巡检时间',   render: r => r.snapshotTime ?? '—', csv: r => r.snapshotTime ?? '' },
      { label: '运行天数',   render: r => r.uptimeDays ?? '—', csv: r => r.uptimeDays ?? '' },
      { label: '上次启动',   render: r => r.lastBoot ?? '—', csv: r => r.lastBoot ?? '' },
      { label: 'Swap已用GB', render: r => r.detail?.swap_used_gb ?? '—', csv: r => r.detail?.swap_used_gb ?? '' },
      { label: 'Swap总量GB', render: r => r.detail?.swap_total_gb ?? '—', csv: r => r.detail?.swap_total_gb ?? '' },
    ],
  },
  {
    label: '资源使用', color: '#2FC25B', bg: '#EAF9EE',
    cols: [
      { label: '磁盘%',       render: r => <PctBadge val={r.diskUsagePct}   warn={80} err={90} />, csv: r => r.diskUsagePct ?? '' },
      { label: '内存%',       render: r => <PctBadge val={r.memoryUsagePct} warn={75} err={90} />, csv: r => r.memoryUsagePct ?? '' },
      { label: 'CPU空闲%',    render: r => r.cpuIdlePct != null ? `${r.cpuIdlePct}%` : '—', csv: r => r.cpuIdlePct ?? '' },
      { label: '负载1/5/15m', render: r => [r.load1m,r.load5m,r.load15m].every(v=>v==null)?'—':`${r.load1m}/${r.load5m}/${r.load15m}`, csv: r => [r.load1m,r.load5m,r.load15m].every(v=>v==null)?'':`${r.load1m}/${r.load5m}/${r.load15m}` },
    ],
  },
  {
    label: '软件版本', color: '#8D73C5', bg: '#F3EFFC',
    cols: [
      { label: 'JDK',   render: r => swVerFull(r, 'jdk'),   csv: r => swVerFullText(r, 'jdk') },
      { label: 'MySQL', render: r => swVerFull(r, 'mysql'), csv: r => swVerFullText(r, 'mysql') },
      { label: 'Redis', render: r => swVerFull(r, 'redis'), csv: r => swVerFullText(r, 'redis') },
      { label: 'Nginx', render: r => swVerFull(r, 'nginx'), csv: r => swVerFullText(r, 'nginx') },
    ],
  },
  {
    label: '服务版本', color: '#4C9898', bg: '#EBF5F5',
    cols: [
      { label: 'API Tag',    render: r => svcTag(r, 'tomcat-api'),    csv: r => svcTagText(r, 'tomcat-api') },
      { label: 'API Branch', render: r => svcBranch(r, 'tomcat-api'), csv: r => svcBranchText(r, 'tomcat-api') },
      { label: 'WMS Tag',    render: r => svcTag(r, 'tomcat-wms'),    csv: r => svcTagText(r, 'tomcat-wms') },
      { label: 'WMS Branch', render: r => svcBranch(r, 'tomcat-wms'), csv: r => svcBranchText(r, 'tomcat-wms') },
      { label: 'RMS Tag',    render: r => svcTag(r, 'tomcat-rms'),    csv: r => svcTagText(r, 'tomcat-rms') },
      { label: 'RMS Branch', render: r => svcBranch(r, 'tomcat-rms'), csv: r => svcBranchText(r, 'tomcat-rms') },
      { label: 'EMS Tag',    render: r => svcTag(r, 'tomcat-ems'),    csv: r => svcTagText(r, 'tomcat-ems') },
      { label: 'EMS Branch', render: r => svcBranch(r, 'tomcat-ems'), csv: r => svcBranchText(r, 'tomcat-ems') },
    ],
  },
  {
    label: '进程内存', color: '#F2A15D', bg: '#FEF4EB',
    cols: [
      { label: '进程数', render: r => r.detail?.processMetrics?.length || '—', csv: r => r.detail?.processMetrics?.length ?? '' },
      { label: '进程明细', multiline: true,
        render: r => {
          const procs = r.detail?.processMetrics || []
          if (!procs.length) return <span style={{ color: C.text4, fontSize: 12 }}>—</span>
          return (
            <div style={{ fontSize: 12, lineHeight: 1.7 }}>
              {procs.map((p, i) => (
                <div key={i} style={{ color: p.has_warning ? C.warning1 : C.text2, whiteSpace: 'nowrap' }}>
                  <span style={{ color: C.text1, fontWeight: 500 }}>{p.process_name}</span>
                  {'  '}Xms={p.xms_gb}G Xmx={p.xmx_gb}G RSS={p.actual_rss_gb}G
                  {p.has_warning ? <StatusTag level="warning" text="超限" /> : <StatusTag level="ok" text="正常" />}
                </div>
              ))}
            </div>
          )
        },
        csv: r => (r.detail?.processMetrics || []).map(p => `${p.process_name}: Xms=${p.xms_gb}G Xmx=${p.xmx_gb}G RSS=${p.actual_rss_gb}G ${p.has_warning ? '超限' : '正常'}`).join('\n'),
      },
    ],
  },
  {
    label: '大文件/大表', color: '#E26262', bg: '#FDEDED',
    cols: [
      { label: '文件数', render: r => r.detail?.largeFiles?.length || '—', csv: r => r.detail?.largeFiles?.length ?? '' },
      { label: '文件明细', multiline: true,
        render: r => {
          const files = r.detail?.largeFiles || []
          if (!files.length) return <span style={{ color: C.text4, fontSize: 12 }}>—</span>
          return (
            <div style={{ fontSize: 12, lineHeight: 1.7 }}>
              {files.map((f, i) => (
                <div key={i} style={{ whiteSpace: 'nowrap', color: C.text2 }}>
                  <span style={{ color: C.error1, fontWeight: 500, marginRight: 6 }}>{f.size_gb}GB</span>
                  <span style={{ color: C.text3, fontFamily: 'monospace', fontSize: 11 }}>{f.file_path}</span>
                </div>
              ))}
            </div>
          )
        },
        csv: r => (r.detail?.largeFiles || []).map(f => `${f.size_gb}GB  ${f.file_path}`).join('\n'),
      },
    ],
  },
  {
    label: 'MySQL', color: '#EEBE45', bg: '#FDF8E7',
    cols: [
      { label: 'MySQL实际内存GB', render: r => r.detail?.mysqlConfig?.[0]?.actual_rss_gb ?? '—', csv: r => r.detail?.mysqlConfig?.[0]?.actual_rss_gb ?? '' },
      { label: 'buffer运行时GB',  render: r => r.detail?.mysqlConfig?.[0]?.buffer_pool_runtime_gb ?? '—', csv: r => r.detail?.mysqlConfig?.[0]?.buffer_pool_runtime_gb ?? '' },
      { label: 'buffer配置GB',    render: r => r.detail?.mysqlConfig?.[0]?.buffer_pool_config_gb ?? '—', csv: r => r.detail?.mysqlConfig?.[0]?.buffer_pool_config_gb ?? '' },
      { label: 'buffer%',         render: r => { const p=r.detail?.mysqlConfig?.[0]?.buffer_pool_pct; return p!=null?<span style={{color:p<25?C.warning1:C.success1,fontWeight:500}}>{p.toFixed(1)}%</span>:'—' }, csv: r => { const p=r.detail?.mysqlConfig?.[0]?.buffer_pool_pct; return p!=null?`${p.toFixed(1)}%`:'' } },
      { label: '配置一致',        render: r => { const c=r.detail?.mysqlConfig?.[0]; if(!c)return'—'; return c.config_match?<StatusTag level="ok" text="一致"/>:<StatusTag level="error" text="不一致"/> }, csv: r => { const c=r.detail?.mysqlConfig?.[0]; if(!c)return''; return c.config_match?'一致':'不一致' } },
      { label: 'relay-bin数',     render: r => { const n=r.detail?.mysqlReplication?.[0]?.relay_bin_count; return n==null?'—':n>10?<StatusTag level="error" text={`${n} 超限`}/>:n }, csv: r => { const n=r.detail?.mysqlReplication?.[0]?.relay_bin_count; return n==null?'':String(n) } },
      { label: '主从状态',        render: r => { const s=r.detail?.mysqlReplication?.[0]?.status; if(!s)return'—'; if(s==='normal')return<StatusTag level="ok" text="正常"/>; if(s==='not_applicable')return<span style={{color:C.text4,fontSize:12}}>N/A</span>; return<StatusTag level="error" text="异常"/> }, csv: r => { const s=r.detail?.mysqlReplication?.[0]?.status; if(!s)return''; if(s==='normal')return'正常'; if(s==='not_applicable')return'N/A'; return'异常' } },
      { label: '主从详情',        render: r => <span style={{fontSize:12,color:C.text2}}>{r.detail?.mysqlReplication?.[0]?.status_detail ?? '—'}</span>, csv: r => r.detail?.mysqlReplication?.[0]?.status_detail ?? '' },
    ],
  },
  {
    label: 'Redis', color: '#EB7BA9', bg: '#FDF0F5',
    cols: [
      { label: '密码',     render: r => { const s=r.detail?.redisStatus?.[0]; if(!s)return'—'; return s.password_set?<StatusTag level="ok" text="已设"/>:<span style={{color:C.text3,fontSize:12}}>未设</span> }, csv: r => { const s=r.detail?.redisStatus?.[0]; if(!s)return''; return s.password_set?'已设':'未设' } },
      { label: '主从状态', render: r => { const s=r.detail?.redisStatus?.[0]?.master_slave_status; if(!s)return'—'; return s==='normal'?<StatusTag level="ok" text="正常"/>:<StatusTag level="error" text="异常"/> }, csv: r => { const s=r.detail?.redisStatus?.[0]?.master_slave_status; if(!s)return''; return s==='normal'?'正常':'异常' } },
      { label: 'Redis详情', render: r => <span style={{fontSize:12,color:C.text2}}>{r.detail?.redisStatus?.[0]?.status_detail ?? '—'}</span>, csv: r => r.detail?.redisStatus?.[0]?.status_detail ?? '' },
    ],
  },
  {
    label: '告警', color: '#61708F', bg: '#F0F2F6',
    cols: [
      { label: '告警数', render: r => r.warningCount > 0
          ? <span style={{color:C.warning1,fontWeight:600,fontSize:13}}>{r.warningCount}</span>
          : <span style={{color:C.success1,fontSize:13}}>0</span>,
        csv: r => String(r.warningCount ?? 0),
      },
      { label: '告警明细', multiline: true,
        render: r => {
          const ws = r.detail?.warnings || []
          if (!ws.length) return <span style={{color:C.success1,fontSize:12}}>无告警</span>
          return (
            <div style={{ fontSize: 12, lineHeight: 1.7 }}>
              {ws.map((w, i) => (
                <div key={i} style={{ whiteSpace: 'nowrap', color: w.warning_level==='error' ? C.error1 : C.warning1 }}>
                  <span style={{ fontWeight: 500 }}>[{w.warning_level}]</span> {w.check_type}：{w.message}
                </div>
              ))}
            </div>
          )
        },
        csv: r => (r.detail?.warnings || []).map(w => `[${w.warning_level}] ${w.check_type}：${w.message}`).join('\n'),
      },
    ],
  },
]

const SUB_TABS = [
  { key: 'server',      label: '服务器信息' },
  { key: 'software',    label: '软件版本' },
  { key: 'services',    label: '服务版本' },
  { key: 'processes',   label: '进程内存' },
  { key: 'largeFiles',  label: '大文件' },
  { key: 'mysqlConfig', label: 'MySQL配置' },
  { key: 'replication', label: '主从状态' },
  { key: 'redis',       label: 'Redis' },
  { key: 'warnings',    label: '告警' },
]

// ── Normalise rows ─────────────────────────────────────────────────────────
function fromApi(s) {
  return {
    snapshotId: s.snapshot_id, filename: s.log_filename, status: 'ok',
    projectCode: s.project_code, hostname: s.hostname, role: s.role,
    snapshotTime: s.snapshot_time, diskUsagePct: s.disk_usage_pct,
    memoryUsagePct: s.memory_usage_pct, cpuIdlePct: s.cpu_idle_pct,
    load1m: s.load_1m, load5m: s.load_5m, load15m: s.load_15m,
    uptimeDays: s.uptime_days, lastBoot: s.last_boot,
    totalMemoryGb: s.total_memory_gb,
    warningCount: Number(s.warning_count ?? 0), detail: null,
  }
}

function fromUpload(r) {
  const d = r.detail || {}
  return {
    snapshotId: r.snapshotId, filename: r.filename, status: r.status,
    projectCode: d.project_code, hostname: d.hostname, role: d.role,
    snapshotTime: d.snapshot_time, diskUsagePct: d.disk_usage_pct,
    memoryUsagePct: d.memory_usage_pct, cpuIdlePct: d.cpu_idle_pct,
    load1m: d.load_1m, load5m: d.load_5m, load15m: d.load_15m,
    uptimeDays: d.uptime_days, lastBoot: d.last_boot,
    totalMemoryGb: d.total_memory_gb,
    warningCount: r.warningCount ?? 0, detail: r.detail ?? null,
    error: r.error, existingSnapshotTime: r.existingSnapshotTime,
    existingHostname: r.existingHostname,
  }
}

// ── Main component ─────────────────────────────────────────────────────────
export default function InfraUpload() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [viewMode, setViewMode] = useState('summary')
  const [selectedId, setSelectedId] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [flatLoading, setFlatLoading] = useState(false)
  const [subTab, setSubTab] = useState('server')
  const [duplicates, setDuplicates] = useState([])
  const [pendingFiles, setPendingFiles] = useState(null)
  const fileInputRef = useRef(null)
  const detailRef = useRef(null)

  useEffect(() => {
    api.get('/infra/snapshots').then(res => {
      setRows(res.data.map(fromApi))
    }).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const loadDetail = useCallback(async (snapshotId) => {
    const idx = rows.findIndex(r => r.snapshotId === snapshotId)
    if (idx === -1 || rows[idx].detail !== null) return
    setDetailLoading(true)
    try {
      const res = await api.get(`/infra/snapshot/${snapshotId}`)
      setRows(prev => prev.map(r => r.snapshotId === snapshotId ? { ...r, detail: res.data } : r))
    } finally {
      setDetailLoading(false)
    }
  }, [rows])

  async function loadAllDetails() {
    const missing = rows.filter(r => r.detail === null)
    if (missing.length === 0) return
    setFlatLoading(true)
    try {
      await Promise.all(missing.map(async ({ snapshotId }) => {
        const res = await api.get(`/infra/snapshot/${snapshotId}`)
        setRows(prev => prev.map(r => r.snapshotId === snapshotId ? { ...r, detail: res.data } : r))
      }))
    } finally {
      setFlatLoading(false)
    }
  }

  function selectRow(snapshotId) {
    setSelectedId(snapshotId)
    setSubTab('server')
    loadDetail(snapshotId)
    setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  async function doUpload(fileList, force = false) {
    if (!fileList || fileList.length === 0) return
    setUploading(true)
    const formData = new FormData()
    for (const f of fileList) formData.append('files', f)
    try {
      const res = await api.post(`/infra/upload?force=${force}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }, timeout: 30000,
      })
      const uploaded = res.data.map(fromUpload)
      const dups = uploaded.filter(r => r.status === 'duplicate')
      if (dups.length > 0 && !force) { setDuplicates(dups); setPendingFiles(fileList) }
      const okRows = uploaded.filter(r => r.status === 'ok')
      setRows(prev => {
        const filenames = new Set(okRows.map(r => r.filename))
        return [...okRows, ...prev.filter(r => !filenames.has(r.filename))]
      })
    } catch (e) { console.error(e) }
    finally { setUploading(false) }
  }

  function handleFiles(fileList) { doUpload(fileList, false) }
  function onDrop(e) { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }

  function confirmOverwrite() {
    if (!pendingFiles) return
    const dupNames = new Set(duplicates.map(d => d.filename))
    const filtered = Array.from(pendingFiles).filter(f => dupNames.has(f.name))
    const dt = new DataTransfer()
    filtered.forEach(f => dt.items.add(f))
    setDuplicates([]); setPendingFiles(null)
    doUpload(dt.files, true)
  }

  const selectedRow = rows.find(r => r.snapshotId === selectedId)
  const detail = selectedRow?.detail || {}
  const warningTotal = rows.reduce((s, r) => s + r.warningCount, 0)

  return (
    <div style={{ padding: '0 4px' }}>

      {/* ── Duplicate modal (§4.6.3 MessageBox) ── */}
      {duplicates.length > 0 && (
        <div style={{ position: 'fixed', inset: 0, background: C.mask5, zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: C.fill5, borderRadius: 6, width: 420, boxShadow: C.shadow4, overflow: 'hidden' }}>
            {/* header */}
            <div style={{ height: 54, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px', borderBottom: `1px solid ${C.line3}` }}>
              <span style={{ fontSize: 16, fontWeight: 500, color: C.text1 }}>检测到重复文件</span>
              <button onClick={() => { setDuplicates([]); setPendingFiles(null) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.icon2, padding: 4, borderRadius: 4, display: 'flex' }}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinecap="butt" strokeLinejoin="round">
                  <line x1="2" y1="2" x2="14" y2="14"/><line x1="14" y1="2" x2="2" y2="14"/>
                </svg>
              </button>
            </div>
            {/* content */}
            <div style={{ padding: '16px 24px' }}>
              <p style={{ color: C.text2, fontSize: 14, margin: '0 0 12px' }}>以下文件已有解析记录，是否覆盖？</p>
              <div style={{ background: C.fill4, borderRadius: 6, padding: '8px 12px' }}>
                {duplicates.map(d => (
                  <div key={d.filename} style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '4px 0', borderBottom: `1px solid ${C.line3}`, ':last-child': { borderBottom: 'none' } }}>
                    <span style={{ fontWeight: 500, color: C.text1, fontSize: 13 }}>{d.filename}</span>
                    <span style={{ color: C.text3, fontSize: 12 }}>{d.existingHostname} · {d.existingSnapshotTime}</span>
                  </div>
                ))}
              </div>
            </div>
            {/* footer */}
            <div style={{ height: 54, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, padding: '0 24px', borderTop: `1px solid ${C.line3}` }}>
              <button onClick={() => { setDuplicates([]); setPendingFiles(null) }}
                style={{ height: 32, padding: '0 16px', borderRadius: 6, border: `1px solid ${C.line2}`, background: C.fill5, color: C.text2, fontSize: 14, cursor: 'pointer' }}>
                跳过
              </button>
              <button onClick={confirmOverwrite}
                style={{ height: 32, padding: '0 16px', borderRadius: 6, border: 'none', background: C.blue1, color: '#fff', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
                覆盖重新解析
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Upload zone (§4.3.9) ── */}
      <div className="section">
        <div className="section-title">上传巡检日志</div>
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          style={{
            border: `2px dashed ${dragging ? C.blue1 : C.line2}`,
            borderRadius: 6, padding: '28px 24px', textAlign: 'center',
            background: dragging ? C.blue5 : C.fill4, cursor: 'pointer',
            transition: 'border-color .15s, background .15s',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <svg width="24" height="24" viewBox="0 0 16 16" fill="none" stroke={dragging ? C.blue1 : C.icon3} strokeWidth="1.33" strokeLinecap="butt" strokeLinejoin="round">
              <line x1="8" y1="11" x2="8" y2="2"/><polyline points="4.5,5.5 8,2 11.5,5.5"/>
              <line x1="2" y1="14" x2="14" y2="14"/>
            </svg>
            {uploading ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.blue1 }}>
                <Spinner />
                <span style={{ fontSize: 14, fontWeight: 500 }}>解析中，请稍候...</span>
              </div>
            ) : (
              <>
                <span style={{ fontSize: 14, fontWeight: 500, color: C.text2 }}>点击或拖拽上传 .log 巡检文件</span>
                <span style={{ fontSize: 12, color: C.text4 }}>支持同时上传多个文件，app 与 db 可一起上传</span>
              </>
            )}
          </div>
        </div>
        <input ref={fileInputRef} type="file" multiple accept=".log" style={{ display: 'none' }} onChange={e => handleFiles(e.target.files)} />
      </div>

      {/* ── Results ── */}
      {(loading || rows.length > 0) && (
        <div className="section">
          {/* section header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="section-title" style={{ margin: 0 }}>解析记录</span>
              {rows.length > 0 && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <Chip label={`${rows.length} 台服务器`} color={C.blue1} bg={C.blue5} />
                  {warningTotal > 0 && <Chip label={`${warningTotal} 条告警`} color={C.warning1} bg={C.warning5} />}
                </div>
              )}
            </div>
            {/* view controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {viewMode === 'flat' && flatLoading && (
                <span style={{ fontSize: 12, color: C.blue1, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Spinner size={12} /> 加载详情中…
                </span>
              )}
              {viewMode === 'flat' && !flatLoading && rows.length > 0 && (
                <button
                  onClick={() => exportExcel(rows)}
                  style={{
                    height: 30, padding: '0 14px', fontSize: 13, cursor: 'pointer',
                    border: `1px solid ${C.line2}`, borderRadius: 6,
                    background: C.fill5, color: C.text2,
                  }}
                >↓ 导出 Excel</button>
              )}
              <div style={{ display: 'flex', border: `1px solid ${C.line3}`, borderRadius: 6, overflow: 'hidden' }}>
                {[['summary', '摘要 + 详情'], ['flat', '全展开大表']].map(([m, label], i) => (
                  <button key={m}
                    onClick={() => { setViewMode(m); if (m === 'flat') { setSelectedId(null); loadAllDetails() } }}
                    style={{
                      height: 30, padding: '0 14px', fontSize: 13, border: 'none', cursor: 'pointer',
                      borderLeft: i ? `1px solid ${C.line3}` : 'none',
                      background: viewMode === m ? C.blue1 : C.fill5,
                      color: viewMode === m ? '#fff' : C.text2,
                      fontWeight: viewMode === m ? 500 : 400,
                      transition: 'background .15s, color .15s',
                    }}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '16px 0', color: C.text3, fontSize: 14 }}>
              <Spinner /> 加载中...
            </div>
          )}

          {/* View A: summary table */}
          {!loading && viewMode === 'summary' && (
            <>
              <div style={{ overflowX: 'auto', border: `1px solid ${C.line3}`, borderRadius: 6 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                  <thead>
                    <tr style={{ background: C.fill4 }}>
                      {['文件名','项目代号','主机名','角色','巡检时间','磁盘%','内存%','CPU空闲%','负载 1/5/15m','运行天数','总内存GB','告警'].map(h => (
                        <th key={h} style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 500, fontSize: 14, color: C.text1, borderBottom: `1px solid ${C.line3}`, whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const isSelected = r.snapshotId === selectedId
                      return (
                        <tr key={r.snapshotId}
                          onClick={() => selectRow(r.snapshotId)}
                          style={{
                            cursor: 'pointer',
                            background: isSelected ? C.blue5 : i % 2 === 0 ? C.fill5 : C.fill5,
                            borderBottom: `1px solid ${C.line3}`,
                            outline: isSelected ? `2px solid ${C.blue1}` : 'none',
                            outlineOffset: -1,
                            transition: 'background .1s',
                          }}
                          onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = C.fill3 }}
                          onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = C.fill5 }}
                        >
                          <td style={{ padding: '10px 12px', fontWeight: 500, color: C.text1, whiteSpace: 'nowrap' }}>{r.filename}</td>
                          <td style={{ padding: '10px 12px', color: C.text2 }}>{r.projectCode ?? '—'}</td>
                          <td style={{ padding: '10px 12px', color: C.text1 }}>{r.hostname ?? '—'}</td>
                          <td style={{ padding: '10px 12px' }}><RoleBadge role={r.role} /></td>
                          <td style={{ padding: '10px 12px', color: C.text2, whiteSpace: 'nowrap' }}>{r.snapshotTime ?? '—'}</td>
                          <td style={{ padding: '10px 12px' }}><PctBadge val={r.diskUsagePct}   warn={80} err={90} /></td>
                          <td style={{ padding: '10px 12px' }}><PctBadge val={r.memoryUsagePct} warn={75} err={90} /></td>
                          <td style={{ padding: '10px 12px', color: C.text2 }}>{r.cpuIdlePct != null ? `${r.cpuIdlePct}%` : '—'}</td>
                          <td style={{ padding: '10px 12px', color: C.text2, whiteSpace: 'nowrap' }}>
                            {[r.load1m,r.load5m,r.load15m].every(v=>v==null)?'—':`${r.load1m}/${r.load5m}/${r.load15m}`}
                          </td>
                          <td style={{ padding: '10px 12px', color: C.text2 }}>{r.uptimeDays ?? '—'}</td>
                          <td style={{ padding: '10px 12px', color: C.text2 }}>{r.totalMemoryGb ?? '—'}</td>
                          <td style={{ padding: '10px 12px' }}>
                            {r.warningCount > 0
                              ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.warning1, fontWeight: 500, fontSize: 13 }}>
                                  <WarnIcon size={14} /> {r.warningCount}
                                </span>
                              : <span style={{ color: C.success1, fontSize: 13 }}>
                                  <CheckIcon size={14} />
                                </span>
                            }
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 6, fontSize: 12, color: C.text4 }}>点击某行展开详情 ↓</div>
            </>
          )}

          {/* View B: flat wide table */}
          {!loading && viewMode === 'flat' && (
            <div style={{ overflowX: 'auto', border: `1px solid ${C.line3}`, borderRadius: 6 }}>
              <table style={{ borderCollapse: 'collapse', minWidth: 'max-content', fontSize: 13 }}>
                <thead>
                  <tr>
                    {GROUPS.map(g => (
                      <th key={g.label} colSpan={g.cols.length} style={{
                        background: g.bg, color: g.color, fontWeight: 600, fontSize: 12,
                        borderBottom: `2px solid ${g.color}`, textAlign: 'center',
                        padding: '6px 12px', whiteSpace: 'nowrap',
                        borderRight: `1px solid ${C.line3}`,
                      }}>{g.label}</th>
                    ))}
                  </tr>
                  <tr style={{ background: C.fill4 }}>
                    {GROUPS.flatMap(g => g.cols.map((c, ci) => (
                      <th key={g.label+c.label} style={{
                        padding: '7px 12px', fontWeight: 500, fontSize: 13, color: C.text2,
                        borderBottom: `1px solid ${C.line3}`, whiteSpace: 'nowrap',
                        borderRight: ci===g.cols.length-1 ? `1px solid ${C.line2}` : `1px solid ${C.line3}`,
                      }}>{c.label}</th>
                    )))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => (
                    <tr key={r.snapshotId}
                      style={{ borderBottom: `1px solid ${C.line3}`, verticalAlign: 'top', background: ri%2===0?C.fill5:C.fill4 }}
                      onMouseEnter={e => e.currentTarget.style.background = C.fill3}
                      onMouseLeave={e => e.currentTarget.style.background = ri%2===0?C.fill5:C.fill4}
                    >
                      {GROUPS.flatMap(g => g.cols.map((c, ci) => (
                        <td key={g.label+c.label} style={{
                          padding: '9px 12px', color: C.text2,
                          whiteSpace: c.multiline ? 'normal' : 'nowrap',
                          verticalAlign: 'top',
                          borderRight: ci===g.cols.length-1 ? `1px solid ${C.line2}` : `1px solid ${C.line3}`,
                        }}>{c.render(r)}</td>
                      )))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── Detail panel ── */}
      {viewMode === 'summary' && selectedRow && (
        <div className="section" ref={detailRef}>
          {/* detail header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 16, fontWeight: 500, color: C.text1 }}>
                  {detail.hostname ?? selectedRow.hostname}
                </span>
                <RoleBadge role={detail.role ?? selectedRow.role} />
                {selectedRow.warningCount > 0 && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: C.warning5, color: C.warning1, fontSize: 12, fontWeight: 500, padding: '2px 8px', borderRadius: 50 }}>
                    <WarnIcon size={12} /> {selectedRow.warningCount} 条告警
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 16, fontSize: 13, color: C.text3 }}>
                <span>项目：{detail.project_code ?? selectedRow.projectCode}</span>
                <span>巡检时间：{detail.snapshot_time ?? selectedRow.snapshotTime}</span>
                {detailLoading && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: C.blue1 }}>
                    <Spinner size={12} /> 加载详情...
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* sub-tabs (§4.5.3 line style) */}
          <div style={{ display: 'flex', borderBottom: `1px solid ${C.line3}`, marginBottom: 16, gap: 0 }}>
            {SUB_TABS.map(t => {
              const active = subTab === t.key
              const warnCount = t.key === 'warnings' ? (detail.warnings?.length ?? 0) : 0
              return (
                <button key={t.key} onClick={() => setSubTab(t.key)} style={{
                  height: 36, padding: '0 14px', border: 'none', cursor: 'pointer',
                  background: 'none', fontSize: 14, color: active ? C.blue1 : C.text2,
                  fontWeight: active ? 500 : 400,
                  borderBottom: `2px solid ${active ? C.blue1 : 'transparent'}`,
                  marginBottom: -1, transition: 'color .15s, border-color .15s',
                  display: 'flex', alignItems: 'center', gap: 5,
                }}>
                  {t.label}
                  {warnCount > 0 && (
                    <span style={{ background: C.warning1, color: '#fff', borderRadius: 8, fontSize: 11, fontWeight: 600, padding: '0 5px', lineHeight: '16px', minWidth: 16, textAlign: 'center' }}>
                      {warnCount}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {subTab === 'server'      && <ServerTable row={detail} fallback={selectedRow} />}
          {subTab === 'software'    && <SimpleTable rows={detail.softwareVersions}  cols={['software_type','version_string']}                     headers={['类型','版本']} />}
          {subTab === 'services'    && <SimpleTable rows={detail.serviceVersions}   cols={['service_name','service_type','git_tag','git_branch']} headers={['服务名','类型','Git Tag','Git Branch']} />}
          {subTab === 'processes'   && <ProcessTable rows={detail.processMetrics} />}
          {subTab === 'largeFiles'  && <SimpleTable rows={detail.largeFiles}        cols={['size_gb','file_path']}                               headers={['大小(GB)','路径']} />}
          {subTab === 'mysqlConfig' && <MysqlConfigTable rows={detail.mysqlConfig} />}
          {subTab === 'replication' && <SimpleTable rows={detail.mysqlReplication}  cols={['relay_bin_count','status','status_detail']}          headers={['relay-bin数量','状态','详情']} />}
          {subTab === 'redis'       && <SimpleTable rows={detail.redisStatus}       cols={['password_set','master_slave_status','status_detail']} headers={['已设密码','主从状态','详情']} />}
          {subTab === 'warnings'    && <WarningsTable rows={detail.warnings} />}
        </div>
      )}
    </div>
  )
}

// ── Shared micro-components ────────────────────────────────────────────────

function RoleBadge({ role }) {
  if (!role) return <span style={{ color: C.text4 }}>—</span>
  const isApp = role === 'app'
  return (
    <span style={{
      display: 'inline-block', padding: '2px 8px', borderRadius: 50,
      fontSize: 12, fontWeight: 500, lineHeight: '18px',
      background: isApp ? C.blue5 : C.warning5,
      color: isApp ? C.blue1 : C.warning1,
    }}>
      {role.toUpperCase()}
    </span>
  )
}

function PctBadge({ val, warn, err }) {
  if (val == null) return <span style={{ color: C.text4 }}>—</span>
  const color = val >= err ? C.error1 : val >= warn ? C.warning1 : C.success1
  return <span style={{ color, fontWeight: 500 }}>{val}%</span>
}

function StatusTag({ level, text }) {
  const styles = {
    ok:      { color: C.success1, bg: C.success5 },
    warning: { color: C.warning1, bg: C.warning5 },
    error:   { color: C.error1,   bg: C.error5 },
  }
  const s = styles[level] || styles.ok
  return (
    <span style={{ display: 'inline-block', padding: '1px 7px', borderRadius: 50, fontSize: 12, fontWeight: 500, background: s.bg, color: s.color }}>
      {text}
    </span>
  )
}

function Chip({ label, color, bg }) {
  return (
    <span style={{ display: 'inline-block', padding: '2px 10px', borderRadius: 50, fontSize: 12, fontWeight: 500, background: bg, color }}>{label}</span>
  )
}

function Spinner({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
      style={{ animation: 'spin 1s linear infinite' }}>
      <style>{`@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>
      <path d="M8 2A6 6 0 1 1 2 8"/>
    </svg>
  )
}

function WarnIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinecap="butt" strokeLinejoin="round">
      <polygon points="8,2 1.5,14 14.5,14"/>
      <line x1="8" y1="6" x2="8" y2="10"/>
      <circle cx="8" cy="12" r="0.75" fill="currentColor" stroke="none"/>
    </svg>
  )
}

function CheckIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinecap="butt" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6.5"/>
      <polyline points="4.5,8 7,10.5 11.5,5.5"/>
    </svg>
  )
}

function swVer(r, type) {
  if (!r.detail) return <span style={{ color: C.line2 }}>—</span>
  const sw = (r.detail.softwareVersions || []).find(s => s.software_type === type)
  if (!sw) return <span style={{ color: C.text4 }}>—</span>
  const m = sw.version_string.match(/[\d]+\.[\d.]+/)
  return <span style={{ color: C.text1 }}>{m ? m[0] : sw.version_string.slice(0, 20)}</span>
}

function swVerFull(r, type) {
  if (!r.detail) return <span style={{ color: C.line2 }}>—</span>
  const sw = (r.detail.softwareVersions || []).find(s => s.software_type === type)
  if (!sw) return <span style={{ color: C.text4 }}>—</span>
  return <span style={{ color: C.text1, fontSize: 12 }}>{sw.version_string}</span>
}

function swVerText(r, type) {
  if (!r.detail) return ''
  const sw = (r.detail.softwareVersions || []).find(s => s.software_type === type)
  if (!sw) return ''
  const m = sw.version_string.match(/[\d]+\.[\d.]+/)
  return m ? m[0] : sw.version_string.slice(0, 20)
}

function swVerFullText(r, type) {
  if (!r.detail) return ''
  const sw = (r.detail.softwareVersions || []).find(s => s.software_type === type)
  return sw?.version_string ?? ''
}

function svcTag(r, name) {
  if (!r.detail) return <span style={{ color: C.line2 }}>—</span>
  const svc = (r.detail.serviceVersions || []).find(s => s.service_name === name)
  if (!svc || !svc.git_tag) return <span style={{ color: C.text4 }}>—</span>
  const parts = svc.git_tag.split('-')
  return <span style={{ color: C.text1, fontFamily: 'monospace', fontSize: 12 }}>{parts.length > 1 ? parts[parts.length - 1] : svc.git_tag}</span>
}

function svcTagText(r, name) {
  if (!r.detail) return ''
  const svc = (r.detail.serviceVersions || []).find(s => s.service_name === name)
  if (!svc || !svc.git_tag) return ''
  const parts = svc.git_tag.split('-')
  return parts.length > 1 ? parts[parts.length - 1] : svc.git_tag
}

function svcBranch(r, name) {
  if (!r.detail) return <span style={{ color: C.line2 }}>—</span>
  const svc = (r.detail.serviceVersions || []).find(s => s.service_name === name)
  if (!svc || !svc.git_branch) return <span style={{ color: C.text4 }}>—</span>
  return <span style={{ color: C.text1, fontFamily: 'monospace', fontSize: 12 }}>{svc.git_branch}</span>
}

function svcBranchText(r, name) {
  if (!r.detail) return ''
  const svc = (r.detail.serviceVersions || []).find(s => s.service_name === name)
  return svc?.git_branch ?? ''
}

function exportExcel(rows) {
  import('xlsx').then(XLSX => {
    const headers = GROUPS.flatMap(g => g.cols.map(c => `${g.label}-${c.label}`))
    const data = rows.map(r => {
      const row = {}
      GROUPS.forEach(g => {
        g.cols.forEach(c => {
          row[`${g.label}-${c.label}`] = c.csv ? c.csv(r) : ''
        })
      })
      return row
    })
    const ws = XLSX.utils.json_to_sheet(data, { header: headers })
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '巡检总览')
    XLSX.writeFile(wb, `巡检报告_${new Date().toISOString().slice(0, 10)}.xlsx`)
  })
}

// ── Table sub-components ───────────────────────────────────────────────────

const thStyle = { padding: '8px 12px', textAlign: 'left', fontWeight: 500, fontSize: 14, color: C.text1, background: C.fill4, borderBottom: `1px solid ${C.line3}`, whiteSpace: 'nowrap' }
const tdStyle = { padding: '9px 12px', color: C.text2, fontSize: 14, borderBottom: `1px solid ${C.line3}` }
const labelStyle = { padding: '9px 12px', width: 200, fontWeight: 500, color: C.text3, fontSize: 14, borderBottom: `1px solid ${C.line3}`, whiteSpace: 'nowrap' }

function ServerTable({ row, fallback }) {
  const r = Object.keys(row).length > 2 ? row : {}
  const f = fallback || {}
  const fields = [
    ['项目代号', r.project_code ?? f.projectCode],
    ['主机名', r.hostname ?? f.hostname],
    ['角色', r.role ?? f.role],
    ['操作系统', r.os_version],
    ['内核版本', r.kernel_version],
    ['CPU型号', r.cpu_model],
    ['逻辑CPU数', r.logical_cpu_count],
    ['总内存(GB)', r.total_memory_gb ?? f.totalMemoryGb],
    ['服务器品牌', r.server_brand],
    ['服务器型号', r.server_model],
    ['序列号', r.serial_number],
    ['IP地址', r.ip_addresses],
    ['巡检时间', r.snapshot_time ?? f.snapshotTime],
    ['磁盘使用率%', r.disk_usage_pct ?? f.diskUsagePct],
    ['内存使用率%', r.memory_usage_pct ?? f.memoryUsagePct],
    ['CPU空闲%', r.cpu_idle_pct ?? f.cpuIdlePct],
    ['负载 1m/5m/15m', r.load_1m != null ? `${r.load_1m} / ${r.load_5m} / ${r.load_15m}` : f.load1m != null ? `${f.load1m} / ${f.load5m} / ${f.load15m}` : '—'],
    ['持续运行天数', r.uptime_days ?? f.uptimeDays],
    ['上次启动', r.last_boot ?? f.lastBoot],
    ['Swap已用(GB)', r.swap_used_gb],
    ['Swap总量(GB)', r.swap_total_gb],
  ]
  return (
    <div style={{ overflowX: 'auto', border: `1px solid ${C.line3}`, borderRadius: 6 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          {fields.map(([label, val]) => (
            <tr key={label}>
              <td style={labelStyle}>{label}</td>
              <td style={tdStyle}>{String(val ?? '—')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SimpleTable({ rows, cols, headers }) {
  if (!rows || rows.length === 0) return <EmptyState message="暂无数据" />
  return (
    <div style={{ overflowX: 'auto', border: `1px solid ${C.line3}`, borderRadius: 6 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>{headers.map(h => <th key={h} style={thStyle}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}
              onMouseEnter={e => e.currentTarget.style.background = C.fill3}
              onMouseLeave={e => e.currentTarget.style.background = ''}>
              {cols.map(c => <td key={c} style={tdStyle}>{String(r[c] ?? '—')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ProcessTable({ rows }) {
  if (!rows || rows.length === 0) return <EmptyState message="暂无进程数据（DB 服务器无 Tomcat 进程）" />
  return (
    <div style={{ overflowX: 'auto', border: `1px solid ${C.line3}`, borderRadius: 6 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {['进程名','Xms(GB)','Xmx(GB)','实际RSS(GB)','状态'].map(h => <th key={h} style={thStyle}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={{ background: r.has_warning ? C.warning5 : '' }}
              onMouseEnter={e => e.currentTarget.style.background = r.has_warning ? C.warning5 : C.fill3}
              onMouseLeave={e => e.currentTarget.style.background = r.has_warning ? C.warning5 : ''}>
              <td style={{ ...tdStyle, fontWeight: 500, color: C.text1 }}>{r.process_name}</td>
              <td style={tdStyle}>{r.xms_gb}</td>
              <td style={tdStyle}>{r.xmx_gb}</td>
              <td style={{ ...tdStyle, fontWeight: 500 }}>{r.actual_rss_gb}</td>
              <td style={tdStyle}>
                {r.has_warning
                  ? <StatusTag level="warning" text="超Xmx 1.5倍" />
                  : <StatusTag level="ok" text="正常" />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MysqlConfigTable({ rows }) {
  if (!rows || rows.length === 0) return <EmptyState message="暂无MySQL配置数据" />
  const r = rows[0]
  const fields = [
    ['MySQL实际占用内存(GB)', r.actual_rss_gb],
    ['buffer_pool 生效值(GB)', r.buffer_pool_runtime_gb],
    ['buffer_pool 配置值(GB)', r.buffer_pool_config_gb],
    ['服务器总内存(GB)', r.total_memory_gb],
    ['buffer_pool 占比(%)', r.buffer_pool_pct != null ? `${r.buffer_pool_pct.toFixed(1)}%` : '—'],
    ['配置文件一致', r.config_match ? '是' : '否'],
    ['有告警', r.has_warning ? '是' : '否'],
  ]
  return (
    <div style={{ overflowX: 'auto', border: `1px solid ${C.line3}`, borderRadius: 6 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          {fields.map(([label, val]) => (
            <tr key={label}
              onMouseEnter={e => e.currentTarget.style.background = C.fill3}
              onMouseLeave={e => e.currentTarget.style.background = ''}>
              <td style={labelStyle}>{label}</td>
              <td style={tdStyle}>{String(val ?? '—')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function WarningsTable({ rows }) {
  if (!rows || rows.length === 0) return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '20px 0', color: C.success1, fontSize: 14 }}>
      <CheckIcon size={16} /> 无告警，运行正常
    </div>
  )
  return (
    <div style={{ overflowX: 'auto', border: `1px solid ${C.line3}`, borderRadius: 6 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>{['检查项','级别','告警内容'].map(h => <th key={h} style={thStyle}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={{ background: r.warning_level === 'error' ? C.error5 : C.warning5 }}>
              <td style={{ ...tdStyle, color: C.text2, fontWeight: 500 }}>{r.check_type}</td>
              <td style={tdStyle}><StatusTag level={r.warning_level === 'error' ? 'error' : 'warning'} text={r.warning_level} /></td>
              <td style={{ ...tdStyle, color: C.text1 }}>{r.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EmptyState({ message }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '32px 70px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
        <svg width="64" height="64" viewBox="0 0 96 96" fill="none" stroke={C.line2} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <rect x="8" y="14" width="80" height="68" rx="3"/>
          <path d="M8 30h80M22 44h52M22 56h36M22 68h44"/>
        </svg>
        <span style={{ color: C.text4, fontSize: 13 }}>{message}</span>
      </div>
    </div>
  )
}
