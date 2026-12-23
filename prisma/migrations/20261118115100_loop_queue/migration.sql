-- AlterTable
ALTER TABLE "Loop" ADD COLUMN     "lastError" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "queuedAt" TIMESTAMP(3),
ADD COLUMN     "queuedPaid" BOOLEAN NOT NULL DEFAULT false;
