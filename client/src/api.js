export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers)
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  })
  if (response.status === 204) return null

  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    if (!response.ok && response.status >= 500) {
      throw new Error('The catalog API is unavailable. Start the server and try again.')
    }
    throw new Error('The server returned an unexpected response.')
  }

  let data
  try {
    data = await response.json()
  } catch {
    throw new Error('The server returned invalid JSON.')
  }
  if (!response.ok) {
    throw new Error(data.error || 'The request could not be completed.')
  }
  return data
}
