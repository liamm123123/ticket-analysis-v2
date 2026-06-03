import axios from 'axios'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL
  || (import.meta.env.DEV ? '/api' : '/ticket-analysis/api')

const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 30000,
})

// 请求拦截：自动附加 JWT Token
api.interceptors.request.use(config => {
  const token = localStorage.getItem('auth_token')
  if (token) config.headers['Authorization'] = `Bearer ${token}`
  return config
})

// 响应拦截：401 时清除 token 并跳转登录；有新 token 时静默续期
api.interceptors.response.use(
  r => {
    const newToken = r.headers['x-new-token']
    if (newToken) localStorage.setItem('auth_token', newToken)
    return r
  },
  err => {
    if (err.response?.status === 401) {
      localStorage.removeItem('auth_token')
      localStorage.removeItem('auth_user')
      window.location.reload()
    }
    return Promise.reject(err)
  }
)

export const authLogin = (email, password) =>
  api.post('/auth/login', { email, password }).then(r => r.data)

export const authRegister = (email, password, name) =>
  api.post('/auth/register', { email, password, name }).then(r => r.data)

export const adminGetUsers = () =>
  api.get('/admin/users').then(r => r.data)

export const adminUpdateRole = (id, role) =>
  api.patch(`/admin/users/${id}/role`, { role }).then(r => r.data)

export const adminDeleteUser = (id) =>
  api.delete(`/admin/users/${id}`).then(r => r.data)

export const getNotification = () =>
  api.get('/auth/notification').then(r => r.data)

export const getTickets = (type, params) =>
  api.get(`/tickets/${type}`, { params }).then(r => r.data)

export const getStats = (type, params) =>
  api.get(`/stats/${type}`, { params }).then(r => r.data)

export const getSubTypeCounts = (type, start, end) =>
  api.get('/stats/sub-type', { params: { type, start, end } }).then(r => r.data)

export const triggerAnalysis = (type, full = false, params = {}) =>
  api.post(`/analyze/${type}${full ? '/full' : ''}`, null, { params }).then(r => r.data)

export const triggerAnalysisByMonth = (type, month) =>
  api.post(`/analyze/${type}/by-month`, null, { params: { month } }).then(r => r.data)

export const retryFailedAnalysis = (type) =>
  api.post(`/analyze/${type}/retry-failed`).then(r => r.data)

export const cancelAnalysis = (type) =>
  api.post(`/analyze/${type}/cancel`).then(r => r.data)

export const getAnalysisStatus = () =>
  api.get('/analyze/status').then(r => r.data)

export const getRules = () =>
  api.get('/rules').then(r => r.data)

export const addRule = (rule) =>
  api.post('/rules', rule).then(r => r.data)

export const updateRule = (id, rule) =>
  api.put(`/rules/${id}`, rule).then(r => r.data)

export const deleteRule = (id) =>
  api.delete(`/rules/${id}`).then(r => r.data)

export const previewImport = (file) => {
  const form = new FormData()
  form.append('file', file)
  return api.post('/rules/import/preview', form).then(r => r.data)
}

export const importRules = (file) => {
  const form = new FormData()
  form.append('file', file)
  return api.post('/rules/import', form).then(r => r.data)
}

export const getPending = (source) =>
  api.get('/pending', { params: source ? { source } : {} }).then(r => r.data)

export const resolvePending = (id, main, sub, addKeywords = false) =>
  api.post(`/pending/${id}/resolve`, { main, sub, addKeywords: String(addKeywords) }).then(r => r.data)

export const createRuleFromPending = (id, main, sub, desc, keywords) =>
  api.post(`/pending/${id}/create-rule`, { main, sub, desc, keywords }).then(r => r.data)

export const deletePending = (id) =>
  api.delete(`/pending/${id}`).then(r => r.data)

export const lookupTicket = (no) =>
  api.get('/tickets/lookup', { params: { no } }).then(r => r.data)

export const startTestAnalysis = () =>
  api.post('/test/start').then(r => r.data)

export const getTestStatus = () =>
  api.get('/test/status').then(r => r.data)

export const getTestResults = () =>
  api.get('/test/results').then(r => r.data)

