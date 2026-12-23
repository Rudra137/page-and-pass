# Page & Pass

A personal book-lending catalog built with React, Express, and MongoDB. Book pages show the weekly rental price separately from an upfront refundable deposit equal to the book's MRP.

## Requirements

- Node.js 22 or later
- MongoDB (local or MongoDB Atlas)

## Configure and run locally

1. In `server`, copy `.env.example` to `.env`.
2. Set `MONGODB_URI` to your database, and set `SESSION_SECRET` to a random secret of at least 32 bytes. Keep `.env` private and out of source control.
3. Configure the initial owner account in `server\.env`:

   ```dotenv
   OWNER_NAME=Library Owner
   OWNER_EMAIL=you@example.com
   OWNER_PASSWORD=choose-a-unique-password-of-at-least-12-characters
   ```

4. Create the owner account once:

   ```powershell
   cd server
   npm install
   npm run create-owner
   ```

   The command refuses to create a second owner. Public registration creates reader accounts only; it cannot assign the owner role.

5. In one terminal, start the API:

   ```powershell
   cd server
   npm run dev
   ```

6. In a second terminal, start the frontend:

   ```powershell
   cd client
   npm install
   npm run dev
   ```

7. Open the Vite URL printed in the client terminal (usually `http://localhost:5173`).

The client sends `/api` requests through the Vite development proxy to Express on port 5000. The API allows browser write requests only from the configured `CLIENT_ORIGIN`. Add additional trusted origins as a comma-separated list if needed.

## Stage 2: accounts and catalog management

- Visitors can browse/search the catalog and create reader accounts.
- Accounts use bcrypt password hashes; passwords are never returned by the API.
- Sessions use a signed JWT in an `HttpOnly`, `SameSite=Lax` cookie with a seven-day expiry. The browser does not store the token in local storage.
- The owner signs in through the same form and can add, edit, and remove books. All book mutations require a valid owner session on the server.
- Auth endpoints are rate-limited. Requests that change data must include an allowed `Origin`, providing an additional CSRF check.
- Owner creation is a one-time server-side setup command, not a public registration option.

For production, set `NODE_ENV=production` so session cookies are `Secure`, use HTTPS, set a strong `SESSION_SECRET`, and configure `CLIENT_ORIGIN` to the exact frontend origin. If frontend and API are on different sites, configure `COOKIE_SAME_SITE=none` and HTTPS for both; the API still restricts mutation requests to configured origins.

## AWS staging deployment

The root `Dockerfile` builds the React client and runs it with the Express API on one origin. This keeps browser API requests and the `HttpOnly` session cookie on the same HTTPS site. The container listens on port `8080`; use `/api/health` as the service health-check path.

Build the image from the project root:

```powershell
docker build -t page-and-pass .
```

In the AWS staging service, configure these environment variables through its secret/environment settings:

```dotenv
NODE_ENV=production
PORT=8080
MONGODB_URI=<dedicated staging database URI>
SESSION_SECRET=<unique random secret of at least 32 bytes>
CLIENT_ORIGIN=<exact HTTPS origin assigned to the staging site>
COOKIE_SAME_SITE=lax
TRUST_PROXY_HOPS=1
RAZORPAY_TEST_MODE=true
RAZORPAY_KEY_ID=rzp_test_<test key ID>
RAZORPAY_KEY_SECRET=<matching test key secret>
RAZORPAY_WEBHOOK_SECRET=<test webhook secret>
```

For the chosen EC2 staging path, assign an Elastic IP and point a staging DNS name to it. Allow inbound SSH only from your own IP, allow ports 80 and 443 for web traffic, and do not expose port 8080 publicly. Run the app container bound to `127.0.0.1:8080` behind one trusted HTTPS reverse proxy such as Caddy; `TRUST_PROXY_HOPS=1` is for that single proxy. Use the same HTTPS origin for `CLIENT_ORIGIN`. Add only the EC2 Elastic IP to the staging MongoDB Atlas network access list; do not allow database access from `0.0.0.0/0`.

Keep the staging database separate from local or live data. Do not use live Razorpay keys: this application intentionally rejects them.

This prepares a container image; it does not create AWS resources. On EC2, install Docker and an HTTPS reverse proxy, build the image from the project root, and configure `/api/health` as the health check. Verify the database connection, HTTPS origin, secrets, and Test Mode checkout before inviting testers.

## Catalog API

Amounts are stored as integer paise to avoid floating-point currency calculations. For example, ₹3,500 MRP is `350000` paise, and ₹250 per week is `25000` paise.

Public endpoints:

- `GET /api/books` — list books; supports `?search=...` and `?available=true`.
- `GET /api/health` — API health check.
- `POST /api/auth/register` — create a reader account.
- `POST /api/auth/login` — sign in and create a session.
- `POST /api/auth/logout` — clear the session.
- `GET /api/auth/me` — get the current signed-in user.

Owner-session endpoints:

