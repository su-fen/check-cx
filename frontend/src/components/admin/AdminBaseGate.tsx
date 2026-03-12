import { useEffect, useState } from 'react'
import { Navigate, Outlet, useParams } from 'react-router-dom'

type ValidateAdminPathResponse = {
  valid?: boolean
}

export default function AdminBaseGate() {
  const { adminBase } = useParams()
  const [valid, setValid] = useState<boolean | null>(null)

  useEffect(() => {
    let active = true

    const segment = adminBase ?? ''

    const run = async () => {
      try {
        const res = await fetch(`/api/v1/auth/admin-path/validate?segment=${encodeURIComponent(segment)}`, {
          credentials: 'include',
        })
        const data = (await res.json()) as ValidateAdminPathResponse
        if (!active) return
        setValid(res.ok && data.valid === true)
      } catch {
        if (!active) return
        setValid(false)
      }
    }

    void run()

    return () => {
      active = false
    }
  }, [adminBase])

  if (valid === null) return null
  if (!valid) return <Navigate to="/" replace />
  return <Outlet />
}

