import test from 'node:test'
import assert from 'node:assert/strict'
import { validateBookInput } from './validateBookInput.js'

test('accepts a catalog book with separate MRP deposit and weekly rental amounts', () => {
  const result = validateBookInput({
    title: 'The Example Book',
    author: 'A. Reader',
    mrpPaise: 25000,
    weeklyRentPaise: 1500,
  })

  assert.deepEqual(result.errors, [])
  assert.equal(result.value.mrpPaise, 25000)
  assert.equal(result.value.weeklyRentPaise, 1500)
})

test('rejects invalid prices, unsafe URLs, and unknown fields', () => {
  const result = validateBookInput({
    title: 'Example',
    author: 'A. Reader',
    mrpPaise: 120.5,
    weeklyRentPaise: -1,
    coverImageUrl: 'javascript:alert(1)',
    admin: true,
  })

  assert.equal(result.errors.length, 4)
})

test('allows partial updates but rejects empty patches', () => {
  assert.deepEqual(validateBookInput({ genre: 'Fiction' }, { partial: true }).errors, [])
  assert.deepEqual(validateBookInput({}, { partial: true }).errors, [
    'Provide at least one field to update.',
  ])
})

test('does not allow catalog edits to override rental-managed availability', () => {
  const result = validateBookInput({ available: true }, { partial: true })
  assert.deepEqual(result.errors, ['Unknown field: available.'])
})
