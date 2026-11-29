-- AlterTable
ALTER TABLE "public"."master_shifts" ADD COLUMN     "isClosed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "publishedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "public"."sub_shifts" ADD COLUMN     "isClosed" BOOLEAN NOT NULL DEFAULT false;
