-- Scheduled plan change (downgrade / cancellation) applied at the end of the current period.
ALTER TABLE "Subscription" ADD COLUMN "pendingPlanCode" "PlanCode";