export const cancelTestAnalysis = () =>
  api.post('/test/cancel').then(r => r.data)

export const getSavedTestResults = () =>
  api.get('/test/saved-results').then(r => r.data)

export const getSavedTestReport = () =>
  api.get('/test/report').then(r => r.data)

export const generateTestReport = () =>
  api.post('/test/report', {}, { timeout: 120000 }).then(r => r.data)

export const getReportProjects = (type = 'all') =>
  api.get('/report/projects', { params: { type } }).then(r => r.data)

export const generateReport = (data) =>
  api.post('/report/generate', data, { timeout: 120000 }).then(r => r.data)

export const getSkill = () =>
  api.get('/skill').then(r => r.data)

export const updateSkill = (content) =>
  api.put('/skill', { content }).then(r => r.data)

export const getSkillDeltaProjects = () =>
  api.get('/skill/delta').then(r => r.data)

export const getSkillTicketId = (no) =>
  api.get('/skill/ticket-id', { params: { no } }).then(r => r.data)

export const getSaClientSkills = () =>
  api.get('/skill/sa-clients').then(r => r.data)

export const updateSaClientSkills = (clients) =>
  api.put('/skill/sa-clients', { clients }).then(r => r.data)

export const getKnowledgeStats = (startDate, endDate) =>
  api.get('/knowledge/stats', { params: { startDate, endDate } }).then(r => r.data)

export const getKnowledgeTrend = (startDate, endDate) =>
  api.get('/knowledge/trend', { params: { startDate, endDate } }).then(r => r.data)

export const getKnowledgeTypeDist = (startDate, endDate) =>
  api.get('/knowledge/type-dist', { params: { startDate, endDate } }).then(r => r.data)

export const getKnowledgeTopViewed = (limit = 10) =>
  api.get('/knowledge/top-viewed', { params: { limit } }).then(r => r.data)

export const getKnowledgeList = (params) =>
  api.get('/knowledge/list', { params }).then(r => r.data)

export const getKnowledgeContent = (id) =>
  api.get(`/knowledge/${id}/content`).then(r => r.data)

export const getKnowledgeStateSourceMatrix = (startDate, endDate) =>
  api.get('/knowledge/state-source-matrix', { params: { startDate, endDate } }).then(r => r.data)

export const getKnowledgeProjectCoverage = (saOnly = true) =>
  api.get('/knowledge/project-coverage', { params: { saOnly } }).then(r => r.data)

export const getKnowledgeConversionRate = (startDate, endDate, saOnly = false) =>
  api.get('/knowledge/conversion-rate', { params: { startDate, endDate, saOnly } }).then(r => r.data)

export const getProblemStats = (startDate, endDate, activeOnly = false, supportLevel = 'L2', saOnly = false) =>
  api.get('/problem/stats', {
    params: activeOnly
      ? { activeOnly: true, supportLevel, saOnly }
      : { startDate, endDate, supportLevel, saOnly },
  }).then(r => r.data)

export const getProblemTrend = (startDate, endDate, supportLevel = 'L2', saOnly = false) =>
  api.get('/problem/trend', { params: { startDate, endDate, supportLevel, saOnly } }).then(r => r.data)

export const getProblemTopProjects = (startDate, endDate, topN = 10, saOnly = false) =>
  api.get('/problem/top-projects', { params: { startDate, endDate, topN, saOnly } }).then(r => r.data)

export const getProblemSaAnalysis = (startDate, endDate, saOnly = true) =>
  api.get('/problem/sa-analysis', { params: { startDate, endDate, saOnly } }).then(r => r.data)

export const getProblemList = (startDate, endDate, supportLevel = 'L2', saOnly = false, pic = null, status = null, projectName = null, activeOnly = false) => {
  const params = { supportLevel, saOnly }
  if (startDate) params.startDate = startDate
  if (endDate) params.endDate = endDate
  if (pic) params.pic = pic
  if (status) params.status = status
  if (projectName) params.projectName = projectName
  if (activeOnly) params.activeOnly = true
  return api.get('/problem/list', { params }).then(r => r.data)
}

// ── VOC ──────────────────────────────────────────────────────────────────

