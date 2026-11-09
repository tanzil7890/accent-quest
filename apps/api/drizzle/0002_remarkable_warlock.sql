ALTER TYPE "public"."session_mode" ADD VALUE 'booster';--> statement-breakpoint
CREATE TABLE "content_items" (
	"id" text PRIMARY KEY NOT NULL,
	"field" text NOT NULL,
	"target_id" text NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"pattern" text,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_items_text_unique" UNIQUE("text")
);
--> statement-breakpoint
CREATE TABLE "focus_state" (
	"user_id" text NOT NULL,
	"target_id" text NOT NULL,
	"method" text DEFAULT 'standard' NOT NULL,
	"method_since" timestamp with time zone,
	"method_changes" integer DEFAULT 0 NOT NULL,
	"dose" smallint DEFAULT 1 NOT NULL,
	"booster_due" boolean DEFAULT false NOT NULL,
	"flagged" boolean DEFAULT false NOT NULL,
	"tip" text,
	"checked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "focus_state_user_id_target_id_pk" PRIMARY KEY("user_id","target_id")
);
--> statement-breakpoint
CREATE TABLE "plan_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"target_id" text,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sound_mastery" ADD COLUMN "context" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "sound_mastery" DROP CONSTRAINT "sound_mastery_user_id_target_id_pk";--> statement-breakpoint
ALTER TABLE "sound_mastery" ADD CONSTRAINT "sound_mastery_user_id_target_id_context_pk" PRIMARY KEY("user_id","target_id","context");--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "quality" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "checkup_kind" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "focus_target" text;--> statement-breakpoint
ALTER TABLE "sound_mastery" ADD COLUMN "stage" text;--> statement-breakpoint
ALTER TABLE "sound_mastery" ADD COLUMN "stable_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD COLUMN "kind" text DEFAULT 'quick' NOT NULL;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD COLUMN "hearing" jsonb;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD COLUMN "speech" jsonb;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD COLUMN "imitation" smallint;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD COLUMN "dropped" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "focus_state" ADD CONSTRAINT "focus_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_events" ADD CONSTRAINT "plan_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_items_field_target_idx" ON "content_items" USING btree ("field","target_id");--> statement-breakpoint
CREATE INDEX "plan_events_user_idx" ON "plan_events" USING btree ("user_id","created_at");