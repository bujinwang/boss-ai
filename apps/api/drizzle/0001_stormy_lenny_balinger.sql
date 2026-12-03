ALTER TABLE "payroll_lines" ADD COLUMN "regular_hours" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD COLUMN "overtime_hours" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD COLUMN "overtime_premium_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Existing lines predate overtime tracking; treat their recorded hours as regular time.
UPDATE "payroll_lines" SET "regular_hours" = "hours" WHERE "regular_hours" = 0 AND "hours" > 0;