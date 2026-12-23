import Rental from '../models/Rental.js'
import { verifyWebhookSignature } from '../utils/paymentSignatures.js'

export async function handleRazorpayWebhook(req, res) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) return res.status(503).json({ error: 'The Razorpay webhook secret is not configured.' })

  const signature = req.get('x-razorpay-signature')
  if (!verifyWebhookSignature(req.body, signature, secret)) {
    return res.status(400).json({ error: 'The Razorpay webhook signature is invalid.' })
  }

  let event
  try {
    event = JSON.parse(req.body.toString('utf8'))
  } catch {
    return res.status(400).json({ error: 'The Razorpay webhook body is invalid JSON.' })
  }

  if (event.event === 'payment.captured') {
    const payment = event.payload?.payment?.entity
    if (payment?.id && payment.order_id && payment.currency === 'INR' && payment.status === 'captured') {
      const rental = await Rental.findOne({
        razorpayOrderId: payment.order_id,
        paymentMethod: 'razorpay',
        status: 'approved',
      })
      if (
        rental &&
        payment.amount === rental.totalRentPaise + rental.mrpDepositPaise &&
        rental.paymentStatus !== 'paid'
      ) {
        await Rental.updateOne(
          { _id: rental._id, status: 'approved', paymentStatus: { $ne: 'paid' } },
          {
            $set: {
              paymentStatus: 'paid',
              paymentVerifiedAt: new Date(),
              razorpayPaymentId: payment.id,
            },
          },
        )
      }
    }
  }

  if (event.event === 'refund.processed' || event.event === 'refund.failed') {
    const refund = event.payload?.refund?.entity
    if (refund?.id && refund.payment_id && Number.isInteger(refund.amount)) {
      const rental = await Rental.findOne({
        paymentMethod: 'razorpay',
        depositRefundId: refund.id,
      })
      if (rental && rental.razorpayPaymentId === refund.payment_id && refund.amount === rental.mrpDepositPaise) {
        const status = event.event === 'refund.processed' ? 'refunded' : 'failed'
        await Rental.updateOne(
          { _id: rental._id, depositRefundStatus: 'processing' },
          {
            $set: {
              depositRefundStatus: status,
              depositRefundId: refund.id,
              depositRefundPaise: refund.amount,
              ...(status === 'refunded' ? { depositRefundedAt: new Date() } : {}),
            },
          },
        )
      }
    }
  }

  return res.json({ received: true })
}
