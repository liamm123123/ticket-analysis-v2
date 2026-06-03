export const WEEKLY_REPORT_MEMBERS = [
  { email: 'lichun.cao@geekplus.com',    name: '曹丽春' },
  { email: 'ricky.zou@geekplus.com',     name: '邹睿泓' },
  { email: 'shanshan.tao@geekplus.com',  name: '陶珊珊' },
  { email: 'fang.liu@geekplus.com',      name: '刘方' },
  { email: 'yunhua.he@geekplus.com',     name: '何云花' },
  { email: 'bo.zhang2@geekplus.com',     name: '张博' },
  { email: 'guangna.yue@geekplus.com',   name: '岳光娜' },
  { email: 'xianyan.wu@geekplus.com',    name: '吴显艳' },
  { email: 'jaron.liu@geekplus.com',     name: '刘江源' },
  { email: 'aengus.chen@geekplus.com',   name: '陈永康' },
  { email: 'shenghao.chen@geekplus.com', name: '陈胜豪' },
  { email: 'yongkang.su@geekplus.com',   name: '苏永康' },
]

export const WEEKLY_REPORT_WHITELIST = new Set(WEEKLY_REPORT_MEMBERS.map(m => m.email))

export const WEEKLY_REPORT_NAME_MAP = new Map(WEEKLY_REPORT_MEMBERS.map(m => [m.email, m.name]))

export function getMemberName(email, fallback) {
  return WEEKLY_REPORT_NAME_MAP.get(email) || fallback || email
}

// 每个人在 Excel 模板中预定义的行（本周关键目标）
export const MEMBER_TEMPLATES = {
  'lichun.cao@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具', '迪卡侬重点问题',
  ],
  'ricky.zou@geekplus.com': [
    'jira/SS问题排查', 'AI建设', '知识库建设与复用',
  ],
  'shanshan.tao@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具', 'RSP项目重点问题',
  ],
  'fang.liu@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具', '系统升级支持', '搬运项目重点问题',
  ],
  'yunhua.he@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具', 'coupang支持概览',
  ],
  'bo.zhang2@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具', '拣选产品线重点问题',
  ],
  'guangna.yue@geekplus.com': ['jira/SS问题排查'],
  'xianyan.wu@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具', 'TESCO重点项目支持',
  ],
  'jaron.liu@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具',
  ],
  'aengus.chen@geekplus.com': [
    'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具', '四向车支持概览',
  ],
  'shenghao.chen@geekplus.com': [
    '工单数据分析', '问题排查学习', '线上问题协助',
  ],
}

export const DEFAULT_TEMPLATE = [
  'jira/SS问题排查', 'SA项目重点问题', '线上问题协助（无问题单）', 'ONCALL支持', '文档/工具',
]

// 将 API 返回的 items 与模板合并，每个分类可有多行
export function buildReportItems(email, savedItems = []) {
  // 有已保存数据时直接使用，完整保留用户重命名/新增的分类
  if (savedItems.length > 0) {
    return savedItems.map(saved => ({
      category: saved.category || '',
      content: saved.content || '',
      currentProgress: saved.current_progress || saved.currentProgress || '',
      completionTime: saved.completion_time || saved.completionTime || '',
      status: saved.status || '',
    }))
  }
  // 首次填写时按模板初始化
  const cats = MEMBER_TEMPLATES[email] || DEFAULT_TEMPLATE
  return cats.map(cat => ({ category: cat, content: '', currentProgress: '', completionTime: '', status: '' }))
}
