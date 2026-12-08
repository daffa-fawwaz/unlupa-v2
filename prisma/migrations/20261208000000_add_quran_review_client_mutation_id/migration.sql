-- Add an idempotency key so replaying an offline review cannot create a
-- duplicate review log or advance the FSRS schedule twice.
ALTER TABLE "quran_page_review_logs" ADD COLUMN "clientMutationId" TEXT;

CREATE UNIQUE INDEX "quran_page_review_logs_clientMutationId_key"
  ON "quran_page_review_logs"("clientMutationId");
