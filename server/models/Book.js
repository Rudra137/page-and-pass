import mongoose from 'mongoose'

const bookSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    author: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 600, default: '' },
    genre: { type: String, trim: true, maxlength: 50, default: '' },
    condition: {
      type: String,
      enum: ['New', 'Like new', 'Good', 'Fair'],
      default: 'Good',
    },
    coverImageUrl: { type: String, trim: true, maxlength: 500, default: '' },
    mrpPaise: { type: Number, required: true, min: 1 },
    weeklyRentPaise: { type: Number, required: true, min: 0 },
    available: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
)

export default mongoose.model('Book', bookSchema)
