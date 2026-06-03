import { useState } from 'react'
import { authLogin, authRegister } from '../api'
import logoImg from '../assets/logo.png'

export default function Login({ onLogin }) {
  const [tab, setTab] = useState('login')
  const [form, setForm] = useState({ email: '', password: '', confirmPassword: '', name: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })); setError('') }

  const handleLogin = async (e) => {
    e.preventDefault()
    if (!form.email || !form.password) { setError('请填写邮箱和密码'); return }
    setLoading(true)
    try {
      const data = await authLogin(form.email, form.password)
      localStorage.setItem('auth_token', data.token)
      localStorage.setItem('auth_user', JSON.stringify({ email: data.email, name: data.name, role: data.role }))
      onLogin({ email: data.email, name: data.name, role: data.role })
    } catch (err) {
      const msg = err.response?.data?.error || '登录失败，请重试'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    if (!form.name || !form.email || !form.password) { setError('请填写所有必填项'); return }
    if (form.password.length < 6) { setError('密码长度至少6位'); return }
    if (form.password !== form.confirmPassword) { setError('两次密码不一致'); return }
    setLoading(true)
    try {
      const data = await authRegister(form.email, form.password, form.name)
      localStorage.setItem('auth_token', data.token)
      localStorage.setItem('auth_user', JSON.stringify({ email: data.email, name: data.name, role: data.role }))
      onLogin({ email: data.email, name: data.name, role: data.role })
    } catch (err) {
      setError(err.response?.data?.error || '注册失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">
          <img
            src={logoImg}
            alt="极智嘉"
          />
        </div>
        <h2 className="login-title">工单智能分析系统</h2>

        <div className="login-tabs">
          <button
            className={`login-tab ${tab === 'login' ? 'active' : ''}`}
            onClick={() => { setTab('login'); setError('') }}>
            登录
          </button>
          <button
            className={`login-tab ${tab === 'register' ? 'active' : ''}`}
            onClick={() => { setTab('register'); setError('') }}>
            注册
          </button>
        </div>

        {tab === 'login' ? (
          <form className="login-form" onSubmit={handleLogin}>
            <div className="login-field">
              <label>邮箱</label>
              <input
                type="email"
                placeholder="请输入邮箱"
                value={form.email}
                onChange={e => set('email', e.target.value)}
                autoComplete="email"
              />
            </div>
            <div className="login-field">
              <label>密码</label>
              <input
                type="password"
                placeholder="请输入密码"
                value={form.password}
                onChange={e => set('password', e.target.value)}
                autoComplete="current-password"
              />
            </div>
            {error && (
              <div className="login-error">
                {error}
                {error.includes('尚未注册') && (
                  <span>，<button
                    type="button"
                    style={{ background: 'none', border: 'none', color: '#00ADEF', cursor: 'pointer', padding: 0, textDecoration: 'underline', fontSize: 'inherit' }}
                    onClick={() => { setTab('register'); setError('') }}
                  >去注册</button></span>
                )}
              </div>
            )}
            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? '登录中...' : '登录'}
            </button>
          </form>
        ) : (
          <form className="login-form" onSubmit={handleRegister}>
            <div className="login-field">
              <label>姓名</label>
              <input
                type="text"
                placeholder="请输入姓名"
                value={form.name}
                onChange={e => set('name', e.target.value)}
                autoComplete="name"
              />
            </div>
            <div className="login-field">
              <label>邮箱</label>
              <input
                type="email"
                placeholder="请输入工作邮箱"
                value={form.email}
                onChange={e => set('email', e.target.value)}
                autoComplete="email"
              />
            </div>
            <div className="login-field">
              <label>密码</label>
              <input
                type="password"
                placeholder="至少6位"
                value={form.password}
                onChange={e => set('password', e.target.value)}
                autoComplete="new-password"
              />
            </div>
            <div className="login-field">
              <label>确认密码</label>
              <input
                type="password"
                placeholder="再次输入密码"
                value={form.confirmPassword}
                onChange={e => set('confirmPassword', e.target.value)}
                autoComplete="new-password"
              />
            </div>
            {error && <div className="login-error">{error}</div>}
            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? '注册中...' : '注册'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
