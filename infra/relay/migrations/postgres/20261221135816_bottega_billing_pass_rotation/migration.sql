CREATE TABLE "relay_bottega_billing_pass_cursor" (
	"scan" varchar(32) PRIMARY KEY,
	"user_id" varchar(191) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "relay_bottega_billing_pending_notices" ADD COLUMN "told_at" varchar(64);