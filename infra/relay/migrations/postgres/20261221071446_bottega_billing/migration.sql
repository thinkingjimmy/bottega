CREATE TABLE "relay_bottega_billing_account_deletions" (
	"user_id" varchar(191) PRIMARY KEY,
	"requested_at" varchar(64) NOT NULL,
	"attempted_at" varchar(64)
);
--> statement-breakpoint
CREATE TABLE "relay_bottega_billing_accounts" (
	"user_id" varchar(191) PRIMARY KEY,
	"entitlement" jsonb,
	"version" integer DEFAULT 0 NOT NULL,
	"fetched_at" varchar(64),
	"usable_until" varchar(64),
	"first_opened_at" varchar(64),
	"trial_reported_at" varchar(64),
	"trial_report_attempted_at" varchar(64)
);
--> statement-breakpoint
CREATE INDEX "idx_relay_bottega_billing_accounts_trial_unreported" ON "relay_bottega_billing_accounts" ("trial_report_attempted_at","first_opened_at") WHERE "first_opened_at" is not null and "trial_reported_at" is null;