import { Router } from 'express'
import mongoose from 'mongoose'
import { requireAuth, requireRole } from '../middleware/authenticate.js'
import Book from '../models/Book.js'
import Rental from '../models/Rental.js'
import { validateBookInput } from '../utils/validateBookInput.js'

const router = Router()

function sendValidationErrors(res, errors) {
  return res.status(400).json({ error: 'Invalid book details.', details: errors })
}

router.get('/', async (req, res) => {
  const filter = {}
  if (req.query.available === 'true') filter.available = true
  if (req.query.available === 'false') filter.available = false

  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : ''
  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const expression = new RegExp(escapedSearch, 'i')
    filter.$or = [{ title: expression }, { author: expression }, { genre: expression }]
  }

  const books = await Book.find(filter).sort({ createdAt: -1 }).lean()
  return res.json({ books })
})

router.post('/', requireAuth, requireRole('owner'), async (req, res) => {
  const { errors, value } = validateBookInput(req.body)
  if (errors.length) return sendValidationErrors(res, errors)

  const book = await Book.create(value)
  return res.status(201).json({ book })
})

router.patch('/:id', requireAuth, requireRole('owner'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid book ID.' })
  }

  const { errors, value } = validateBookInput(req.body, { partial: true })
  if (errors.length) return sendValidationErrors(res, errors)

  const book = await Book.findByIdAndUpdate(req.params.id, value, {
    new: true,
    runValidators: true,
  })
  if (!book) return res.status(404).json({ error: 'Book not found.' })
  return res.json({ book })
})

router.delete('/:id', requireAuth, requireRole('owner'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid book ID.' })
  }

  const hasOpenRental = await Rental.exists({
    book: req.params.id,
    status: { $in: ['pending', 'approved', 'collected'] },
  })
  if (hasOpenRental) {
    return res.status(409).json({ error: 'This book has an open borrowing request and cannot be removed.' })
  }

  const book = await Book.findByIdAndDelete(req.params.id)
  if (!book) return res.status(404).json({ error: 'Book not found.' })
  return res.status(204).end()
})

export default router
