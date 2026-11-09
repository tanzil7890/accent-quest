ALTER TYPE "public"."session_mode" ADD VALUE 'story';--> statement-breakpoint
ALTER TYPE "public"."session_mode" ADD VALUE 'roleplay';--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "story_id" text;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "chapter" smallint;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "line" smallint;--> statement-breakpoint
ALTER TABLE "sound_mastery" ADD COLUMN "review_box" smallint;--> statement-breakpoint
ALTER TABLE "sound_mastery" ADD COLUMN "review_due" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "org_sharing" text;--> statement-breakpoint
CREATE INDEX "content_items_story_idx" ON "content_items" USING btree ("story_id");