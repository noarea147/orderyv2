# Decisions — dashboard UI

- Pages are server components that resolve venue + permissions once (`dashboardPage()`), then hand off to
  one client "screen" per page using TanStack Query against the biz API. No server actions except the
  core venue switcher.
- New i18n keys live in new `dashboard.*Ui` / `home` / `wizard` / `ui` sub-objects so other agents editing
  `dashboard.orders|boosts|billing|analytics` never conflict; ICU plurals are used (next-intl only).
- Onboarding is resumable from server state (business exists? checklist missing hours / menu / cover?)
  rather than a stored wizard state: nothing to keep in sync, and owners can jump back with the stepper.
  After creating a venue the switcher cookie is set and the page re-renders on `?step=hours`.
- Default weekly hours prefill 07:00–23:00 every day (typical Tunisian café); the owner adjusts.
- Closing after midnight is derived (closing time ≤ opening time) instead of a separate checkbox; a badge
  makes it explicit. Same rule for event end times and special / Ramadan hours.
- Drag and drop uses dnd-kit with pointer, touch (long press) and keyboard sensors; items can be dragged
  across sections (the reorder endpoint moves them). Drag is disabled while searching.
- Inline price edits save on blur with optimistic cache updates; after any price change the physical-menu
  sync state is refetched and a toast + banner point to the Swap Guide when menus go out of sync.
- Option `maxSelectable` is edited per option but applied to the whole group in the UI (the API keeps the
  highest value of the group anyway).
- Added three read endpoints instead of computing in the browser: overview (one round trip for the home
  page), physical-sync state (cheap, for the menu editor banner) and item price history.
- Special dates offer the fixed-date Tunisian public holidays as one-click prefill; religious holidays move
  every year and are added by hand (Ramadan has its own tab with admin-provided approximate dates).
- Reviews offer three reply templates (thank / apologise / welcome back) personalised with the author name.
- Phone staff invites return a link that can be shared with a prefilled WhatsApp message (wa.me).
- Venue deletion requires typing the slug (mirrors the API's `?confirm=<slug>`).
- **Notification bell** in the dashboard header (`NotificationBell`): unread badge polled every minute, latest messages
  rendered from `payload.titleKey` in the current language, links limited to same-origin paths.
- **Unanswered orders ring again** every 30 s after one minute in Pending (sound toggle respected), and the column pulses.