export const triggerVocExplore = (full = false) =>
  api.post(full ? '/voc/explore/full' : '/voc/explore').then(r => r.data)

export const cancelVocExplore = () =>
  api.post('/voc/explore/cancel').then(r => r.data)

export const getVocExploreStatus = () =>
  api.get('/voc/explore/status').then(r => r.data)

export const getVocExploreSummary = () =>
  api.get('/voc/explore/summary').then(r => r.data)

export const getVocStats = () =>
  api.get('/voc/stats').then(r => r.data)

export const getVocList = (params = {}) =>
  api.get('/voc/list', { params }).then(r => r.data)

export const triggerVocClassify = (full = false) =>
  api.post(full ? '/voc/classify/full' : '/voc/classify').then(r => r.data)

export const cancelVocClassify = () =>
  api.post('/voc/classify/cancel').then(r => r.data)

export const getVocClassifyStatus = () =>
  api.get('/voc/analyze/status').then(r => r.data)

export const getVocSkill = () =>
  api.get('/voc/skill').then(r => r.data)

export const saveVocSkill = (content) =>
  api.post('/voc/skill', { content }).then(r => r.data)

export const generateVocSkill = () =>
  api.post('/voc/skill/generate').then(r => r.data)

export const getVocSkillGenStatus = () =>
  api.get('/voc/skill/generate/status').then(r => r.data)

export const mergeVocSkill = (documentContent) =>
  api.post('/voc/skill/merge', { documentContent }, { timeout: 90000 }).then(r => r.data)

export const syncSubcategoryToSkillVoc = (phenomenonMain, phenomenonSub) =>
  api.post('/voc/skill/sync-subcategory', { phenomenonMain, phenomenonSub }, { timeout: 30000 }).then(r => r.data)

export const getFaultTreeSkill = () =>
  api.get('/voc/fault-skill').then(r => r.data)

export const saveFaultTreeSkill = (content) =>
  api.post('/voc/fault-skill', { content }).then(r => r.data)

export const mergeFaultTreeSkill = (documentContent) =>
  api.post('/voc/fault-skill/merge', { documentContent }, { timeout: 300000 }).then(r => r.data)

export const getAutoUpdateLatest = (type = 'sa') =>
  api.get('/auto-update/latest', { params: { type } }).then(r => r.data)

export const markAutoUpdateRead = (id) =>
  api.post('/auto-update/mark-read', { id }).then(r => r.data)

export const getAutoUpdateHistory = (type = 'sa', limit = 30) =>
  api.get('/auto-update/history', { params: { type, limit } }).then(r => r.data)

export const troubleshootVoc = (no, force = false) =>
  api.get(`/voc/troubleshoot/${encodeURIComponent(no)}${force ? '?force=true' : ''}`, { timeout: 90000 }).then(r => r.data)

export const getVocTrees = () =>
  api.get('/voc/tree').then(r => r.data)

export const getVocTreeContent = (phenomenonMain, phenomenonSub) =>
  api.get('/voc/tree/content', { params: { phenomenonMain, phenomenonSub } }).then(r => r.data)

export const generateVocTree = (phenomenonMain, phenomenonSub) =>
  api.post('/voc/tree/generate', { phenomenonMain, phenomenonSub }, { timeout: 120000 }).then(r => r.data)

export const updateVocTree = (phenomenonMain, phenomenonSub, content) =>
  api.put('/voc/tree/content', { phenomenonMain, phenomenonSub, content }).then(r => r.data)

export const deleteVocTree = (phenomenonMain, phenomenonSub) =>
  api.delete('/voc/tree', { params: { phenomenonMain, phenomenonSub } }).then(r => r.data)

export const createVocTreeFromDocument = (phenomenonMain, phenomenonSub, documentContent) =>
  api.post('/voc/tree/from-document', { phenomenonMain, phenomenonSub, documentContent }, { timeout: 90000 }).then(r => r.data)

export const createVocTreeBatch = (documentContent) =>
  api.post('/voc/tree/from-document/batch', { documentContent }, { timeout: 180000 }).then(r => r.data)

export const getRecentVoc = (since) =>
  api.get('/voc/recent', { params: since ? { since } : {} }).then(r => r.data)

