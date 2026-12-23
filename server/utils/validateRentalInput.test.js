import test from 'node:test'
import assert from 'node:assert/strict'
import { validateRentalInput } from './validateRentalInput.js'

test('calculates the due date from a requested start date and whole weeks', () => {
  const result = validateRentalInput(
    { bookId: '0123456789abcdef01234567', startDate: '2027-01-05', durationWeeks: 2, paymentMethod: 'cash' },
    { today: '2027-01-01' },
  )

  assert.deepEqual(result.errors, [])
  assert.equal(result.value.dueDate.toISOString().slice(0, 10), '2027-01-19')
})

test('rejects invalid dates, past dates, and out-of-range durations', () => {
  const result = validateRentalInput(
    { bookId: 'book', startDate: '2027-02-30', durationWeeks: 0, paymentMethod: 'cash' },
    { today: '2027-01-01' },
  )

  assert.equal(result.errors.length, 2)
})

test('rejects fields that could set price or status from a client', () => {
  const result = validateRentalInput(
    {
      bookId: '0123456789abcdef01234567',
      startDate: '2027-01-05',
      durationWeeks: 1,
      paymentMethod: 'cash',
      totalRentPaise: 1,
      status: 'approved',
    },
    { today: '2027-01-01' },
  )

  assert.deepEqual(result.errors, ['Unknown field: totalRentPaise.', 'Unknown field: status.'])
})

test('requires a supported payment method', () => {
  const result = validateRentalInput({
    bookId: '0123456789abcdef01234567',
    startDate: '2027-01-05',
    durationWeeks: 1,
    paymentMethod: 'card',
  }, { today: '2027-01-01' })

  assert.deepEqual(result.errors, ['paymentMethod must be upi_manual, cash, or razorpay.'])
})
