-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "allocationConfig" JSONB,
ADD COLUMN     "allocationMode" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "recurrenceId" TEXT,
ADD COLUMN     "recurrenceRevisionId" TEXT,
ALTER COLUMN "storeId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ExpenseAllocation" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "storeId" INTEGER NOT NULL,
    "costCenter" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,

    CONSTRAINT "ExpenseAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringExpense" (
    "id" TEXT NOT NULL,
    "startMonth" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringExpenseRevision" (
    "id" TEXT NOT NULL,
    "recurrenceId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "effectiveMonth" TEXT NOT NULL,
    "storeIds" INTEGER[],
    "sensitive" BOOLEAN NOT NULL,
    "corporate" BOOLEAN NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecurringExpenseRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExpenseAllocation_storeId_expenseId_idx" ON "ExpenseAllocation"("storeId", "expenseId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseAllocation_expenseId_storeId_costCenter_key" ON "ExpenseAllocation"("expenseId", "storeId", "costCenter");

-- CreateIndex
CREATE INDEX "RecurringExpenseRevision_recurrenceId_effectiveMonth_idx" ON "RecurringExpenseRevision"("recurrenceId", "effectiveMonth");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringExpenseRevision_recurrenceId_version_key" ON "RecurringExpenseRevision"("recurrenceId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_recurrenceId_competence_key" ON "Expense"("recurrenceId", "competence");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recurrenceId_fkey" FOREIGN KEY ("recurrenceId") REFERENCES "RecurringExpense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recurrenceRevisionId_fkey" FOREIGN KEY ("recurrenceRevisionId") REFERENCES "RecurringExpenseRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseAllocation" ADD CONSTRAINT "ExpenseAllocation_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseAllocation" ADD CONSTRAINT "ExpenseAllocation_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpenseRevision" ADD CONSTRAINT "RecurringExpenseRevision_recurrenceId_fkey" FOREIGN KEY ("recurrenceId") REFERENCES "RecurringExpense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Expense" ADD CONSTRAINT "Expense_distribution_shape" CHECK (
  ("allocationMode" = 'none' AND "storeId" IS NOT NULL) OR
  ("allocationMode" IN ('equal','percentage','manual','corporate') AND "storeId" IS NULL)
), ADD CONSTRAINT "Expense_positive_amount" CHECK ("amount" > 0);
ALTER TABLE "ExpenseAllocation" ADD CONSTRAINT "ExpenseAllocation_nonnegative" CHECK ("amount" >= 0);
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_status" CHECK ("status" IN ('active','paused','ended'));

-- A conferência é adiada até o commit para permitir trocar todas as parcelas atomicamente.
CREATE FUNCTION salina_check_expense_allocations() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  keys text[];
  expense_key text;
  mode text;
  total numeric;
  allocated numeric;
  parts bigint;
BEGIN
  IF TG_TABLE_NAME = 'Expense' THEN
    keys := ARRAY[NEW.id];
  ELSIF TG_OP = 'DELETE' THEN
    keys := ARRAY[OLD."expenseId"];
  ELSIF TG_OP = 'UPDATE' THEN
    keys := ARRAY[OLD."expenseId", NEW."expenseId"];
  ELSE
    keys := ARRAY[NEW."expenseId"];
  END IF;
  FOR expense_key IN SELECT DISTINCT unnest(keys) LOOP
    SELECT "allocationMode", amount INTO mode, total FROM "Expense" WHERE id = expense_key;
    IF FOUND THEN
      SELECT count(*), coalesce(sum(amount),0) INTO parts, allocated FROM "ExpenseAllocation" WHERE "expenseId" = expense_key;
      IF (mode IN ('equal','percentage','manual') AND (parts = 0 OR allocated <> total))
         OR (mode IN ('none','corporate') AND parts <> 0) THEN
        RAISE EXCEPTION 'Parcelas não correspondem ao valor da despesa' USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER expense_balance_parent AFTER INSERT OR UPDATE ON "Expense"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION salina_check_expense_allocations();
CREATE CONSTRAINT TRIGGER expense_balance_parts AFTER INSERT OR UPDATE OR DELETE ON "ExpenseAllocation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION salina_check_expense_allocations();
