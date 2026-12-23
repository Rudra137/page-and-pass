const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const registrationFields = new Set(['name', 'email', 'password'])

export function validateRegistrationInput(input) {
  const errors = []
  const value = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { errors: ['Request body must be an object.'], value }
  }

  for (const key of Object.keys(input)) {
    if (!registrationFields.has(key)) errors.push(`Unknown field: ${key}.`)
  }

  if (typeof input.name !== 'string' || !input.name.trim()) {
    errors.push('Name is required.')
  } else if (input.name.trim().length > 80) {
    errors.push('Name must be at most 80 characters.')
  } else {
    value.name = input.name.trim()
  }

  if (typeof input.email !== 'string' || !emailPattern.test(input.email.trim())) {
    errors.push('A valid email address is required.')
  } else if (input.email.trim().length > 254) {
    errors.push('Email must be at most 254 characters.')
  } else {
    value.email = input.email.trim().toLowerCase()
  }

  const passwordError = validatePassword(input.password)
  if (passwordError) {
    errors.push(passwordError)
  } else {
    value.password = input.password
  }

  return { errors, value }
}

export function validateLoginInput(input) {
  const errors = []
  const value = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { errors: ['Request body must be an object.'], value }
  }

  for (const key of Object.keys(input)) {
    if (key !== 'email' && key !== 'password') errors.push(`Unknown field: ${key}.`)
  }

  if (typeof input.email !== 'string' || !emailPattern.test(input.email.trim())) {
    errors.push('A valid email address is required.')
  } else {
    value.email = input.email.trim().toLowerCase()
  }

  if (typeof input.password !== 'string' || !input.password) {
    errors.push('Password is required.')
  } else if (Buffer.byteLength(input.password, 'utf8') > 72) {
    errors.push('Password must be at most 72 bytes.')
  } else {
    value.password = input.password
  }

  return { errors, value }
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12) {
    return 'Password must be at least 12 characters.'
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    return 'Password must be at most 72 bytes.'
  }
  return ''
}
