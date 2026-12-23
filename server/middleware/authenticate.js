import jwt from 'jsonwebtoken'
import User from '../models/User.js'

export const sessionCookieName = 'pagepass_session'

export function sessionCookieOptions() {
  const sameSite = process.env.COOKIE_SAME_SITE || 'lax'
  const secure = process.env.NODE_ENV === 'production'
  if (sameSite === 'none' && !secure) {
    throw new Error('COOKIE_SAME_SITE=none requires NODE_ENV=production and HTTPS.')
  }
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  }
}

export function issueSession(res, userId) {
  const token = jwt.sign({}, process.env.SESSION_SECRET, {
    subject: userId.toString(),
    expiresIn: '7d',
  })
  res.cookie(sessionCookieName, token, sessionCookieOptions())
}

export function clearSession(res) {
  const { maxAge: _maxAge, ...options } = sessionCookieOptions()
  res.clearCookie(sessionCookieName, options)
}

export async function requireAuth(req, res, next) {
  const token = req.cookies?.[sessionCookieName]
  if (!token) return res.status(401).json({ error: 'Please sign in to continue.' })

  let claims
  try {
    claims = jwt.verify(token, process.env.SESSION_SECRET)
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      clearSession(res)
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' })
    }
    return next(error)
  }

  const user = await User.findById(claims.sub).select('_id name email role')
  if (!user) {
    clearSession(res)
    return res.status(401).json({ error: 'Please sign in to continue.' })
  }
  req.user = user
  return next()
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return res.status(403).json({ error: 'You do not have permission to do that.' })
    }
    return next()
  }
}
