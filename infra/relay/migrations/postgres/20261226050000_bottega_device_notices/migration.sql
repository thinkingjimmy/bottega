-- [INPUT]: Account, login, device and environment identifiers for a sign-in.
-- [OUTPUT]: Expiring read and confirmation receipts without message text or addresses.
-- [POS]: Relay storage for cross-device sign-in notices.
-- [PROTOCOL]: Update this header when making changes.
CREATE TABLE "bottega_device_notices" (
	"user_id" varchar(191),
	"sign_in_id" varchar(32),
	"proof_key_thumbprint" varchar(43),
	"environment_id" varchar(191),
	"event_id" varchar(32),
	"state" varchar(12) NOT NULL,
	"expires_at" bigint NOT NULL,
	CONSTRAINT "bottega_device_notices_pkey" PRIMARY KEY("user_id","sign_in_id","proof_key_thumbprint","environment_id","event_id")
);
--> statement-breakpoint
CREATE INDEX "bottega_device_notices_expiry" ON "bottega_device_notices" ("expires_at");