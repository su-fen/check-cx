type AuthResponse = {
  authenticated?: boolean
}

async function parseAuthResponse(res: Response): Promise<AuthResponse | null> {
  try {
    return (await res.json()) as AuthResponse
  } catch {
    return null
  }
}

export async function login(username: string, password: string): Promise<boolean> {
  const res = await fetch('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ username, password }),
  })
  if (!res.ok) return false
  const data = await parseAuthResponse(res)
  return data?.authenticated === true
}

export async function logout(): Promise<void> {
  await fetch('/api/v1/auth/logout', {
    method: 'POST',
    credentials: 'include',
  })
}

export async function verifySession(): Promise<boolean> {
  const res = await fetch('/api/v1/auth/verify', {
    credentials: 'include',
  })
  if (!res.ok) return false
  const data = await parseAuthResponse(res)
  return data?.authenticated === true
}

export async function authFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(path, {
    ...init,
    credentials: 'include',
  })
}
