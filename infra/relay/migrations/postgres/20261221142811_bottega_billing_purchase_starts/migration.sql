CREATE TABLE "relay_bottega_billing_purchase_starts" (
	"user_id" varchar(191),
	"environment_id" varchar(191),
	"started_at" varchar(64) NOT NULL,
	CONSTRAINT "relay_bottega_billing_purchase_starts_pkey" PRIMARY KEY("user_id","environment_id")
);
