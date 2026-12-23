import { Router } from 'express'
import mongoose from 'mongoose'
import { requireAuth, requireRole } from '../middleware/authenticate.js'
import Book from '../models/Book.js'
import Rental from '../models/Rental.js'
import { createRazorpayClient, getRazorpayCredentials, razorpayTestModeEnabled } from '../utils/razorpay.js'
import { verifyCheckoutSignature } from '../utils/paymentSignatures.js'
import { getTodayDateString, validateRentalInput } from '../utils/validateRentalInput.js'

const router = Router()
const openStatuses = ['pending', 'approved', 'collected']

function rentalIdIsValid(req, res, next) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid rental ID.' })
  }
  return next()
}

function getUpfrontTotalPaise(rental) {
  return rental.totalRentPaise + rental.mrpDepositPaise
}

function isValidPaymentReference(reference) {
  return typeof reference === 'string' && /^[a-z\d-]{6,80}$/i.test(reference.trim())
}

async function listRentals(filter) {
  const rentals = await Rental.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('book', 'available')
    .lean()
  return rentals.map(({ book, ...rental }) => ({
    ...rental,
    bookId: book?._id?.toString() || null,
    bookAvailable: Boolean(book?.available),
    paymentMethod: rental.paymentMethod || 'cash',
    paymentStatus: rental.paymentStatus || 'pending',
    depositRefundStatus: rental.depositRefundStatus || 'not_due',
  }))
}

router.get('/mine', requireAuth, requireRole('reader'), async (req, res) => {
  const rentals = await listRentals({ borrower: req.user._id })
  return res.json({ rentals })
})

router.get('/', requireAuth, requireRole('owner'), async (_req, res) => {
  const rentals = await listRentals({})
  return res.json({ rentals })
})

router.post('/', requireAuth, requireRole('reader'), async (req, res) => {
  const { errors, value } = validateRentalInput(req.body)
  if (errors.length) {
    return res.status(400).json({ error: 'Invalid borrowing request.', details: errors })
  }
  if (!mongoose.isValidObjectId(value.bookId)) {
    return res.status(400).json({ error: 'Invalid book ID.' })
  }

  const book = await Book.findById(value.bookId)
  if (!book) return res.status(404).json({ error: 'Book not found.' })
  if (!book.available) {
    return res.status(409).json({ error: 'This book is not currently available.' })
  }
  if (value.paymentMethod === 'upi_manual' && !process.env.UPI_PAYEE_ID?.trim()) {
    return res.status(400).json({ error: 'Manual UPI payments are not configured yet.' })
  }
  if (value.paymentMethod === 'razorpay' && !razorpayTestModeEnabled()) {
    return res.status(400).json({ error: 'Razorpay test checkout is not enabled.' })
  }

  const existingRequest = await Rental.exists({
    borrower: req.user._id,
    book: book._id,
    status: { $in: openStatuses },
  })
  if (existingRequest) {
    return res.status(409).json({ error: 'You already have an open request for this book.' })
  }

  const totalRentPaise = book.weeklyRentPaise * value.durationWeeks
  const upfrontTotalPaise = totalRentPaise + book.mrpPaise
  if (!Number.isSafeInteger(totalRentPaise) || !Number.isSafeInteger(upfrontTotalPaise)) {
    return res.status(400).json({ error: 'The total price is too large to calculate safely.' })
  }

  const rental = await Rental.create({
    book: book._id,
    bookTitle: book.title,
    bookAuthor: book.author,
    borrower: req.user._id,
    borrowerName: req.user.name,
    borrowerEmail: req.user.email,
    startDate: value.startDate,
    dueDate: value.dueDate,
    durationWeeks: value.durationWeeks,
    weeklyRentPaise: book.weeklyRentPaise,
    totalRentPaise,
    mrpDepositPaise: book.mrpPaise,
    paymentMethod: value.paymentMethod,
  })
  return res.status(201).json({ rental })
})

