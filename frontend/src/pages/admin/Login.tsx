import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { login } from '../../lib/auth'

export default function Login() {
  const [mode, setMode] = useState<'loading' | 'setup' | 'login'>('loading')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const { adminBase } = useParams()
  const base = `/${adminBase ?? 'admin'}`

  useEffect(() => {
    let active = true

    const run = async () => {
      try {
        const res = await fetch('/api/v1/auth/bootstrap', { credentials: 'include' })
        const data = (await res.json()) as { setup_required?: boolean }
        if (!active) return
        setMode(data.setup_required ? 'setup' : 'login')
      } catch {
        if (!active) return
        setMode('login')
      }
    }

    void run()

    return () => {
      active = false
    }
  }, [])

  const getErrorMessage = async (res: Response, fallback: string) => {
    try {
      const data = (await res.json()) as { error?: string }
      return data.error || fallback
    } catch {
      return fallback
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const success = await login(username, password)
      if (success) {
        navigate(base)
      } else {
        setError('用户名或密码错误')
      }
    } catch {
      setError('登录失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (password !== confirmPassword) {
      setError('两次输入的密码不一致')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/v1/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password }),
      })

      if (!res.ok) {
        setError(await getErrorMessage(res, '初始化失败，请重试'))
        return
      }

      navigate(base, { replace: true })
    } catch {
      setError('初始化失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  if (mode === 'loading') {
    return null
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="bg-white rounded-lg border border-gray-200 p-8 w-full max-w-sm">
        <h1 className="text-xl font-bold text-gray-900 mb-6 text-center">
          {mode === 'setup' ? '创建管理员' : '管理员登录'}
        </h1>
        <form onSubmit={mode === 'setup' ? handleSetup : handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm text-gray-600 mb-1">用户名</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
              required
            />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">密码</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
              required
            />
          </div>
          {mode === 'setup' && (
            <div>
              <label className="block text-sm text-gray-600 mb-1">确认密码</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                required
              />
            </div>
          )}
          {error && <p className="text-sm text-red-500">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 bg-gray-900 text-white text-sm font-medium rounded-md hover:bg-gray-800 disabled:opacity-50 transition-colors"
          >
            {loading ? (mode === 'setup' ? '创建中...' : '登录中...') : (mode === 'setup' ? '创建并登录' : '登录')}
          </button>
        </form>
      </div>
    </div>
  )
}
