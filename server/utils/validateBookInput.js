const editableFields = new Set([
  'title',
  'author',
  'description',
  'genre',
  'condition',
  'coverImageUrl',
  'mrpPaise',
  'weeklyRentPaise',
])

const stringLimits = {
  title: 120,
  author: 100,
  description: 600,
  genre: 50,
  condition: 20,
  coverImageUrl: 500,
}

const validConditions = new Set(['New', 'Like new', 'Good', 'Fair'])

export function validateBookInput(input, { partial = false } = {}) {
  const errors = []
  const value = {}

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { errors: ['Request body must be an object.'], value }
  }

  for (const key of Object.keys(input)) {
    if (!editableFields.has(key)) errors.push(`Unknown field: ${key}.`)
  }

  for (const field of ['title', 'author']) {
    if (!partial && !(field in input)) {
      errors.push(`${field} is required.`)
    } else if (field in input) {
      if (typeof input[field] !== 'string' || !input[field].trim()) {
        errors.push(`${field} must be a non-empty string.`)
      } else if (input[field].trim().length > stringLimits[field]) {
        errors.push(`${field} must be at most ${stringLimits[field]} characters.`)
      } else {
        value[field] = input[field].trim()
      }
    }
  }

  for (const field of ['description', 'genre', 'condition', 'coverImageUrl']) {
    if (!(field in input)) continue
    if (typeof input[field] !== 'string') {
      errors.push(`${field} must be a string.`)
      continue
    }

    const trimmed = input[field].trim()
    if (trimmed.length > stringLimits[field]) {
      errors.push(`${field} must be at most ${stringLimits[field]} characters.`)
    } else if (field === 'condition' && !validConditions.has(trimmed)) {
      errors.push('condition must be New, Like new, Good, or Fair.')
    } else if (field === 'coverImageUrl' && trimmed) {
      try {
        const url = new URL(trimmed)
        if (url.protocol !== 'https:' && url.protocol !== 'http:') {
          errors.push('coverImageUrl must use HTTP or HTTPS.')
        } else {
          value[field] = trimmed
        }
      } catch {
        errors.push('coverImageUrl must be a valid HTTP or HTTPS URL.')
      }
    } else {
      value[field] = trimmed
    }
  }

  for (const field of ['mrpPaise', 'weeklyRentPaise']) {
    if (!partial && !(field in input)) {
      errors.push(`${field} is required.`)
      continue
    }
    if (!(field in input)) continue

    const amount = input[field]
    const minimum = field === 'mrpPaise' ? 1 : 0
    if (!Number.isSafeInteger(amount) || amount < minimum) {
      errors.push(`${field} must be a whole number of paise, at least ${minimum}.`)
    } else {
      value[field] = amount
    }
  }

  if (partial && Object.keys(value).length === 0 && errors.length === 0) {
    errors.push('Provide at least one field to update.')
  }

  return { errors, value }
}
