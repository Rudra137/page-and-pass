import mongoose from 'mongoose'

const rentalSchema = new mongoose.Schema(
  {
    book: { type: mongoose.Schema.Types.ObjectId, ref: 'Book', required: true },
    bookTitle: { type: String, required: true, trim: true, maxlength: 120 },
    bookAuthor: { type: String, required: true, trim: true, maxlength: 100 },
    borrower: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    borrowerName: { type: String, required: true, trim: true, maxlength: 80 },
    borrowerEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    startDate: { type: Date, required: true },
    dueDate: { type: Date, required: true },
    durationWeeks: { type: Number, required: true, min: 1, max: 52 },
    weeklyRentPaise: { type: Number, required: true, min: 0 },
    totalRentPaise: { type: Number, required: true, min: 0 },
    mrpDepositPaise: { type: Number, required: true, min: 1 },
    paymentMethod: {
      type: String,
      enum: ['upi_manual', 'cash', 'razorpay'],
      default: 'cash',
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'submitted', 'rejected', 'paid'],
      default: 'pending',
      required: true,
    },
    paymentReference: { type: String, trim: true, maxlength: 80 },
    paymentSubmittedAt: Date,
    paymentVerifiedAt: Date,
    paymentVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    razorpayOrderId: { type: String, trim: true },
    razorpayPaymentId: { type: String, trim: true },
    depositRefundStatus: {
      type: String,
      enum: ['not_due', 'pending', 'processing', 'failed', 'refunded'],
      default: 'not_due',
      required: true,
    },
    depositRefundMethod: { type: String, enum: ['upi_manual', 'cash', 'razorpay'] },
    depositRefundReference: { type: String, trim: true, maxlength: 80 },
    depositRefundPaise: { type: Number, min: 0 },
    depositRefundId: { type: String, trim: true },
    depositRefundPreviousIds: [{ type: String, trim: true }],
    depositRefundAttempt: { type: Number, min: 0, default: 0 },
    depositRefundIdempotencyKey: { type: String, trim: true },
    depositRefundedAt: Date,
    status: {
      type: String,
      enum: ['pending', 'approved', 'collected', 'returned', 'declined', 'cancelled'],
      default: 'pending',
      required: true,
    },
    approvedAt: Date,
    collectedAt: Date,
    returnedAt: Date,
    declinedAt: Date,
    cancelledAt: Date,
  },
  { timestamps: true, versionKey: false },
)

rentalSchema.index({ borrower: 1, createdAt: -1 })
rentalSchema.index({ status: 1, createdAt: -1 })
rentalSchema.index({ book: 1, status: 1 })
rentalSchema.index({ razorpayOrderId: 1 }, { sparse: true })
rentalSchema.index({ depositRefundId: 1 }, { sparse: true })

export default mongoose.model('Rental', rentalSchema)
