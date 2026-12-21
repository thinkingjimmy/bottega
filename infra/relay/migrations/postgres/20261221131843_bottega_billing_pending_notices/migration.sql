CREATE TABLE "relay_bottega_billing_pending_notices" (
	"user_id" varchar(191),
	"environment_id" varchar(191),
	"since" varchar(64) NOT NULL,
	CONSTRAINT "relay_bottega_billing_pending_notices_pkey" PRIMARY KEY("user_id","environment_id")
);
