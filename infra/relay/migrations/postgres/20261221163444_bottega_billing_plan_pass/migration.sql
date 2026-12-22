CREATE TABLE "relay_bottega_billing_pass_cursor" (
	"scan" varchar(32) PRIMARY KEY,
	"user_id" varchar(191) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "relay_bottega_billing_pending_notices" (
	"user_id" varchar(191),
	"environment_id" varchar(191),
	"since" varchar(64) NOT NULL,
	"told_at" varchar(64),
	CONSTRAINT "relay_bottega_billing_pending_notices_pkey" PRIMARY KEY("user_id","environment_id")
);