- `POST /api/books` — add a book.
- `PATCH /api/books/:id` — update book fields.
- `DELETE /api/books/:id` — remove a book.

## Stage 3: borrowing requests

- Signed-in readers can request an available book with a start date and a duration of 1-52 whole weeks.
- The server calculates the rental total from the stored weekly price and snapshots both that price and the MRP deposit on the request. Client-supplied prices or statuses are rejected.
- Requests begin as pending. The owner can approve or decline them, mark an approved book as picked up, and mark a collected book as returned. Readers can cancel their own pending requests; the owner can cancel an approved request before pickup.
- Approving a request reserves that physical copy until it is returned or the reservation is cancelled. Only one approved/collected rental per book is allowed at a time; requests waiting for approval do not reserve it.
- The app displays the rental and refundable deposit separately. Payment collection and deposit refunds are handled in Stage 4.

API endpoints:

- `POST /api/rentals` — reader requests a book with `bookId`, `startDate` (`YYYY-MM-DD`), and `durationWeeks`.
- `GET /api/rentals/mine` — reader views their requests.
- `POST /api/rentals/:id/cancel` — reader cancels a pending request; owner cancels an approved reservation.
- `GET /api/rentals` — owner views requests.
- `POST /api/rentals/:id/approve` — owner approves a pending request.
- `POST /api/rentals/:id/decline` — owner declines a pending request.
- `POST /api/rentals/:id/collect` — owner records pickup.
- `POST /api/rentals/:id/return` — owner records return and makes the book available again.

## Stage 4: payment collection and deposit refunds

- Readers choose manual UPI, cash, or Razorpay test checkout when requesting a book. Payment is due only after owner approval, and the server calculates the amount from the saved weekly rent and MRP snapshots.
- Manual UPI is enabled only when `UPI_PAYEE_ID` is set. The reader submits a UTR; the owner verifies it before pickup. Cash is recorded as received by the owner before pickup.
- Razorpay is strictly test-only. Set `RAZORPAY_TEST_MODE=true` and provide an `rzp_test_` key ID and its matching secret in the server's private `.env`. Live key IDs are rejected; the key secret is never returned to the browser. The server creates the order, validates the checkout signature, then confirms the captured payment with Razorpay before marking it paid.
- If order creation reports authentication failure, generate/copy the key ID and key secret together from the same Razorpay account while Test Mode is selected. Restart the API after changing `.env`; do not use a live secret with a test key ID.
- To receive Razorpay webhooks on a deployed API, configure `RAZORPAY_WEBHOOK_SECRET` in `.env` and set the matching webhook URL and secret in the Razorpay test dashboard. Local checkout still verifies payment directly with Razorpay. Refunds can be refreshed from the dashboard when a local webhook is unavailable.
- The owner marks a book returned after inspection. Manual payments require the owner to record the full MRP deposit refund (and UPI refund UTR where applicable). Razorpay refunds only the MRP portion of the captured payment and use an idempotency key to prevent duplicate refunds.
- Pickup is blocked until the full payment is verified. Once a Razorpay order exists or a manual payment is submitted, the reservation cannot be cancelled through this app; check payment status and arrange any necessary offline resolution before changing the rental.
- The current return workflow records a full deposit refund after inspection; it does not calculate damage deductions. Agree on any damage or failed-inspection policy before using the site for real transactions.

Server `.env` payment settings:

```dotenv
UPI_PAYEE_ID=you@bank
UPI_PAYEE_NAME=Library Owner
RAZORPAY_TEST_MODE=true
RAZORPAY_KEY_ID=rzp_test_your_key_id
RAZORPAY_KEY_SECRET=your_test_key_secret
RAZORPAY_WEBHOOK_SECRET=your_test_webhook_secret
```

For cash-only operation, leave Razorpay disabled and do not set a UPI payee ID. Never put Razorpay secrets in the client environment, source control, or a frontend build. Test checkouts do not transfer real money; do not enable live keys with this implementation.

Additional payment endpoints:

- `GET /api/payments/config` — safe public payment options (never includes secrets).
- `POST /api/rentals/:id/payment/submit` — reader submits/resubmits a manual UPI reference.
- `POST /api/rentals/:id/payment/verify` and `/payment/reject` — owner verifies or rejects a submitted UPI reference.
- `POST /api/rentals/:id/payment/receive-cash` — owner records cash received.
- `POST /api/rentals/:id/payment/order`, `/payment/confirm`, and `/payment/refresh` — reader creates a Razorpay test order, confirms a signed captured payment, or refreshes its status directly with Razorpay.
- `POST /api/rentals/:id/deposit-refund/manual` — owner records the full manual deposit refund after return inspection.
- `POST /api/rentals/:id/deposit-refund/razorpay` and `/deposit-refund/refresh` — owner creates or refreshes the MRP-only Razorpay refund.
- `POST /api/payments/razorpay/webhook` — signed Razorpay test webhook receiver.
