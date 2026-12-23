import test from 'node:test'
import assert from 'node:assert/strict'
import { requireRole } from './authenticate.js'

function createResponse() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

test('allows an owner through the owner-only guard', () => {
  const response = createResponse()
  let continued = false

  requireRole('owner')({ user: { role: 'owner' } }, response, () => { continued = true })

  assert.equal(continued, true)
  assert.equal(response.statusCode, 200)
})

test('denies a reader from owner-only operations', () => {
  const response = createResponse()
  let continued = false

  requireRole('owner')({ user: { role: 'reader' } }, response, () => { continued = true })

  assert.equal(continued, false)
  assert.equal(response.statusCode, 403)
})