router.post('/:id/payment/submit', requireAuth, requireRole('reader'), rentalIdIsValid, async (req, res) => {
  const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : ''
  if (!isValidPaymentReference(reference)) {
    return res.status(400).json({ error: 'Enter a UPI transaction reference between 6 and 80 letters, numbers, or hyphens.' })
  }

  const rental = await Rental.findOneAndUpdate(
    {
      _id: req.params.id,
      borrower: req.user._id,
      status: 'approved',
      paymentMethod: 'upi_manual',
      paymentStatus: { $in: ['pending', 'rejected'] },
    },
    {
      $set: { paymentStatus: 'submitted', paymentReference: reference, paymentSubmittedAt: new Date() },
      $unset: { paymentVerifiedAt: 1, paymentVerifiedBy: 1 },
    },
    { new: true },
  )
  if (!rental) {
    return res.status(409).json({ error: 'Only approved UPI requests can submit or resubmit a payment reference.' })
  }
  return res.json({ rental })
})

router.post('/:id/payment/verify', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOneAndUpdate(
    {
      _id: req.params.id,
      status: 'approved',
      paymentMethod: 'upi_manual',
      paymentStatus: 'submitted',
    },
    { $set: { paymentStatus: 'paid', paymentVerifiedAt: new Date(), paymentVerifiedBy: req.user._id } },
    { new: true },
  )
  if (!rental) return res.status(409).json({ error: 'There is no submitted UPI payment to verify.' })
  return res.json({ rental })
})

router.post('/:id/payment/reject', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOneAndUpdate(
    {
      _id: req.params.id,
      status: 'approved',
      paymentMethod: 'upi_manual',
      paymentStatus: 'submitted',
    },
    { $set: { paymentStatus: 'rejected' } },
    { new: true },
  )
  if (!rental) return res.status(409).json({ error: 'There is no submitted UPI payment to reject.' })
  return res.json({ rental })
})

router.post('/:id/payment/receive-cash', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOneAndUpdate(
    {
      _id: req.params.id,
      status: 'approved',
      paymentMethod: { $in: ['cash', null] },
      paymentStatus: { $in: ['pending', null] },
    },
    { $set: { paymentStatus: 'paid', paymentVerifiedAt: new Date(), paymentVerifiedBy: req.user._id } },
    { new: true },
  )
  if (!rental) return res.status(409).json({ error: 'There is no pending cash payment to record.' })
  return res.json({ rental })
})

router.post('/:id/payment/order', requireAuth, requireRole('reader'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOne({
    _id: req.params.id,
    borrower: req.user._id,
    status: 'approved',
    paymentMethod: 'razorpay',
    paymentStatus: { $ne: 'paid' },
  })
  if (!rental) return res.status(409).json({ error: 'Only approved, unpaid Razorpay requests can be paid.' })

  let razorpay
  try {
    razorpay = createRazorpayClient()
  } catch (error) {
    return res.status(503).json({ error: error.message })
  }

  const amount = getUpfrontTotalPaise(rental)
  let order
  try {
    order = rental.razorpayOrderId
      ? await razorpay.orders.fetch(rental.razorpayOrderId)
      : await razorpay.orders.create({
          amount,
          currency: 'INR',
          receipt: `rental_${rental._id}`,
          notes: { rental_id: rental._id.toString() },
        })
  } catch (error) {
    if (error.statusCode === 401) {
      console.error('Razorpay order creation failed: the configured API credentials were rejected (HTTP 401).')
      return res.status(502).json({
        error: 'Razorpay rejected the server credentials. Check that the key ID and secret are a matching pair from Test Mode.',
      })
    }
    console.error('Razorpay order creation failed:', error.message)
    return res.status(502).json({ error: 'Razorpay could not create or retrieve the payment order. Please try again.' })
  }

  if (order.amount !== amount || order.currency !== 'INR') {
    return res.status(409).json({ error: 'The saved Razorpay order does not match this rental amount.' })
  }

  if (!rental.razorpayOrderId) {
    const saved = await Rental.findOneAndUpdate(
      { _id: rental._id, status: 'approved', paymentStatus: { $ne: 'paid' }, razorpayOrderId: { $in: [null, ''] } },
      { $set: { razorpayOrderId: order.id } },
      { new: true },
    )
    if (!saved) {
      const current = await Rental.findById(rental._id).lean()
      if (!current?.razorpayOrderId) {
        return res.status(409).json({ error: 'This payment order changed. Refresh the request and try again.' })
      }
      try {
        order = await razorpay.orders.fetch(current.razorpayOrderId)
      } catch (error) {
        console.error('Razorpay order retrieval failed:', error.message)
        return res.status(502).json({ error: 'Razorpay could not retrieve the saved payment order. Please try again.' })
      }
    }
  }

  if (order.amount !== amount || order.currency !== 'INR') {
    return res.status(409).json({ error: 'The saved Razorpay order does not match this rental amount.' })
  }

  const { keyId } = getRazorpayCredentials()
  return res.json({
    order: { id: order.id, amount: order.amount, currency: order.currency },
    keyId,
    borrower: { name: rental.borrowerName, email: rental.borrowerEmail },
  })
})

