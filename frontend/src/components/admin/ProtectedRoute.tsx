import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { verifySession } from '../../lib/auth'

interface ProtectedRouteProps {
  children: React.ReactNode
  loginPath: string
}

export default function ProtectedRoute({ children, loginPath }: ProtectedRouteProps) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null)

  useEffect(() => {
    let active = true

    const checkSession = async () => {
      const isValid = await verifySession()
      if (active) {
        setAuthenticated(isValid)
      }
    }

    void checkSession()

    return () => {
      active = false
    }
  }, [])

  if (authenticated === null) {
    return null
  }

  if (!authenticated) {
    return <Navigate to={loginPath} replace />
  }

  return <>{children}</>
}
