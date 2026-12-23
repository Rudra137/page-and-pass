import { Router } from 'express'
import { getPublicPaymentConfig } from '../utils/razorpay.js'

const router = Router()

router.get('/config', (_req, res) => {
  try {
    return res.json(getPublicPaymentConfig())
  } catch (error) {
    return res.status(503).json({ error: error.message })
  }
})

export default router