router.post('/:id/payment/confirm', requireAuth, requireRole('reader'), rentalIdIsValid, async (req, res) => {
  const { orderId, paymentId, signature } = req.body || {}
  const rental = await Rental.findOne({
    _id: req.params.id,
    borrower: req.user._id,
    status: 'approved',
    paymentMethod: 'razorpay',
  })
  if (!rental?.razorpayOrderId || orderId !== rental.razorpayOrderId) {
    return res.status(400).json({ error: 'The payment does not match this rental order.' })
  }

  let credentials
  let razorpay
  try {
    credentials = getRazorpayCredentials()
    razorpay = createRazorpayClient()
  } catch (error) {
    return res.status(503).json({ error: error.message })
  }

  if (!verifyCheckoutSignature(orderId, paymentId, signature, credentials.keySecret)) {
    return res.status(400).json({ error: 'Razorpay returned an invalid payment signature.' })
  }

  let payment
  try {
    payment = await razorpay.payments.fetch(paymentId)
  } catch (error) {
    console.error('Razorpay payment verification failed:', error.message)
    return res.status(502).json({ error: 'Razorpay could not confirm the payment status. Refresh the request and try again.' })
  }

  if (
    payment.order_id !== rental.razorpayOrderId ||
    payment.amount !== getUpfrontTotalPaise(rental) ||
    payment.currency !== 'INR' ||
    payment.status !== 'captured' ||
    payment.captured !== true
  ) {
    return res.status(409).json({ error: 'The payment has not been captured for the full rental amount yet.' })
  }

  const updated = await Rental.findOneAndUpdate(
    { _id: rental._id, status: 'approved', paymentStatus: { $ne: 'paid' }, razorpayOrderId: orderId },
    {
      $set: {
        paymentStatus: 'paid',
        paymentVerifiedAt: new Date(),
        razorpayPaymentId: payment.id,
      },
    },
    { new: true },
  )
  if (updated) return res.json({ rental: updated })

  const current = await Rental.findById(rental._id)
  if (current?.paymentStatus === 'paid' && current.razorpayPaymentId === payment.id) {
    return res.json({ rental: current })
  }
  return res.status(409).json({ error: 'This rental payment changed before it could be recorded.' })
})

router.post('/:id/payment/refresh', requireAuth, requireRole('reader'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOne({
    _id: req.params.id,
    borrower: req.user._id,
    status: 'approved',
    paymentMethod: 'razorpay',
  })
  if (!rental?.razorpayOrderId) {
    return res.status(409).json({ error: 'There is no Razorpay order to refresh for this rental.' })
  }
  if (rental.paymentStatus === 'paid') return res.json({ rental })

  let razorpay
  try {
    razorpay = createRazorpayClient()
  } catch (error) {
    return res.status(503).json({ error: error.message })
  }

  let payments
  try {
    payments = await razorpay.orders.fetchPayments(rental.razorpayOrderId)
  } catch (error) {
    console.error('Razorpay payment status refresh failed:', error.message)
    return res.status(502).json({ error: 'Razorpay could not refresh the payment status. Please try again.' })
  }

  const payment = payments.items?.find((item) =>
    item.order_id === rental.razorpayOrderId &&
    item.amount === getUpfrontTotalPaise(rental) &&
    item.currency === 'INR' &&
    item.status === 'captured' &&
    item.captured === true,
  )
  if (!payment) {
    return res.status(409).json({ error: 'Razorpay has not captured the full rental payment yet.' })
  }

  const updated = await Rental.findOneAndUpdate(
    { _id: rental._id, status: 'approved', paymentStatus: { $ne: 'paid' }, razorpayOrderId: rental.razorpayOrderId },
    {
      $set: {
        paymentStatus: 'paid',
        paymentVerifiedAt: new Date(),
        razorpayPaymentId: payment.id,
      },
    },
    { new: true },
  )
  return res.json({ rental: updated || await Rental.findById(rental._id) })
})

