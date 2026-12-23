import { createHmac, timingSafeEqual } from 'node:crypto'

function isValidHexSignature(signature) {
  return typeof signature === 'string' && /^[a-f\d]{64}$/i.test(signature)
}

function signaturesMatch(expected, received) {
  if (!isValidHexSignature(received)) return false
  const expectedBuffer = Buffer.from(expected, 'hex')
  const receivedBuffer = Buffer.from(received, 'hex')
  return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer)
}

export function verifyCheckoutSignature(orderId, paymentId, signature, secret) {
  if (!orderId || !paymentId || !secret || !isValidHexSignature(signature)) return false
  const expected = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex')
  return signaturesMatch(expected, signature)
}

export function verifyWebhookSignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || !secret || !isValidHexSignature(signature)) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex')
  return signaturesMatch(expected, signature)
}
