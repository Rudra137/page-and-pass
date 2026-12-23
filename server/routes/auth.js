import { Router } from 'express'
import bcrypt from 'bcryptjs'
import rateLimit from 'express-rate-limit'
import User from '../models/User.js'
import { clearSession, issueSession, requireAuth } from '../middleware/authenticate.js'
import { validateLoginInput, validateRegistrationInput } from '../utils/validateAuthInput.js'

const router = Router()
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many account requests. Please try again later.' },
})

function publicUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  }
}

router.post('/register', authLimiter, async (req, res) => {
  const { errors, value } = validateRegistrationInput(req.body)
  if (errors.length) {
    return res.status(400).json({ error: 'Invalid registration details.', details: errors })
  }

  const passwordHash = await bcrypt.hash(value.password, 12)
  const user = await User.create({
    name: value.name,
    email: value.email,
    passwordHash,
    role: 'reader',
  })
  issueSession(res, user._id)
  return res.status(201).json({ user: publicUser(user) })
})

router.post('/login', authLimiter, async (req, res) => {
  const { errors, value } = validateLoginInput(req.body)
  if (errors.length) {
    return res.status(400).json({ error: 'Invalid sign-in details.', details: errors })
  }

  const user = await User.findOne({ email: value.email }).select('+passwordHash')
  const passwordMatches = user
    ? await bcrypt.compare(value.password, user.passwordHash)
    : false
  if (!user || !passwordMatches) {
    return res.status(401).json({ error: 'Email or password is incorrect.' })
  }

  issueSession(res, user._id)
  return res.json({ user: publicUser(user) })
})

router.post('/logout', (_req, res) => {
  clearSession(res)
  return res.status(204).end()
})

router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: publicUser(req.user) })
})

export default router
