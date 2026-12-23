import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import app from './app.js'

test('accepts a Razorpay webhook with a valid raw-body signature and no browser origin', async (t) => {
  const previousSecret = process.env.RAZORPAY_WEBHOOK_SECRET
  const secret = 'local-webhook-test-secret'
  process.env.RAZORPAY_WEBHOOK_SECRET = secret
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    if (previousSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET
    else process.env.RAZORPAY_WEBHOOK_SECRET = previousSecret
  })
  await new Promise((resolve) => server.once('listening', resolve))

  const body = Buffer.from('{"event":"test.ignored"}')
  const signature = createHmac('sha256', secret).update(body).digest('hex')
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-razorpay-signature': signature,
    },
    body,
  })

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { received: true })
})
