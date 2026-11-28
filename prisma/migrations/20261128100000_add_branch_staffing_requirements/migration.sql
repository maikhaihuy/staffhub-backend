-- AlterTable
ALTER TABLE "public"."branch_schedule_configs" ADD COLUMN     "maxKhungPerDay" INTEGER;

-- AlterTable
ALTER TABLE "public"."employees" ADD COLUMN     "terminationDate" DATE;

-- AlterTable
ALTER TABLE "public"."sub_shift_templates" ADD COLUMN     "requiredHeadcount" INTEGER;

-- AlterTable
ALTER TABLE "public"."sub_shifts" ADD COLUMN     "requiredHeadcount" INTEGER;

-- CreateTable
CREATE TABLE "public"."coverage_requirements" (
    "id" SERIAL NOT NULL,
    "branchId" INTEGER NOT NULL,
    "daysOfWeek" INTEGER[],
    "startTime" TIME NOT NULL,
    "endTime" TIME NOT NULL,
    "minHeadcount" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" INTEGER NOT NULL,

    CONSTRAINT "coverage_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coverage_requirements_branchId_idx" ON "public"."coverage_requirements"("branchId");

-- AddForeignKey
ALTER TABLE "public"."coverage_requirements" ADD CONSTRAINT "coverage_requirements_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
