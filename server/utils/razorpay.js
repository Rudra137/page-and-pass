import Razorpay from 'razorpay'

export function razorpayTestModeEnabled() {
  return process.env.RAZORPAY_TEST_MODE === 'true'
}

export function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID
  const keySecret = process.env.RAZORPAY_KEY_SECRET

  if (!razorpayTestModeEnabled()) {
    throw new Error('Razorpay test checkout is disabled.')
  }
  if (!keyId?.startsWith('rzp_test_') || !keySecret) {
    throw new Error('Razorpay test credentials are incomplete or not test-mode keys.')
  }

  return { keyId, keySecret }
}

export function createRazorpayClient() {
  const { keyId, keySecret } = getRazorpayCredentials()
  return new Razorpay({ key_id: keyId, key_secret: keySecret })
}

export function getPublicPaymentConfig() {
  const upiPayeeId = process.env.UPI_PAYEE_ID?.trim() || ''
  const upiPayeeName = process.env.UPI_PAYEE_NAME?.trim() || ''

  if (!razorpayTestModeEnabled()) {
    return { upiPayeeId, upiPayeeName, razorpay: { enabled: false } }
  }

  const { keyId } = getRazorpayCredentials()
  return {
    upiPayeeId,
    upiPayeeName,
    razorpay: { enabled: true, keyId },
  }
}