export const diagnoseIssue = (body, signal) =>
  api.post('/voc/diagnose', body, { timeout: 90000, signal }).then(r => r.data)

export const getDiagnoseHistory = () =>
  api.get('/voc/diagnose/history').then(r => r.data)

export const deleteDiagnoseHistoryItem = (id) =>
  api.delete(`/voc/diagnose/history/${id}`).then(r => r.data)

export const updateTicketClassify = (no, main, sub) =>
  api.put(`/tickets/${encodeURIComponent(no)}/classify`, { main, sub }).then(r => r.data)

export const updateVocClassify = (no, phenomenonMain, phenomenonSub, rootCauseMain, rootCauseSub) =>
  api.put(`/voc/classify/${encodeURIComponent(no)}`, { phenomenonMain, phenomenonSub, rootCauseMain, rootCauseSub }).then(r => r.data)

export const getSlaStats = (dateFrom, dateTo) =>
  api.get('/stats/sla', { params: { dateFrom, dateTo } }).then(r => r.data)

export const getUpgradeDashboard = (year) =>
  api.get('/upgrade/dashboard', { params: year ? { year } : {} }).then(r => r.data)

export const getTicketRateDashboard = (months = 13, type = 'all') =>
  api.get('/ticket-rate/dashboard', { params: { months, type } }).then(r => r.data)

export const getMyWeeklyReport = (week) =>
  api.get('/weekly-report/my', { params: { week } }).then(r => r.data)

export const saveMyWeeklyReport = (body) =>
  api.post('/weekly-report/my', body).then(r => r.data)

export const saveWeeklyReportForMember = (body) =>
  api.post('/weekly-report/admin/save', body).then(r => r.data)

export const getAllWeeklyReports = (week) =>
  api.get('/weekly-report/all', { params: { week } }).then(r => r.data)

export const generateWeeklyReportSummary = (week) =>
  api.post('/weekly-report/summarize', { week }, { timeout: 120000 }).then(r => r.data)

export const getWeeklyReportSummary = (week) =>
  api.get('/weekly-report/summary', { params: { week } }).then(r => r.data)

export const getWeeklyReportProblems = (week, email) =>
  api.get('/weekly-report/import-problems', { params: { week, email } }).then(r => r.data)

export const getAuditLogs = (params) =>
  api.get('/admin/audit-logs', { params }).then(r => r.data)

// ── 版本管理平台 ──────────────────────────────────────────────────────────────
export const vmStartSync         = ()         => api.post('/vm/sync').then(r => r.data)
export const vmGetSyncStatus     = ()         => api.get('/vm/sync/status').then(r => r.data)
export const vmGetDashboard      = ()         => api.get('/vm/dashboard').then(r => r.data)
export const vmGetOptions        = ()         => api.get('/vm/options').then(r => r.data)
export const vmGetProjects       = (params)   => api.get('/vm/projects', { params }).then(r => r.data)
export const vmGetMatrix         = (xAxis, yAxis) =>
  api.get('/vm/matrix', { params: { xAxis, yAxis } }).then(r => r.data)
export const vmGetTree           = (appCode)  => api.get(`/vm/tree/${appCode}`).then(r => r.data)
export const vmGetUpgradeHistory = (params)   => api.get('/vm/upgrade-history', { params }).then(r => r.data)
export const vmGetVersionNotes   = (appCode, version) =>
  api.get('/vm/version-notes', { params: { appCode, version } }).then(r => r.data)
export const vmChat              = (messages, sessionId) =>
  api.post('/vm/chat', { messages, sessionId }, { timeout: 120000 }).then(r => r.data)
export const vmListChatSessions  = ()         => api.get('/vm/chat/sessions').then(r => r.data)
export const vmCreateChatSession = (title)    => api.post('/vm/chat/sessions', { title }).then(r => r.data)
export const vmGetChatSession    = (id)       => api.get(`/vm/chat/sessions/${id}`).then(r => r.data)
export const vmUpdateChatSession = (id, body) => api.put(`/vm/chat/sessions/${id}`, body).then(r => r.data)
export const vmDeleteChatSession = (id)       => api.delete(`/vm/chat/sessions/${id}`).then(r => r.data)

export default api
