CREATE TABLE "relay_bottega_remote_control_reservations" (
	"request_id" varchar(64) PRIMARY KEY,
	"user_id" varchar(191) NOT NULL,
	"environment_id" varchar(191) NOT NULL,
	"created_at" varchar(64) NOT NULL,
	"expires_at" varchar(64) NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_relay_bottega_remote_control_reservations_user" ON "relay_bottega_remote_control_reservations" ("user_id");