import test from 'node:test'
import assert from 'node:assert/strict'
import { validateLoginInput, validateRegistrationInput } from './validateAuthInput.js'

test('normalizes reader registration details', () => {
  const result = validateRegistrationInput({
    name: '  Sam Reader  ',
    email: '  SAM@example.com ',
    password: 'a-long-passphrase',
  })

  assert.deepEqual(result.errors, [])
  assert.equal(result.value.name, 'Sam Reader')
  assert.equal(result.value.email, 'sam@example.com')
})

test('rejects role assignment and short passwords during public registration', () => {
  const result = validateRegistrationInput({
    name: 'Sam',
    email: 'sam@example.com',
    password: 'short',
    role: 'owner',
  })

  assert.equal(result.errors.length, 2)
})

test('normalizes login email without trimming the password', () => {
  const result = validateLoginInput({
    email: 'SAM@example.com',
    password: '  valid password  ',
  })

  assert.deepEqual(result.errors, [])
  assert.equal(result.value.email, 'sam@example.com')
  assert.equal(result.value.password, '  valid password  ')
})
