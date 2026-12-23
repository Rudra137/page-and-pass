import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { verifyCheckoutSignature, verifyWebhookSignature } from './paymentSignatures.js'

const secret = 'test-secret-for-signature-checks'

test('verifies checkout signatures and rejects altered payment details', () => {
  const orderId = 'order_test123'
  const paymentId = 'pay_test456'
  const signature = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex')

  assert.equal(verifyCheckoutSignature(orderId, paymentId, signature, secret), true)
  assert.equal(verifyCheckoutSignature(orderId, 'pay_other', signature, secret), false)
  assert.equal(verifyCheckoutSignature(orderId, paymentId, 'invalid', secret), false)
})

test('verifies webhook signatures against the exact raw request body', () => {
  const body = Buffer.from('{"event":"payment.captured"}')
  const signature = createHmac('sha256', secret).update(body).digest('hex')

  assert.equal(verifyWebhookSignature(body, signature, secret), true)
  assert.equal(verifyWebhookSignature(Buffer.from('{"event":"payment.failed"}'), signature, secret), false)
  assert.equal(verifyWebhookSignature(body, signature, ''), false)
})
