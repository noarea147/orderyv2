# Decisions — ordering

- **Konnect orders are invisible to the board until paid.** The kitchen never prepares an order whose online payment
  was abandoned; the payment hook publishes `order.created` (and the staff notification) at payment time. A failed /
  cancelled Konnect payment cancels the still-pending order; the customer can "Order again" (cart refilled).
- **Cash orders get a `Payment` row too** (pending until "Mark paid"), so revenue by purpose and the payments admin
  see every order the same way. Free (0 millime) orders skip the payment and are `paid`.
- **Idempotency key is namespaced by venue** (`<venueId>:<key>`) in `Order.idempotencyKey`; a per-venue Postgres
  advisory lock serializes order creation, which also keeps daily numbers unique. A replay returns `201` with the
  original order (clients treat both alike). The QR menu keeps the key in localStorage until the order succeeds or a
  definitive 4xx answer comes back.
- **Order numbers** = a day letter (A–Z cycling by day of year) + daily counter: short to shout across a café, unique
  within the day.
- **Menu time windows are enforced** when ordering: a breakfast item cannot be ordered at 16:00 (the menu still shows
  it, greyed with its hours).
- **Opening hours**: dine-in and ASAP pickup need the venue open now; scheduled pickup must be ≥ prep time ahead,
  ≤ 24 h, at an open time. Venues with no hours at all are not blocked (the owner controls the "Accept orders" switch).
  The QR page offers pickup slots every 15 min up to closing time.
- **Item unavailable** strikes the line (kept for the record), recomputes the total and the pending payment amount,
  marks the menu item sold out (the shared midnight reset brings it back) and notifies the customer. When nothing is
  left the order is rejected with "Articles indisponibles". A paid Konnect order keeps its paid amount; the
  difference is refunded at the counter (Konnect has no refund API).
- **Customer cancellation** only while `pending` (shared `ORDER_CUSTOMER_CANCELLABLE`); staff cannot use the customer
  route. Closing an order cancels a pending payment or marks a paid one `refunded` (bookkeeping).
- **Customer SSE channel never carries the phone or access token**; staff payloads include the phone.
- **Service requests** are a small additive model; repeated taps within 10 minutes return the open request (no spam),
  acknowledged requests stay faded on the board for 10 minutes. Bill requests store the payment preference first in
  `note`. Rate limited by IP (10 / 10 min).
- **QR menu caching**: data cache (not full-page cache, the page reads the locale cookie and the session) keyed by a
  cheap menu version + tag `venue-menu:<id>`; correctness never depends on someone remembering to revalidate.
  `activeNow` is recomputed after reading the cache.
- **Item names in order snapshots are French** (the venue's working language) + variant name; option snapshots keep
  the option names as entered. Customers see their own language on the menu.
- **Push** for accepted / ready / rejected / cancelled / item unavailable; preparing and served are in-app only (noise).
- **Board alerts** use a Web Audio chime (no audio asset), unlocked on the first click; browser notifications only when
  the tab is hidden. The board stays mounted on the History tab so alerts keep working.
- **CSV export** is gated by plan feature `csvExport` (premium) and `order:export` (owner / manager); cells starting
  with `= + - @` are prefixed with `'` (formula injection).
- `next.config.mjs` reads `NEXT_DIST_DIR` so parallel dev servers (several agents / worktrees) do not share `.next`.
- **Abandoned online checkouts are not orders.** Analytics (KPIs, daily series, top items, order hours), the dashboard
  home "today" numbers and the order history / CSV use the board's rule (`ON_BOARD_WHERE`: cash, or online payment
  paid / refunded). The daily job `cancelAbandonedOnlineOrders` reconciles Konnect order payments still pending after
  60 minutes with the provider and settles them `cancelled` (the order hook cancels the order).
- **Partial refunds are recorded.** Marking a line unavailable on an already paid order (online or at the counter)
  stores the amount owed back in `Order.refundDueMillimes` and `Payment.refundedMillimes` (audit entry
  `refundDueMillimes`), shown on the board card, the QR tracking page and the app. Admin revenue by purpose is net of
  `refundedMillimes`; `refundedByPurpose` includes it. The money itself goes back at the counter / via the Konnect
  back-office (no refund API).