router.post('/:id/deposit-refund/manual', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOne({
    _id: req.params.id,
    status: 'returned',
    paymentStatus: 'paid',
    depositRefundStatus: 'pending',
  })
  if (!rental) return res.status(409).json({ error: 'Only returned rentals awaiting a deposit refund can be processed.' })
  if (!['upi_manual', 'cash'].includes(rental.paymentMethod)) {
    return res.status(409).json({ error: 'This rental requires a Razorpay deposit refund.' })
  }

  const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : ''
  if (rental.paymentMethod === 'upi_manual' && !isValidPaymentReference(reference)) {
    return res.status(400).json({ error: 'Enter the UPI refund reference between 6 and 80 letters, numbers, or hyphens.' })
  }
  if (reference && !isValidPaymentReference(reference)) {
    return res.status(400).json({ error: 'The refund reference must contain 6 to 80 letters, numbers, or hyphens.' })
  }

  const updated = await Rental.findOneAndUpdate(
    {
      _id: rental._id,
      status: 'returned',
      depositRefundStatus: 'pending',
    },
    {
      $set: {
        depositRefundStatus: 'refunded',
        depositRefundMethod: rental.paymentMethod,
        depositRefundReference: reference || undefined,
        depositRefundPaise: rental.mrpDepositPaise,
        depositRefundedAt: new Date(),
      },
    },
    { new: true },
  )
  if (!updated) return res.status(409).json({ error: 'The deposit refund was already recorded.' })
  return res.json({ rental: updated })
})

router.post('/:id/deposit-refund/razorpay', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOne({
    _id: req.params.id,
    status: 'returned',
    paymentStatus: 'paid',
    paymentMethod: 'razorpay',
    depositRefundStatus: { $in: ['pending', 'failed'] },
  })
  if (!rental?.razorpayPaymentId) {
    return res.status(409).json({ error: 'No eligible captured Razorpay payment is available for refund.' })
  }

  let credentials
  try {
    credentials = getRazorpayCredentials()
  } catch (error) {
    return res.status(503).json({ error: error.message })
  }

  const retryingConfirmedFailure = rental.depositRefundStatus === 'failed' && Boolean(rental.depositRefundId)
  const refundAttempt = (rental.depositRefundAttempt || 0) + (retryingConfirmedFailure ? 1 : 0)
  const idempotencyKey = retryingConfirmedFailure
    ? `pagepass-${rental._id.toString()}-deposit-${refundAttempt}`
    : rental.depositRefundIdempotencyKey || `pagepass-${rental._id.toString()}-deposit-${refundAttempt}`
  const claimed = await Rental.findOneAndUpdate(
    {
      _id: rental._id,
      status: 'returned',
      depositRefundStatus: { $in: ['pending', 'failed'] },
    },
    {
      $set: {
        depositRefundStatus: 'processing',
        depositRefundMethod: 'razorpay',
        depositRefundAttempt: refundAttempt,
        depositRefundIdempotencyKey: idempotencyKey,
      },
      ...(retryingConfirmedFailure
        ? {
            $unset: { depositRefundId: 1 },
            $addToSet: { depositRefundPreviousIds: rental.depositRefundId },
          }
        : {}),
    },
    { new: true },
  )
  if (!claimed) return res.status(409).json({ error: 'The deposit refund is already being processed.' })

  let response
  let refund
  try {
    response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(rental.razorpayPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
          'X-Refund-Idempotency': idempotencyKey,
        },
        body: JSON.stringify({
          amount: rental.mrpDepositPaise,
          speed: 'normal',
          receipt: `deposit_${rental._id}`,
          notes: { rental_id: rental._id.toString(), refund_type: 'mrp_deposit' },
        }),
        signal: AbortSignal.timeout(15000),
      },
    )
    refund = await response.json()
  } catch (error) {
    await Rental.updateOne(
      { _id: rental._id, depositRefundStatus: 'processing' },
      { $set: { depositRefundStatus: 'failed' } },
    )
    console.error('Razorpay deposit refund request failed:', error.message)
    return res.status(502).json({ error: 'Razorpay could not confirm the deposit refund. Retrying is safe; the same idempotency key will be reused.' })
  }

  if (
    !response.ok ||
    !refund ||
    typeof refund !== 'object' ||
    refund.payment_id !== rental.razorpayPaymentId ||
    refund.amount !== rental.mrpDepositPaise ||
    !refund.id
  ) {
    await Rental.updateOne(
      { _id: rental._id, depositRefundStatus: 'processing' },
      { $set: { depositRefundStatus: 'failed' } },
    )
    console.error('Razorpay returned an invalid deposit refund response.')
    return res.status(502).json({ error: 'Razorpay did not confirm the exact MRP deposit refund. Check the Razorpay dashboard before retrying.' })
  }

  const updated = await Rental.findOneAndUpdate(
    { _id: rental._id, depositRefundStatus: 'processing' },
    {
      $set: {
        depositRefundStatus: refund.status === 'processed' ? 'refunded' : refund.status === 'failed' ? 'failed' : 'processing',
        depositRefundId: refund.id,
        depositRefundPaise: refund.amount,
        ...(refund.status === 'processed' ? { depositRefundedAt: new Date() } : {}),
      },
    },
    { new: true },
  )
  const current = updated || await Rental.findById(rental._id)
  return res.json({ rental: current })
})

