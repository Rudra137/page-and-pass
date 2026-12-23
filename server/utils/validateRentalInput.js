const allowedFields = new Set(['bookId', 'startDate', 'durationWeeks', 'paymentMethod'])
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const paymentMethods = new Set(['upi_manual', 'cash', 'razorpay'])

export function getTodayDateString(now = new Date(), timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

export function validateRentalInput(input, { today = getTodayDateString() } = {}) {
  const errors = []
  const value = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { errors: ['Request body must be an object.'], value }
  }

  for (const key of Object.keys(input)) {
    if (!allowedFields.has(key)) errors.push(`Unknown field: ${key}.`)
  }

  if (typeof input.bookId !== 'string' || !input.bookId.trim()) {
    errors.push('bookId is required.')
  } else {
    value.bookId = input.bookId.trim()
  }

  if (typeof input.startDate !== 'string' || !datePattern.test(input.startDate)) {
    errors.push('startDate must be a date in YYYY-MM-DD format.')
  } else {
    const startDate = new Date(`${input.startDate}T00:00:00.000Z`)
    if (
      Number.isNaN(startDate.getTime()) ||
      startDate.toISOString().slice(0, 10) !== input.startDate
    ) {
      errors.push('startDate must be a real calendar date.')
    } else if (input.startDate < today) {
      errors.push('startDate cannot be in the past.')
    } else {
      value.startDate = startDate
    }
  }

  if (!Number.isInteger(input.durationWeeks) || input.durationWeeks < 1 || input.durationWeeks > 52) {
    errors.push('durationWeeks must be a whole number from 1 to 52.')
  } else {
    value.durationWeeks = input.durationWeeks
    if (value.startDate) {
      value.dueDate = new Date(value.startDate.getTime() + input.durationWeeks * 7 * 24 * 60 * 60 * 1000)
    }
  }

  if (!paymentMethods.has(input.paymentMethod)) {
    errors.push('paymentMethod must be upi_manual, cash, or razorpay.')
  } else {
    value.paymentMethod = input.paymentMethod
  }

  return { errors, value }
}
