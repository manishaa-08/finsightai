CREATE TABLE "memory" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "embedding" DOUBLE PRECISION[],
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "memory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "memory_user_id_created_at_idx" ON "memory"("user_id", "created_at");

ALTER TABLE "memory"
  ADD CONSTRAINT "memory_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("clerkUserId")
  ON DELETE CASCADE ON UPDATE CASCADE;