router.post('/:id/deposit-refund/refresh', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOne({
    _id: req.params.id,
    status: 'returned',
    paymentMethod: 'razorpay',
    depositRefundStatus: 'processing',
  })
  if (!rental?.depositRefundId) {
    return res.status(409).json({ error: 'This refund does not have a Razorpay refund ID to refresh yet.' })
  }

  let razorpay
  try {
    razorpay = createRazorpayClient()
  } catch (error) {
    return res.status(503).json({ error: error.message })
  }

  let refund
  try {
    refund = await razorpay.refunds.fetch(rental.depositRefundId)
  } catch (error) {
    console.error('Razorpay refund status lookup failed:', error.message)
    return res.status(502).json({ error: 'Razorpay could not refresh the refund status. Please try again.' })
  }
  if (refund.payment_id !== rental.razorpayPaymentId || refund.amount !== rental.mrpDepositPaise) {
    return res.status(409).json({ error: 'The Razorpay refund details do not match this rental deposit.' })
  }

  const status = refund.status === 'processed' ? 'refunded' : refund.status === 'failed' ? 'failed' : 'processing'
  const updated = await Rental.findOneAndUpdate(
    { _id: rental._id, depositRefundId: refund.id, depositRefundStatus: 'processing' },
    { $set: { depositRefundStatus: status, ...(status === 'refunded' ? { depositRefundedAt: new Date() } : {}) } },
    { new: true },
  )
  return res.json({ rental: updated || await Rental.findById(rental._id) })
})

router.post('/:id/cancel', requireAuth, rentalIdIsValid, async (req, res) => {
  let rental
  if (req.user.role === 'reader') {
    rental = await Rental.findOneAndUpdate(
      { _id: req.params.id, borrower: req.user._id, status: 'pending' },
      { $set: { status: 'cancelled', cancelledAt: new Date() } },
      { new: true },
    )
    if (!rental) {
      return res.status(409).json({ error: 'Only your pending requests can be cancelled.' })
    }
    return res.json({ rental })
  }

  if (req.user.role !== 'owner') {
    return res.status(403).json({ error: 'You do not have permission to cancel this request.' })
  }

  rental = await Rental.findOneAndUpdate(
    {
      _id: req.params.id,
      status: 'approved',
      paymentStatus: { $in: ['pending', 'rejected', null] },
      razorpayOrderId: { $in: [null, ''] },
    },
    { $set: { status: 'cancelled', cancelledAt: new Date() } },
    { new: true },
  )
  if (!rental) {
    return res.status(409).json({ error: 'Only an approved rental with no submitted payment or Razorpay order can be cancelled.' })
  }

  const released = await Book.updateOne(
    { _id: rental.book, available: false },
    { $set: { available: true } },
  )
  if (released.matchedCount !== 1) {
    await Rental.updateOne(
      { _id: rental._id, status: 'cancelled' },
      { $set: { status: 'approved' }, $unset: { cancelledAt: 1 } },
    )
    return res.status(409).json({ error: 'The book availability could not be released; please retry.' })
  }
  return res.json({ rental })
})

