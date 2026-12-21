CREATE TABLE "relay_bottega_remote_control_swaps" (
	"request_id" varchar(64) PRIMARY KEY,
	"user_id" varchar(191) NOT NULL,
	"environment_id" varchar(191) NOT NULL,
	"replaced_environment_id" varchar(191) NOT NULL,
	"created_at" varchar(64) NOT NULL,
	"expires_at" varchar(64) NOT NULL,
	"link_credential_id" varchar(64),
	"confirmed_at" varchar(64)
);
--> statement-breakpoint
CREATE INDEX "idx_relay_bottega_remote_control_swaps_user" ON "relay_bottega_remote_control_swaps" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_relay_bottega_remote_control_swaps_unconfirmed" ON "relay_bottega_remote_control_swaps" ("user_id") WHERE "confirmed_at" is null;