-- [INPUT]: Account and device identifiers, login id, host key digests and versions.
-- [OUTPUT]: Login revocations and outstanding host receipts.
-- [POS]: Relay database. Independent of plan checks and device notifications.
-- [PROTOCOL]: Update this header when making changes.
CREATE TABLE "bottega_connect_revocation_hosts" (
	"user_id" varchar(191),
	"version" integer,
	"environment_id" varchar(191),
	"host_key" varchar(64) NOT NULL,
	"failed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "bottega_connect_revocation_hosts_pkey" PRIMARY KEY("user_id","version","environment_id")
);
--> statement-breakpoint
CREATE TABLE "bottega_connect_revocations" (
	"user_id" varchar(191),
	"version" integer,
	"sign_in_id" varchar(191) NOT NULL,
	"proof_key_thumbprint" varchar(191) NOT NULL,
	"target_environment_id" varchar(191),
	CONSTRAINT "bottega_connect_revocations_pkey" PRIMARY KEY("user_id","version")
);
--> statement-breakpoint
CREATE INDEX "bottega_revocations_for_host" ON "bottega_connect_revocation_hosts" ("user_id","environment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bottega_revoked_login" ON "bottega_connect_revocations" ("user_id","proof_key_thumbprint","sign_in_id");