router.post('/:id/approve', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const pendingRental = await Rental.findOne({ _id: req.params.id, status: 'pending' })
  if (!pendingRental) {
    return res.status(409).json({ error: 'This request is no longer pending.' })
  }

  const reservedBook = await Book.findOneAndUpdate(
    { _id: pendingRental.book, available: true },
    { $set: { available: false } },
    { new: true },
  )
  if (!reservedBook) {
    return res.status(409).json({ error: 'This book is already reserved or unavailable.' })
  }

  const rental = await Rental.findOneAndUpdate(
    { _id: pendingRental._id, status: 'pending' },
    { $set: { status: 'approved', approvedAt: new Date() } },
    { new: true },
  )
  if (!rental) {
    await Book.updateOne(
      { _id: reservedBook._id, available: false },
      { $set: { available: true } },
    )
    return res.status(409).json({ error: 'This request changed before it could be approved.' })
  }
  return res.json({ rental })
})

router.post('/:id/decline', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const rental = await Rental.findOneAndUpdate(
    { _id: req.params.id, status: 'pending' },
    { $set: { status: 'declined', declinedAt: new Date() } },
    { new: true },
  )
  if (!rental) return res.status(409).json({ error: 'This request is no longer pending.' })
  return res.json({ rental })
})

router.post('/:id/collect', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const approvedRental = await Rental.findOne({ _id: req.params.id, status: 'approved' })
  if (!approvedRental) {
    return res.status(409).json({ error: 'Only approved rentals can be marked as collected.' })
  }
  if (approvedRental.paymentStatus !== 'paid') {
    return res.status(409).json({ error: 'Record and verify the full rental payment before pickup.' })
  }
  if (approvedRental.startDate.toISOString().slice(0, 10) > getTodayDateString()) {
    return res.status(409).json({ error: 'Pickup can only be recorded on or after the requested start date.' })
  }

  const rental = await Rental.findOneAndUpdate(
    { _id: req.params.id, status: 'approved' },
    { $set: { status: 'collected', collectedAt: new Date() } },
    { new: true },
  )
  if (!rental) return res.status(409).json({ error: 'Only approved rentals can be marked as collected.' })
  return res.json({ rental })
})

router.post('/:id/return', requireAuth, requireRole('owner'), rentalIdIsValid, async (req, res) => {
  const collectedRental = await Rental.findOne({ _id: req.params.id, status: 'collected' })
  if (!collectedRental || collectedRental.paymentStatus !== 'paid') {
    return res.status(409).json({ error: 'Only paid, collected rentals can be marked as returned.' })
  }
  const rental = await Rental.findOneAndUpdate(
    { _id: req.params.id, status: 'collected', paymentStatus: 'paid' },
    { $set: { status: 'returned', returnedAt: new Date(), depositRefundStatus: 'pending' } },
    { new: true },
  )
  if (!rental) return res.status(409).json({ error: 'Only collected rentals can be marked as returned.' })

  const released = await Book.updateOne(
    { _id: rental.book, available: false },
    { $set: { available: true } },
  )
  if (released.matchedCount !== 1) {
    await Rental.updateOne(
      { _id: rental._id, status: 'returned' },
      {
        $set: { status: 'collected', depositRefundStatus: 'not_due' },
        $unset: { returnedAt: 1 },
      },
    )
    return res.status(409).json({ error: 'The book availability could not be released; please retry.' })
  }
  return res.json({ rental })
})

export default router
