import cors from 'cors'
import cookieParser from 'cookie-parser'
import express from 'express'
import helmet from 'helmet'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import authRouter from './routes/auth.js'
import booksRouter from './routes/books.js'
import paymentsRouter from './routes/payments.js'
import { handleRazorpayWebhook } from './routes/razorpayWebhook.js'
import rentalsRouter from './routes/rentals.js'

const app = express()
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)
const trustProxyHops = process.env.TRUST_PROXY_HOPS
if (trustProxyHops !== undefined) {
  const parsedTrustProxyHops = Number(trustProxyHops)
  if (!Number.isSafeInteger(parsedTrustProxyHops) || parsedTrustProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.')
  }
  app.set('trust proxy', parsedTrustProxyHops)
}

app.disable('x-powered-by')
app.use(
  helmet({
    contentSecurityPolicy: process.env.NODE_ENV === 'production'
      ? {
          directives: {
            scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
            frameSrc: ["'self'", 'https://checkout.razorpay.com', 'https://api.razorpay.com'],
            connectSrc: ["'self'", 'https://checkout.razorpay.com', 'https://api.razorpay.com'],
          },
        }
      : false,
  }),
)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true)
      return callback(new Error('Origin is not allowed by CORS.'))
    },
    credentials: true,
  }),
)
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.path === '/payments/razorpay/webhook') return next()
  if (allowedOrigins.includes(req.get('origin'))) return next()
  return res.status(403).json({ error: 'A valid application origin is required.' })
})

app.post(
  '/api/payments/razorpay/webhook',
  express.raw({ type: 'application/json', limit: '100kb' }),
  handleRazorpayWebhook,
)
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
app.use(express.json({ limit: '100kb' }))
app.use(cookieParser())
app.use('/api/auth', authRouter)
app.use('/api/books', booksRouter)
app.use('/api/payments', paymentsRouter)
app.use('/api/rentals', rentalsRouter)

if (process.env.NODE_ENV === 'production') {
  const clientDistPath = resolve(dirname(fileURLToPath(import.meta.url)), '../client/dist')
  app.use(express.static(clientDistPath))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path === '/api' || req.path.startsWith('/api/')) return next()
    return res.sendFile(resolve(clientDistPath, 'index.html'), (error) => {
      if (error) next(error)
    })
  })
}

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' })
})

app.use((error, _req, res, _next) => {
  console.error(error)
  if (error?.code === 11000) {
    return res.status(409).json({ error: 'An account with that email already exists.' })
  }
  if (error?.name === 'ValidationError') {
    return res.status(400).json({ error: 'The submitted data is invalid.' })
  }
  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({ error: 'Request body must contain valid JSON.' })
  }
  if (error.message === 'Origin is not allowed by CORS.') {
    return res.status(403).json({ error: error.message })
  }
  return res.status(500).json({ error: 'An unexpected server error occurred.' })
})

export default app
