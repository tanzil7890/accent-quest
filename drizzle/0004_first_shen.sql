ALTER TABLE "users" ADD COLUMN "tracks" text DEFAULT 'accent' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "main_track" text DEFAULT 'accent' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" text;