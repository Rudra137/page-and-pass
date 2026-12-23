import 'dotenv/config'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import User from '../models/User.js'
import { validateRegistrationInput } from '../utils/validateAuthInput.js'

const registration = validateRegistrationInput({
  name: process.env.OWNER_NAME,
  email: process.env.OWNER_EMAIL,
  password: process.env.OWNER_PASSWORD,
})

if (registration.errors.length) {
  console.error('Set valid OWNER_NAME, OWNER_EMAIL, and OWNER_PASSWORD values in server/.env.')
  process.exitCode = 1
} else {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI must be set.')
    await mongoose.connect(process.env.MONGODB_URI)
    if (await User.exists({ role: 'owner' })) {
      throw new Error('An owner account already exists; refusing to create another.')
    }
    if (await User.exists({ email: registration.value.email })) {
      throw new Error('That email is already registered; use a different owner email.')
    }

    await User.create({
      name: registration.value.name,
      email: registration.value.email,
      passwordHash: await bcrypt.hash(registration.value.password, 12),
      role: 'owner',
    })
    console.log(`Owner account created for ${registration.value.email}.`)
  } catch (error) {
    console.error(`Owner account creation failed: ${error.message}`)
    process.exitCode = 1
  } finally {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect()
  }
}
