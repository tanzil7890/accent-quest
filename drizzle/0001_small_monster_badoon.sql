ALTER TYPE "public"."session_mode" ADD VALUE 'checkup';--> statement-breakpoint
CREATE TABLE "learning_plans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"profile_id" uuid,
	"level_order" jsonb NOT NULL,
	"test_out" jsonb NOT NULL,
	"focus" jsonb NOT NULL,
	"reasons" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "phoneme_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"phoneme" text NOT NULL,
	"position" text NOT NULL,
	"score" smallint NOT NULL,
	"count" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sound_mastery" (
	"user_id" text NOT NULL,
	"target_id" text NOT NULL,
	"estimate" real NOT NULL,
	"baseline" real NOT NULL,
	"observations" integer DEFAULT 0 NOT NULL,
	"checks" integer DEFAULT 0 NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sound_mastery_user_id_target_id_pk" PRIMARY KEY("user_id","target_id")
);
--> statement-breakpoint
CREATE TABLE "speech_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"native_language" text,
	"english_goal" text,
	"overall" smallint NOT NULL,
	"targets" jsonb NOT NULL,
	"sounds" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speech_profiles_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "native_language" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "english_goal" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "field" text;--> statement-breakpoint
ALTER TABLE "learning_plans" ADD CONSTRAINT "learning_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_plans" ADD CONSTRAINT "learning_plans_profile_id_speech_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."speech_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phoneme_scores" ADD CONSTRAINT "phoneme_scores_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phoneme_scores" ADD CONSTRAINT "phoneme_scores_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_mastery" ADD CONSTRAINT "sound_mastery_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD CONSTRAINT "speech_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speech_profiles" ADD CONSTRAINT "speech_profiles_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learning_plans_user_idx" ON "learning_plans" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "phoneme_scores_user_phoneme_idx" ON "phoneme_scores" USING btree ("user_id","phoneme","created_at");--> statement-breakpoint
CREATE INDEX "speech_profiles_user_idx" ON "speech_profiles" USING btree ("user_id","created_at");