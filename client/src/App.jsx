import { useEffect, useMemo, useState } from 'react'
import { apiRequest } from './api.js'
import './App.css'

const emptyBook = {
  title: '',
  author: '',
  description: '',
  genre: '',
  condition: 'Good',
  coverImageUrl: '',
  mrp: '',
  weeklyRent: '',
}

const formatInr = (paise) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(paise / 100)

const paiseToInput = (paise) => (paise / 100).toFixed(2)

function rupeesToPaise(value) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null
  const [rupees, fraction = ''] = value.split('.')
  const amount = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(amount) ? amount : null
}

function getLocalDateInputValue(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDate(dateString) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(dateString))
}

function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = resolve
    script.onerror = () => reject(new Error('Razorpay checkout could not be loaded. Check your connection and try again.'))
    document.head.appendChild(script)
  })
}

const rentalStatusLabels = {
  pending: 'Awaiting owner approval',
  approved: 'Approved - arrange pickup',
  collected: 'Borrowed',
  returned: 'Returned',
  declined: 'Declined',
  cancelled: 'Cancelled',
}

const paymentMethodLabels = {
  upi_manual: 'Manual UPI',
  cash: 'Cash',
  razorpay: 'Razorpay test checkout',
}

const paymentStatusLabels = {
  pending: 'Payment pending',
  submitted: 'UPI reference submitted',
  rejected: 'UPI reference needs review',
  paid: 'Paid',
}

const refundStatusLabels = {
  not_due: 'Deposit refund not due',
  pending: 'Deposit refund due',
  processing: 'Deposit refund processing',
  failed: 'Deposit refund needs retry',
  refunded: 'Deposit refunded',
}

function BookCover({ book }) {
  if (book.coverImageUrl) {
    return <img className="book-cover-image" src={book.coverImageUrl} alt={`Cover of ${book.title}`} />
  }

  return (
    <div className="book-cover-placeholder" aria-label={`No cover image for ${book.title}`}>
      <span className="cover-mark">PAGE<br />&amp; PASS</span>
      <span className="cover-title">{book.title}</span>
      <span className="cover-author">{book.author}</span>
    </div>
  )
}

function BookCard({ book, user, onBorrow, onEdit, onDelete }) {
  const isOwner = user?.role === 'owner'

  return (
    <article className="book-card">
      <div className="book-cover">
        <BookCover book={book} />
        <span className={`availability ${book.available ? 'is-available' : 'is-unavailable'}`}>
          <span aria-hidden="true" />
          {book.available ? 'Available' : 'Reserved'}
        </span>
      </div>
      <div className="book-card-content">
        <div className="book-meta">
          <span>{book.genre || 'Book'}</span>
          {book.condition && <span>{book.condition}</span>}
        </div>
        <h2>{book.title}</h2>
        <p className="book-author">by {book.author}</p>
        {book.description && <p className="book-description">{book.description}</p>}
        <div className="price-panel">
          <div className="weekly-price">
            <span className="price-label">Rental</span>
            <strong>{formatInr(book.weeklyRentPaise)}<small> / week</small></strong>
          </div>
          <div className="deposit-price">
            <span className="price-label">Refundable deposit</span>
            <strong>{formatInr(book.mrpPaise)}<small> · MRP</small></strong>
          </div>
        </div>
        <button
          className="borrow-button"
          type="button"
          disabled={!book.available || isOwner}
          onClick={() => onBorrow(book)}
        >
          {!book.available ? 'Currently reserved' : isOwner ? 'Owner account' : 'Request to borrow'}
          {book.available && !isOwner && <span aria-hidden="true">→</span>}
        </button>
        {isOwner && (
          <div className="book-admin-actions">
            <button type="button" onClick={() => onEdit(book)}>Edit details</button>
            <button type="button" onClick={() => onDelete(book)}>Remove</button>
          </div>
        )}
      </div>
    </article>
  )
}

