CREATE TYPE "public"."issue_kind" AS ENUM('sound', 'skipped', 'unclear');--> statement-breakpoint
CREATE TYPE "public"."scoring_engine" AS ENUM('azure', 'browser', 'none');--> statement-breakpoint
CREATE TYPE "public"."session_mode" AS ENUM('practice', 'exam', 'review');--> statement-breakpoint
CREATE TABLE "attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"level_id" text NOT NULL,
	"exercise_id" text NOT NULL,
	"kind" text NOT NULL,
	"target" text NOT NULL,
	"score" smallint NOT NULL,
	"tries" smallint DEFAULT 1 NOT NULL,
	"accuracy" smallint,
	"fluency" smallint,
	"completeness" smallint,
	"prosody" smallint,
	"engine" "scoring_engine" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coach_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"model" text NOT NULL,
	"summary" text NOT NULL,
	"focus" jsonb NOT NULL,
	"drills" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coach_notes_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "daily_activity" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"xp" integer DEFAULT 0 NOT NULL,
	"sessions" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_activity_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "level_progress" (
	"user_id" text NOT NULL,
	"level_id" text NOT NULL,
	"baseline_score" smallint,
	"best_score" smallint,
	"practice_count" integer DEFAULT 0 NOT NULL,
	"exam_attempts" integer DEFAULT 0 NOT NULL,
	"first_practiced_at" timestamp with time zone,
	"last_practiced_at" timestamp with time zone,
	"graduated_at" timestamp with time zone,
	CONSTRAINT "level_progress_user_id_level_id_pk" PRIMARY KEY("user_id","level_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"level_id" text,
	"mode" "session_mode" NOT NULL,
	"score" smallint NOT NULL,
	"xp" integer NOT NULL,
	"item_count" smallint NOT NULL,
	"passed" boolean,
	"local_day" date NOT NULL,
	"engine" "scoring_engine" NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sound_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"level_id" text NOT NULL,
	"word" text NOT NULL,
	"kind" "issue_kind" NOT NULL,
	"expected" text,
	"heard" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text,
	"name" text DEFAULT '' NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"accent" text DEFAULT 'en-US' NOT NULL,
	"daily_goal" integer DEFAULT 100 NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"onboarded_at" timestamp with time zone,
	"xp_total" integer DEFAULT 0 NOT NULL,
	"streak_current" integer DEFAULT 0 NOT NULL,
	"streak_best" integer DEFAULT 0 NOT NULL,
	"streak_last_day" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_notes" ADD CONSTRAINT "coach_notes_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_notes" ADD CONSTRAINT "coach_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_activity" ADD CONSTRAINT "daily_activity_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "level_progress" ADD CONSTRAINT "level_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_issues" ADD CONSTRAINT "sound_issues_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sound_issues" ADD CONSTRAINT "sound_issues_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attempts_user_level_idx" ON "attempts" USING btree ("user_id","level_id","created_at");--> statement-breakpoint
CREATE INDEX "attempts_session_idx" ON "attempts" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "coach_notes_user_idx" ON "coach_notes" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "sessions_user_completed_idx" ON "sessions" USING btree ("user_id","completed_at");--> statement-breakpoint
CREATE INDEX "sessions_user_level_idx" ON "sessions" USING btree ("user_id","level_id");--> statement-breakpoint
CREATE INDEX "sound_issues_user_sound_idx" ON "sound_issues" USING btree ("user_id","expected");--> statement-breakpoint
CREATE INDEX "sound_issues_user_created_idx" ON "sound_issues" USING btree ("user_id","created_at");