ALTER TYPE "public"."session_mode" ADD VALUE 'call';--> statement-breakpoint
CREATE TABLE "tutor_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"topic" text NOT NULL,
	"details" text,
	"course_id" text,
	"course_step" smallint,
	"status" text DEFAULT 'live' NOT NULL,
	"local_day" date NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	"plan" jsonb NOT NULL,
	"turns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"skills" jsonb,
	"overall" smallint,
	"areas" jsonb,
	"report" jsonb,
	"model" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tutor_memory" (
	"user_id" text PRIMARY KEY NOT NULL,
	"notes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"goal" text,
	"goal_date" date,
	"course_id" text,
	"courses" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tutor_phrases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"call_id" uuid,
	"text" text NOT NULL,
	"said" text,
	"note" text DEFAULT '' NOT NULL,
	"box" smallint DEFAULT 0 NOT NULL,
	"due_day" date NOT NULL,
	"last_score" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tutor_calls" ADD CONSTRAINT "tutor_calls_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_memory" ADD CONSTRAINT "tutor_memory_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_phrases" ADD CONSTRAINT "tutor_phrases_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_phrases" ADD CONSTRAINT "tutor_phrases_call_id_tutor_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."tutor_calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tutor_calls_user_idx" ON "tutor_calls" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "tutor_calls_user_day_idx" ON "tutor_calls" USING btree ("user_id","local_day");--> statement-breakpoint
CREATE INDEX "tutor_phrases_user_due_idx" ON "tutor_phrases" USING btree ("user_id","due_day");