function RentalRequestModal({ book, paymentConfig, paymentConfigError, onClose, onComplete }) {
  const [startDate, setStartDate] = useState(getLocalDateInputValue)
  const [durationWeeks, setDurationWeeks] = useState('1')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const weeks = Number(durationWeeks)
  const totalRentPaise = book.weeklyRentPaise * weeks
  const upfrontTotalPaise = totalRentPaise + book.mrpPaise

  async function submit(event) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      await onComplete({
        bookId: book._id,
        startDate,
        durationWeeks: weeks,
        paymentMethod,
      })
      onClose()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="auth-modal rental-modal" role="dialog" aria-modal="true" aria-labelledby="rental-title">
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close dialog">×</button>
        <p className="eyebrow">BORROWING REQUEST</p>
        <h2 id="rental-title">{book.title}</h2>
        <p className="auth-intro">Choose when you’d like to start and how many weeks you need it.</p>
        <form className="auth-form" onSubmit={submit}>
          <label>
            Requested start date
            <input
              type="date"
              min={getLocalDateInputValue()}
              required
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </label>
          <label>
            Rental duration (weeks)
            <input
              type="number"
              min="1"
              max="52"
              step="1"
              required
              value={durationWeeks}
              onChange={(event) => setDurationWeeks(event.target.value)}
            />
          </label>
          <fieldset className="payment-method-picker">
            <legend>Preferred payment method</legend>
            {paymentConfig?.upiPayeeId && (
              <label className="payment-method-option">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="upi_manual"
                  checked={paymentMethod === 'upi_manual'}
                  onChange={() => setPaymentMethod('upi_manual')}
                />
                <span>UPI transfer — owner verifies the UTR</span>
              </label>
            )}
            <label className="payment-method-option">
              <input
                type="radio"
                name="paymentMethod"
                value="cash"
                checked={paymentMethod === 'cash'}
                onChange={() => setPaymentMethod('cash')}
              />
              <span>Cash — owner records receipt at pickup</span>
            </label>
            {paymentConfig?.razorpay?.enabled && (
              <label className="payment-method-option">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="razorpay"
                  checked={paymentMethod === 'razorpay'}
                  onChange={() => setPaymentMethod('razorpay')}
                />
                <span>Razorpay test checkout</span>
              </label>
            )}
          </fieldset>
          <div className="rental-quote">
            <div><span>Rental ({formatInr(book.weeklyRentPaise)} × {weeks} weeks)</span><strong>{formatInr(totalRentPaise)}</strong></div>
            <div><span>Refundable deposit (MRP)</span><strong>{formatInr(book.mrpPaise)}</strong></div>
            <div className="quote-total"><span>Estimated amount if approved</span><strong>{formatInr(upfrontTotalPaise)}</strong></div>
          </div>
          <p className="rental-policy">
            Payment is arranged only after owner approval. The full rental amount and MRP deposit must be recorded before pickup.
            The deposit is refunded after the returned book is inspected.
          </p>
          {paymentConfigError && <p className="form-error" role="alert">{paymentConfigError}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="form-submit" type="submit" disabled={submitting}>
            {submitting ? 'Sending request…' : 'Send borrowing request'}
          </button>
        </form>
      </section>
    </div>
  )
}

