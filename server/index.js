import 'dotenv/config'
import mongoose from 'mongoose'
import app from './app.js'

const port = Number(process.env.PORT || 5000)
const mongoUri = process.env.MONGODB_URI

if (!mongoUri) {
  throw new Error('MONGODB_URI must be set before starting the API.')
}

if (!process.env.SESSION_SECRET || Buffer.byteLength(process.env.SESSION_SECRET) < 32) {
  throw new Error('SESSION_SECRET must contain at least 32 bytes.')
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.')
}

const cookieSameSite = process.env.COOKIE_SAME_SITE || 'lax'
if (!['strict', 'lax', 'none'].includes(cookieSameSite)) {
  throw new Error('COOKIE_SAME_SITE must be strict, lax, or none.')
}
if (cookieSameSite === 'none' && process.env.NODE_ENV !== 'production') {
  throw new Error('COOKIE_SAME_SITE=none requires NODE_ENV=production and HTTPS.')
}

await mongoose.connect(mongoUri)
console.log('Connected to MongoDB.')

app.listen(port, () => {
  console.log(`Catalog API listening on port ${port}.`)
})
