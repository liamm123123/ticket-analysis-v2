import { useState, useEffect } from 'react'
import { adminGetUsers, adminUpdateRole, adminDeleteUser } from '../api'

export default function UserManagement({ currentUser }) {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionMsg, setActionMsg] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      setUsers(await adminGetUsers())
    } catch {
      setError('加载用户列表失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleRoleToggle = async (user) => {
    const newRole = user.role === 'admin' ? 'user' : 'admin'
    try {
      await adminUpdateRole(user.id, newRole)
      setActionMsg(`已将 ${user.name || user.email} 设为${newRole === 'admin' ? '管理员' : '普通用户'}`)
      setTimeout(() => setActionMsg(''), 3000)
      load()
    } catch {
      setActionMsg('操作失败')
      setTimeout(() => setActionMsg(''), 3000)
    }
  }

  const handleDelete = async (user) => {
    if (!window.confirm(`确认删除用户 ${user.name || user.email}？此操作不可恢复。`)) return
    try {
      await adminDeleteUser(user.id)
      setActionMsg(`已删除用户 ${user.name || user.email}`)
      setTimeout(() => setActionMsg(''), 3000)
      load()
    } catch {
      setActionMsg('删除失败')
      setTimeout(() => setActionMsg(''), 3000)
    }
  }

  const roleLabel = (role) => {
    if (role === 'super_admin') return '超级管理员'
    if (role === 'admin') return '管理员'
    return '普通用户'
  }

  const roleBadgeClass = (role) => {
    if (role === 'super_admin') return 'role-badge role-super-admin'
    if (role === 'admin') return 'role-badge role-admin'
    return 'role-badge role-user'
  }

  return (
    <div className="user-mgmt">
      <div className="user-mgmt-header">
        <h3 className="section-title">用户管理</h3>
        {actionMsg && <span className="user-mgmt-msg">{actionMsg}</span>}
      </div>

      {loading ? (
        <div className="loading">加载中...</div>
      ) : error ? (
        <div className="user-mgmt-error">{error}</div>
      ) : (
        <div className="user-mgmt-table-wrap">
          <table className="user-mgmt-table">
            <thead>
              <tr>
                <th>姓名</th>
                <th>邮箱</th>
                <th>角色</th>
                <th>注册时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} className={u.email === currentUser.email ? 'current-user-row' : ''}>
                  <td>{u.name || '—'}</td>
                  <td>{u.email}</td>
                  <td>
                    <span className={roleBadgeClass(u.role)}>
                      {roleLabel(u.role)}
                    </span>
                  </td>
                  <td className="user-date">{u.createdAt?.substring(0, 16) || '—'}</td>
                  <td className="user-actions">
                    {u.email !== currentUser.email ? (
                      <>
                        {u.role !== 'super_admin' && (
                          <button
                            className={`btn-role ${u.role === 'admin' ? 'btn-demote' : 'btn-promote'}`}
                            onClick={() => handleRoleToggle(u)}>
                            {u.role === 'admin' ? '撤销管理员' : '设为管理员'}
                          </button>
                        )}
                        <button className="btn-delete-user" onClick={() => handleDelete(u)}>
                          删除
                        </button>
                      </>
                    ) : (
                      <span className="user-self-tag">（当前账号）</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
