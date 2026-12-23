import test from 'node:test'
import assert from 'node:assert/strict'
import { getPublicPaymentConfig, getRazorpayCredentials } from './razorpay.js'

const variableNames = [
  'RAZORPAY_TEST_MODE',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'UPI_PAYEE_ID',
  'UPI_PAYEE_NAME',
]

function withPaymentEnvironment(values, callback) {
  const previous = Object.fromEntries(variableNames.map((name) => [name, process.env[name]]))
  for (const name of variableNames) {
    if (Object.hasOwn(values, name)) process.env[name] = values[name]
    else delete process.env[name]
  }
  try {
    callback()
  } finally {
    for (const name of variableNames) {
      if (previous[name] === undefined) delete process.env[name]
      else process.env[name] = previous[name]
    }
  }
}

test('Razorpay is disabled by default and does not expose a key ID', () => {
  withPaymentEnvironment({}, () => {
    assert.deepEqual(getPublicPaymentConfig(), {
      upiPayeeId: '',
      upiPayeeName: '',
      razorpay: { enabled: false },
    })
  })
})

test('Razorpay test mode rejects missing and live credentials', () => {
  withPaymentEnvironment({
    RAZORPAY_TEST_MODE: 'true',
    RAZORPAY_KEY_ID: 'rzp_live_not_allowed',
    RAZORPAY_KEY_SECRET: 'secret',
  }, () => {
    assert.throws(getRazorpayCredentials, /test-mode keys/)
  })
})

test('public payment configuration exposes only a test key ID', () => {
  withPaymentEnvironment({
    RAZORPAY_TEST_MODE: 'true',
    RAZORPAY_KEY_ID: 'rzp_test_public_id',
    RAZORPAY_KEY_SECRET: 'private-test-secret',
    UPI_PAYEE_ID: 'library@upi',
    UPI_PAYEE_NAME: 'Library Owner',
  }, () => {
    assert.deepEqual(getPublicPaymentConfig(), {
      upiPayeeId: 'library@upi',
      upiPayeeName: 'Library Owner',
      razorpay: { enabled: true, keyId: 'rzp_test_public_id' },
    })
  })
})