function RentalDashboard({
  user,
  rentals,
  loading,
  error,
  paymentConfig,
  onAction,
  onPaymentAction,
  onRazorpayPay,
  onRetry,
}) {
  const [actionError, setActionError] = useState('')
  const [busyRentalId, setBusyRentalId] = useState('')
  const [paymentReferences, setPaymentReferences] = useState({})
  const [refundReferences, setRefundReferences] = useState({})
  const isOwner = user.role === 'owner'

  async function runAction(rental, action) {
    setBusyRentalId(rental._id)
    setActionError('')
    try {
      await onAction(rental, action)
    } catch (requestError) {
      setActionError(requestError.message)
    } finally {
      setBusyRentalId('')
    }
  }

  async function runPaymentAction(rental, action, payload = {}) {
    setBusyRentalId(rental._id)
    setActionError('')
    try {
      await onPaymentAction(rental, action, payload)
    } catch (requestError) {
      setActionError(requestError.message)
    } finally {
      setBusyRentalId('')
    }
  }

  async function runRazorpayPay(rental) {
    setBusyRentalId(rental._id)
    setActionError('')
    try {
      await onRazorpayPay(rental)
    } catch (requestError) {
      setActionError(requestError.message)
    } finally {
      setBusyRentalId('')
    }
  }

  return (
    <section className="rental-dashboard" id="my-rentals">
      <div className="rental-dashboard-heading">
        <div>
          <p className="eyebrow">{isOwner ? 'OWNER WORKSPACE' : 'YOUR READING LIST'}</p>
          <h2>{isOwner ? 'Borrowing requests' : 'Your borrowing requests'}</h2>
        </div>
        <button className="editor-cancel" type="button" onClick={onRetry}>Refresh</button>
      </div>
      {actionError && <p className="admin-error" role="alert">{actionError}</p>}
      {loading && <p className="rental-empty" role="status">Loading borrowing activity…</p>}
      {!loading && error && (
        <div className="rental-empty error-panel" role="alert">
          <p>{error}</p>
          <button type="button" onClick={onRetry}>Try again</button>
        </div>
      )}
      {!loading && !error && rentals.length === 0 && (
        <p className="rental-empty">
          {isOwner ? 'No borrowing requests yet.' : 'You have not requested a book yet.'}
        </p>
      )}
      {!loading && !error && rentals.length > 0 && (
        <div className="rental-list">
          {rentals.map((rental) => (
            <article className="rental-row" key={rental._id}>
              <div className="rental-row-main">
                <div className="rental-title-line">
                  <h3>{rental.bookTitle}</h3>
                  <span className={`rental-status status-${rental.status}`}>
                    {rentalStatusLabels[rental.status]}
                  </span>
                </div>
                <p className="rental-author">by {rental.bookAuthor}</p>
                {isOwner && (
                  <p className="rental-borrower">
                    Requested by {rental.borrowerName} · {rental.borrowerEmail}
                  </p>
                )}
                <div className="rental-facts">
                  <span>Starts {formatDate(rental.startDate)}</span>
                  <span>Return by {formatDate(rental.dueDate)}</span>
                  <span>{rental.durationWeeks} {rental.durationWeeks === 1 ? 'week' : 'weeks'}</span>
                </div>
                <div className="rental-payment-info">
                  <span>{paymentMethodLabels[rental.paymentMethod] || paymentMethodLabels.cash}</span>
                  <strong>{paymentStatusLabels[rental.paymentStatus] || paymentStatusLabels.pending}</strong>
                  {rental.paymentReference && <small>UPI reference: {rental.paymentReference}</small>}
                  {!isOwner && rental.status === 'approved' && rental.paymentMethod === 'upi_manual' && (
                    <>
                      <p>
                        Transfer {formatInr(rental.totalRentPaise + rental.mrpDepositPaise)} to
                        {' '}{paymentConfig?.upiPayeeName || 'the owner'} ({paymentConfig?.upiPayeeId}).
                        The owner will verify your UTR.
                      </p>
                      {['pending', 'rejected'].includes(rental.paymentStatus) && (
                        <form className="rental-inline-form" onSubmit={(event) => {
                          event.preventDefault()
                          runPaymentAction(rental, 'submit-upi', { reference: paymentReferences[rental._id] || '' })
                        }}>
                          <label>
                            UPI transaction reference / UTR
                            <input
                              required
                              minLength="6"
                              maxLength="80"
                              pattern="[A-Za-z0-9-]{6,80}"
                              value={paymentReferences[rental._id] || ''}
                              onChange={(event) => setPaymentReferences((current) => ({ ...current, [rental._id]: event.target.value }))}
                            />
                          </label>
                          <button type="submit" disabled={busyRentalId === rental._id}>Submit UTR</button>
                        </form>
                      )}
                    </>
                  )}
                  {!isOwner && rental.status === 'approved' && rental.paymentMethod === 'cash' && rental.paymentStatus !== 'paid' && (
                    <p>Pay the full amount in cash at pickup. The owner must record receipt before handing over the book.</p>
                  )}
                  {!isOwner && rental.status === 'approved' && rental.paymentMethod === 'razorpay' && rental.paymentStatus !== 'paid' && (
                    <>
                      {!paymentConfig?.razorpay?.enabled && (
                        <p>Razorpay test checkout is not configured. Contact the library owner to arrange payment.</p>
                      )}
                      <button
                        type="button"
                        disabled={busyRentalId === rental._id || !paymentConfig?.razorpay?.enabled}
                        onClick={() => runRazorpayPay(rental)}
                      >
                        Pay {formatInr(rental.totalRentPaise + rental.mrpDepositPaise)} with Razorpay test checkout
                      </button>
                      {rental.razorpayOrderId && (
                        <button
                          type="button"
                          disabled={busyRentalId === rental._id}
                          onClick={() => runPaymentAction(rental, 'refresh-payment')}
                        >
                          Check payment status
                        </button>
                      )}
                    </>
                  )}
                  {isOwner && rental.status === 'approved' && rental.paymentMethod === 'cash' && rental.paymentStatus === 'pending' && (
                    <button
                      type="button"
                      disabled={busyRentalId === rental._id}
                      onClick={() => runPaymentAction(rental, 'receive-cash')}
                    >
                      Record cash received
                    </button>
                  )}
                  {isOwner && rental.status === 'approved' && rental.paymentMethod === 'upi_manual' && rental.paymentStatus === 'submitted' && (
                    <div className="rental-payment-controls">
                      <button
                        type="button"
                        disabled={busyRentalId === rental._id}
                        onClick={() => runPaymentAction(rental, 'verify-upi')}
                      >
                        Verify UPI payment
                      </button>
                      <button
                        type="button"
                        disabled={busyRentalId === rental._id}
                        onClick={() => runPaymentAction(rental, 'reject-upi')}
                      >
                        Reject reference
                      </button>
                    </div>
                  )}
                  {isOwner && rental.status === 'returned' && rental.depositRefundStatus !== 'refunded' && (
                    <>
                      <strong>{refundStatusLabels[rental.depositRefundStatus] || refundStatusLabels.pending}</strong>
                      {rental.paymentMethod === 'razorpay' && ['pending', 'failed'].includes(rental.depositRefundStatus) && (
                        <button
                          type="button"
                          disabled={busyRentalId === rental._id}
                          onClick={() => runPaymentAction(rental, 'refund-razorpay')}
                        >
                          Refund MRP deposit with Razorpay
                        </button>
                      )}
                      {rental.paymentMethod === 'razorpay' && rental.depositRefundStatus === 'processing' && rental.depositRefundId && (
                        <button
                          type="button"
                          disabled={busyRentalId === rental._id}
                          onClick={() => runPaymentAction(rental, 'refresh-refund')}
                        >
                          Refresh refund status
                        </button>
                      )}
                      {['upi_manual', 'cash'].includes(rental.paymentMethod) && rental.depositRefundStatus === 'pending' && (
                        <form className="rental-inline-form" onSubmit={(event) => {
                          event.preventDefault()
                          runPaymentAction(rental, 'refund-manual', { reference: refundReferences[rental._id] || '' })
                        }}>
                          {rental.paymentMethod === 'upi_manual' && (
                            <label>
                              Refund UPI reference / UTR
                              <input
                                required
                                minLength="6"
                                maxLength="80"
                                pattern="[A-Za-z0-9-]{6,80}"
                                value={refundReferences[rental._id] || ''}
                                onChange={(event) => setRefundReferences((current) => ({ ...current, [rental._id]: event.target.value }))}
                              />
                            </label>
                          )}
                          <button type="submit" disabled={busyRentalId === rental._id}>
                            Record {formatInr(rental.mrpDepositPaise)} deposit refund
                          </button>
                        </form>
                      )}
                      {rental.paymentMethod === 'razorpay' && rental.depositRefundStatus === 'processing' && !rental.depositRefundId && (
                        <p>Waiting for Razorpay to confirm. You can safely retry if the request failed; duplicate refunds are prevented.</p>
                      )}
                    </>
                  )}
                  {!isOwner && rental.status === 'returned' && rental.depositRefundStatus !== 'refunded' && (
                    <strong>{refundStatusLabels[rental.depositRefundStatus] || refundStatusLabels.pending}</strong>
                  )}
                  {rental.status === 'returned' && rental.depositRefundStatus === 'refunded' && (
                    <small>
                      Refunded {formatInr(rental.depositRefundPaise ?? rental.mrpDepositPaise)}
                      {rental.depositRefundReference ? ` · Ref: ${rental.depositRefundReference}` : ''}
                    </small>
                  )}
                </div>
              </div>
              <div className="rental-amounts">
                <div><span>Rental total</span><strong>{formatInr(rental.totalRentPaise)}</strong></div>
                <div><span>Refundable MRP deposit</span><strong>{formatInr(rental.mrpDepositPaise)}</strong></div>
              </div>
              <div className="rental-actions">
                {isOwner && rental.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={busyRentalId === rental._id || !rental.bookAvailable}
                      onClick={() => runAction(rental, 'approve')}
                    >
                      Approve
                    </button>
                    <button type="button" disabled={busyRentalId === rental._id} onClick={() => runAction(rental, 'decline')}>
                      Decline
                    </button>
                  </>
                )}
                {isOwner && rental.status === 'approved' && (
                  <>
                    <button
                      type="button"
                      disabled={busyRentalId === rental._id || rental.paymentStatus !== 'paid' || rental.startDate.slice(0, 10) > getLocalDateInputValue()}
                      onClick={() => runAction(rental, 'collect')}
                    >
                      Mark picked up
                    </button>
                    {['pending', 'rejected'].includes(rental.paymentStatus) && !rental.razorpayOrderId && (
                      <button type="button" disabled={busyRentalId === rental._id} onClick={() => runAction(rental, 'cancel')}>Cancel reservation</button>
                    )}
                    {rental.startDate.slice(0, 10) > getLocalDateInputValue() && (
                      <span className="rental-note">Pickup can be recorded from {formatDate(rental.startDate)}.</span>
                    )}
                    {rental.paymentStatus !== 'paid' && (
                      <span className="rental-note">Full payment must be verified before pickup.</span>
                    )}
                  </>
                )}
                {isOwner && rental.status === 'collected' && (
                  <button type="button" disabled={busyRentalId === rental._id} onClick={() => runAction(rental, 'return')}>Mark inspected and returned</button>
                )}
                {!isOwner && rental.status === 'pending' && (
                  <button type="button" disabled={busyRentalId === rental._id} onClick={() => runAction(rental, 'cancel')}>Cancel request</button>
                )}
                {isOwner && rental.status === 'pending' && !rental.bookAvailable && (
                  <span className="rental-conflict">Another request has reserved this book.</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="rental-footnote">The full rental amount is due before pickup. The refundable MRP deposit is returned after owner inspection.</p>
    </section>
  )
}

function AuthModal({ mode, onClose, onComplete }) {
  const [activeMode, setActiveMode] = useState(mode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    function closeOnEscape(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  async function submit(event) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const path = activeMode === 'register' ? '/api/auth/register' : '/api/auth/login'
      const body = activeMode === 'register' ? { name, email, password } : { email, password }
      const result = await apiRequest(path, { method: 'POST', body: JSON.stringify(body) })
      onComplete(result.user)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close dialog">×</button>
        <p className="eyebrow">{activeMode === 'register' ? 'JOIN THE SHELF' : 'WELCOME BACK'}</p>
        <h2 id="auth-title">{activeMode === 'register' ? 'Make yourself at home.' : 'Good to see you again.'}</h2>
        <p className="auth-intro">
          {activeMode === 'register'
            ? 'Create a reader account to keep track of your library activity.'
            : 'Sign in to your Page & Pass account.'}
        </p>
        <form onSubmit={submit} className="auth-form">
          {activeMode === 'register' && (
            <label>
              Your name
              <input autoComplete="name" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <label>
            Email address
            <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={activeMode === 'register' ? 'new-password' : 'current-password'}
              minLength={activeMode === 'register' ? 12 : undefined}
              maxLength={72}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {activeMode === 'register' && <small>Use at least 12 characters.</small>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="form-submit" type="submit" disabled={submitting}>
            {submitting ? 'Please wait…' : activeMode === 'register' ? 'Create reader account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          {activeMode === 'register' ? 'Already have an account?' : 'New to the library?'}
          <button
            type="button"
            onClick={() => {
              setActiveMode(activeMode === 'register' ? 'login' : 'register')
              setError('')
            }}
          >
            {activeMode === 'register' ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </section>
    </div>
  )
}

function BookEditor({ book, onCancel, onSave }) {
  const [form, setForm] = useState(book || emptyBook)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function updateField(event) {
    const { name, value, type, checked } = event.target
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  async function submit(event) {
    event.preventDefault()
    const mrpPaise = rupeesToPaise(form.mrp)
    const weeklyRentPaise = rupeesToPaise(form.weeklyRent)
    if (mrpPaise === null || mrpPaise < 1) {
      setError('Enter an MRP greater than ₹0, with up to two decimal places.')
      return
    }
    if (weeklyRentPaise === null) {
      setError('Enter a weekly rent of ₹0 or more, with up to two decimal places.')
      return
    }

    setSaving(true)
    setError('')
    try {
      const payload = {
        title: form.title,
        author: form.author,
        description: form.description,
        genre: form.genre,
        condition: form.condition,
        coverImageUrl: form.coverImageUrl,
        mrpPaise,
        weeklyRentPaise,
      }
      await onSave(payload)
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="book-editor" onSubmit={submit}>
      <div className="editor-heading">
        <div>
          <p className="eyebrow">OWNER TOOLS</p>
          <h3>{book ? 'Edit book details' : 'Add a book to the shelf'}</h3>
        </div>
        <button className="editor-cancel" type="button" onClick={onCancel}>Cancel</button>
      </div>
      <div className="editor-grid">
        <label>Book title<input name="title" value={form.title} onChange={updateField} required maxLength={120} /></label>
        <label>Author<input name="author" value={form.author} onChange={updateField} required maxLength={100} /></label>
        <label>Genre<input name="genre" value={form.genre} onChange={updateField} maxLength={50} /></label>
        <label>Condition
          <select name="condition" value={form.condition} onChange={updateField}>
            {['New', 'Like new', 'Good', 'Fair'].map((condition) => <option key={condition}>{condition}</option>)}
          </select>
        </label>
        <label>MRP / refundable deposit (₹)<input name="mrp" type="number" min="0.01" step="0.01" value={form.mrp} onChange={updateField} required /></label>
        <label>Weekly rental (₹)<input name="weeklyRent" type="number" min="0" step="0.01" value={form.weeklyRent} onChange={updateField} required /></label>
        <label className="editor-wide">Cover image URL (optional)<input name="coverImageUrl" type="url" value={form.coverImageUrl} onChange={updateField} maxLength={500} /></label>
        <label className="editor-wide">Description<textarea name="description" rows="2" value={form.description} onChange={updateField} maxLength={600} /></label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="form-submit editor-submit" type="submit" disabled={saving}>
        {saving ? 'Saving…' : book ? 'Save changes' : 'Add book'}
      </button>
    </form>
  )
}

function App() {
  const [books, setBooks] = useState([])
  const [search, setSearch] = useState('')
  const [showAvailableOnly, setShowAvailableOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [user, setUser] = useState(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [authMode, setAuthMode] = useState('')
  const [showBookEditor, setShowBookEditor] = useState(false)
  const [editingBook, setEditingBook] = useState(null)
  const [adminError, setAdminError] = useState('')
  const [rentals, setRentals] = useState([])
  const [rentalsLoading, setRentalsLoading] = useState(false)
  const [rentalsError, setRentalsError] = useState('')
  const [rentalReloadKey, setRentalReloadKey] = useState(0)
  const [requestBook, setRequestBook] = useState(null)
  const [paymentConfig, setPaymentConfig] = useState({
    upiPayeeId: '',
    upiPayeeName: '',
    razorpay: { enabled: false },
  })
  const [paymentConfigError, setPaymentConfigError] = useState('')

  useEffect(() => {
    let active = true
    async function loadPaymentConfig() {
      try {
        const config = await apiRequest('/api/payments/config')
        if (active) setPaymentConfig(config)
      } catch {
        if (active) setPaymentConfigError('Payment options could not be loaded. Cash remains available; refresh before choosing another method.')
      }
    }
    loadPaymentConfig()
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    async function loadSession() {
      try {
        const result = await apiRequest('/api/auth/me')
        if (active) setUser(result.user)
      } catch (sessionLoadError) {
        if (active && !sessionLoadError.message.includes('sign in')) {
          setSessionError('Account status could not be checked. Refresh to try again.')
        }
      } finally {
        if (active) setSessionLoading(false)
      }
    }
    loadSession()
    return () => { active = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    async function loadBooks() {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest('/api/books', { signal: controller.signal })
        setBooks(data.books)
      } catch (loadError) {
        if (loadError.name !== 'AbortError') {
          setError(loadError.message || 'The book catalog could not be loaded.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadBooks()
    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => {
    if (!user) {
      setRentals([])
      setRentalsLoading(false)
      setRentalsError('')
      return undefined
    }

    const controller = new AbortController()
    async function loadRentals() {
      setRentalsLoading(true)
      setRentalsError('')
      try {
        const path = user.role === 'owner' ? '/api/rentals' : '/api/rentals/mine'
        const result = await apiRequest(path, { signal: controller.signal })
        setRentals(result.rentals)
      } catch (loadError) {
        if (loadError.name !== 'AbortError') setRentalsError(loadError.message)
      } finally {
        if (!controller.signal.aborted) setRentalsLoading(false)
      }
    }

    loadRentals()
    return () => controller.abort()
  }, [user, rentalReloadKey])

  const visibleBooks = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase()
    return books.filter((book) => {
      const matchesSearch =
        !normalizedSearch ||
        `${book.title} ${book.author} ${book.genre || ''}`.toLocaleLowerCase().includes(normalizedSearch)
      return matchesSearch && (!showAvailableOnly || book.available)
    })
  }, [books, search, showAvailableOnly])

  async function saveBook(payload) {
    const path = editingBook ? `/api/books/${editingBook._id}` : '/api/books'
    const result = await apiRequest(path, {
      method: editingBook ? 'PATCH' : 'POST',
      body: JSON.stringify(payload),
    })
    setBooks((current) => editingBook
      ? current.map((item) => item._id === result.book._id ? result.book : item)
      : [result.book, ...current])
    setEditingBook(null)
    setShowBookEditor(false)
    setAdminError('')
  }

  async function removeBook(book) {
    if (!window.confirm(`Remove "${book.title}" from the catalog?`)) return
    try {
      await apiRequest(`/api/books/${book._id}`, { method: 'DELETE' })
      setBooks((current) => current.filter((item) => item._id !== book._id))
    } catch (removeError) {
      setAdminError(removeError.message)
    }
  }

  function startBorrowRequest(book) {
    if (user?.role === 'reader') {
      setRequestBook(book)
    } else if (!user) {
      setAuthMode('login')
    }
  }

  async function submitBorrowRequest(payload) {
    await apiRequest('/api/rentals', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    setRentalReloadKey((key) => key + 1)
  }

  async function runRentalAction(rental, action) {
    await apiRequest(`/api/rentals/${rental._id}/${action}`, { method: 'POST' })
    setRentalReloadKey((key) => key + 1)
    setReloadKey((key) => key + 1)
  }

  async function runPaymentAction(rental, action, payload = {}) {
    const paths = {
      'submit-upi': 'payment/submit',
      'verify-upi': 'payment/verify',
      'reject-upi': 'payment/reject',
      'receive-cash': 'payment/receive-cash',
      'refresh-payment': 'payment/refresh',
      'refund-manual': 'deposit-refund/manual',
      'refund-razorpay': 'deposit-refund/razorpay',
      'refresh-refund': 'deposit-refund/refresh',
    }
    const options = { method: 'POST' }
    if (Object.hasOwn(payload, 'reference')) options.body = JSON.stringify(payload)
    await apiRequest(`/api/rentals/${rental._id}/${paths[action]}`, options)
    setRentalReloadKey((key) => key + 1)
  }

  async function payRazorpay(rental) {
    const { order, keyId, borrower } = await apiRequest(`/api/rentals/${rental._id}/payment/order`, {
      method: 'POST',
    })
    await loadRazorpayCheckout()
    await new Promise((resolve, reject) => {
      let completed = false
      function settle(callback, value) {
        if (completed) return
        completed = true
        callback(value)
      }

      const checkout = new window.Razorpay({
        key: keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.id,
        name: 'Page & Pass',
        description: `Borrowing ${rental.bookTitle}`,
        prefill: borrower,
        theme: { color: '#315b4c' },
        handler: async (result) => {
          try {
            await apiRequest(`/api/rentals/${rental._id}/payment/confirm`, {
              method: 'POST',
              body: JSON.stringify({
                orderId: result.razorpay_order_id,
                paymentId: result.razorpay_payment_id,
                signature: result.razorpay_signature,
              }),
            })
            setRentalReloadKey((key) => key + 1)
            settle(resolve)
          } catch (verificationError) {
            settle(reject, verificationError)
          }
        },
        modal: {
          ondismiss: () => settle(reject, new Error('Checkout closed before completing payment.')),
        },
      })
      checkout.on('payment.failed', (event) => {
        settle(reject, new Error(event.error?.description || 'Razorpay could not complete the payment.'))
      })
      checkout.open()
    })
  }

  async function signOut() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
      setUser(null)
    } catch (signOutError) {
      setSessionError(signOutError.message)
    }
  }

  return (
    <div className="site-shell">
      <header className="site-header">
        <a className="brand" href="/" aria-label="Page and Pass home">
          <span className="brand-icon" aria-hidden="true">P</span>
          <span>page<span className="brand-amp">&amp;</span>pass</span>
        </a>
        <nav className="header-nav" aria-label="Main navigation">
          <a className="active" href="#catalog">The collection</a>
          <a href="#how-it-works">How it works</a>
        </nav>
        <div className="account-actions">
          {sessionError && <span className="session-error" role="alert">{sessionError}</span>}
          {user ? (
            <>
              <span className="account-name">{user.name}</span>
              <button className="account-button" type="button" onClick={signOut}>Sign out</button>
            </>
          ) : !sessionLoading && (
            <>
              <button className="account-button" type="button" onClick={() => setAuthMode('login')}>Sign in</button>
              <button className="account-button account-primary" type="button" onClick={() => setAuthMode('register')}>Join the shelf</button>
            </>
          )}
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow"><span /> A NEIGHBOURHOOD BOOKSHELF</p>
            <h1>Good books<br />deserve <em>another life.</em></h1>
            <p className="hero-description">
              Request a favourite for a few weeks. See the weekly rental and
              refundable MRP deposit before your request goes to the owner.
            </p>
            <a className="hero-cta" href="#catalog">Find your next read <span aria-hidden="true">↓</span></a>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="art-sun" />
            <div className="art-book art-book-one"><span>THE<br />LONG<br />WAY HOME</span></div>
            <div className="art-book art-book-two"><span>GROW<br />SLOW</span></div>
            <div className="art-book art-book-three"><span>SMALL<br />WONDERS</span></div>
            <div className="art-plant"><i /><i /><i /><b /></div>
            <div className="art-shelf" />
            <p>take a book.<br />leave it ready for the next.</p>
          </div>
          <div className="hero-note"><span>01</span> READ MORE, OWN LESS</div>
        </section>

        {user && (
          <RentalDashboard
            user={user}
            rentals={rentals}
            loading={rentalsLoading}
            error={rentalsError}
            paymentConfig={paymentConfig}
            onAction={runRentalAction}
            onPaymentAction={runPaymentAction}
            onRazorpayPay={payRazorpay}
            onRetry={() => setRentalReloadKey((key) => key + 1)}
          />
        )}

        <section className="catalog-section" id="catalog">
          <div className="section-heading">
            <div>
              <p className="eyebrow">THE HOME LIBRARY</p>
              <h2>A shelf worth <em>exploring.</em></h2>
            </div>
            <div className="section-heading-actions">
              <p className="section-intro">Hand-picked reads, ready for a new set of hands.</p>
              {user?.role === 'owner' && !showBookEditor && (
                <button className="add-book-button" type="button" onClick={() => {
                  setEditingBook(null)
                  setShowBookEditor(true)
                  setAdminError('')
                }}>+ Add a book</button>
              )}
            </div>
          </div>

          {user?.role === 'owner' && showBookEditor && (
            <BookEditor
              key={editingBook?._id || 'new-book'}
              book={editingBook ? {
                ...editingBook,
                mrp: paiseToInput(editingBook.mrpPaise),
                weeklyRent: paiseToInput(editingBook.weeklyRentPaise),
              } : emptyBook}
              onCancel={() => {
                setShowBookEditor(false)
                setEditingBook(null)
              }}
              onSave={saveBook}
            />
          )}
          {adminError && <p className="admin-error" role="alert">{adminError}</p>}

          <div className="catalog-toolbar">
            <label className="search-box">
              <span className="search-icon" aria-hidden="true">⌕</span>
              <span className="sr-only">Search books</span>
              <input
                type="search"
                placeholder="Search title, author or genre"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <kbd>/</kbd>
            </label>
            <label className="available-toggle">
              <input
                type="checkbox"
                checked={showAvailableOnly}
                onChange={(event) => setShowAvailableOnly(event.target.checked)}
              />
              <span className="toggle-track"><span /></span>
              Available now
            </label>
          </div>

          {loading && <div className="message-panel" role="status">Finding books on the shelf…</div>}
          {!loading && error && (
            <div className="message-panel error-panel" role="alert">
              <p>{error}</p>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button>
            </div>
          )}
          {!loading && !error && visibleBooks.length > 0 && (
            <div className="book-grid">
              {visibleBooks.map((book) => (
                <BookCard
                  key={book._id}
                  book={book}
                  user={user}
                  onBorrow={startBorrowRequest}
                  onEdit={(selectedBook) => {
                    setEditingBook(selectedBook)
                    setShowBookEditor(true)
                    setAdminError('')
                  }}
                  onDelete={removeBook}
                />
              ))}
            </div>
          )}
          {!loading && !error && visibleBooks.length === 0 && (
            <div className="empty-state">
              <span aria-hidden="true">✳</span>
              <h3>{books.length === 0 ? 'The shelf is waiting.' : 'No books found.'}</h3>
              <p>
                {books.length === 0
                  ? 'Books added to the catalog will show up here.'
                  : 'Try a different search, or turn off the availability filter.'}
              </p>
              {search && <button type="button" onClick={() => setSearch('')}>Clear search</button>}
            </div>
          )}
        </section>

        <section className="how-section" id="how-it-works">
          <div className="how-heading">
            <p className="eyebrow">SIMPLE, LIKE A GOOD STORY</p>
            <h2>Borrow with <em>peace of mind.</em></h2>
          </div>
          <div className="how-steps">
            <article><span>01</span><h3>Choose a book</h3><p>Pick something you’d love to read from the home library.</p></article>
            <article><span>02</span><h3>Request your dates</h3><p>Choose a start date and number of weeks. The owner reviews each request.</p></article>
            <article><span>03</span><h3>Arrange pickup + return</h3><p>After approval, coordinate pickup and return directly with the owner.</p></article>
          </div>
          <p className="policy-note">Payment is due before pickup. The MRP deposit is refunded after the owner inspects the returned book.</p>
        </section>
      </main>

      <footer className="site-footer">
        <a className="brand" href="/" aria-label="Page and Pass home">
          <span className="brand-icon" aria-hidden="true">P</span>
          <span>page<span className="brand-amp">&amp;</span>pass</span>
        </a>
        <p>A small library with room for everyone.</p>
        <span>MADE FOR READERS, SHARED WITH CARE</span>
      </footer>
      {authMode && (
        <AuthModal
          key={authMode}
          mode={authMode}
          onClose={() => setAuthMode('')}
          onComplete={(signedInUser) => {
            setUser(signedInUser)
            setAuthMode('')
            setSessionError('')
          }}
        />
      )}
      {requestBook && (
        <RentalRequestModal
          book={requestBook}
          paymentConfig={paymentConfig}
          paymentConfigError={paymentConfigError}
          onClose={() => setRequestBook(null)}
          onComplete={submitBorrowRequest}
        />
      )}
    </div>
  )
}

export default App
