/**
 * Fulfilment hook manifest — imported by the payments service, so every handler listed here is
 * registered before any payment is settled.
 *
 * FEATURE AUTHORS: put your `onPaymentSucceeded(...)` / `onPaymentFailed(...)` calls in a module of
 * your feature (e.g. `src/server/orders/payment-hooks.ts`) and add one side-effect import below.
 * Do not import this file from your hook modules (it would be circular); import
 * `onPaymentSucceeded` from `./registry` (or `@/server/payments/registry`).
 */

// import '@/server/orders/payment-hooks';        // purpose: order
// import '@/server/boosts/payment-hooks';        // purpose: boost
// import '@/server/billing/payment-hooks';       // purpose: subscription
// import '@/server/physical-menu/payment-hooks'; // purpose: physical_menu
// import '@/server/banners/payment-hooks';       // purpose: banner

export {};
