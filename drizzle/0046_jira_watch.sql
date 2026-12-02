CREATE TABLE "jira_watch_issues" (
	"key" text PRIMARY KEY NOT NULL,
	"summary" text NOT NULL,
	"issue_created_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"window" text,
	"last_error" text,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"spawned_at" timestamp with time zone,
	CONSTRAINT "jira_watch_issues_key_check" CHECK (length("jira_watch_issues"."key") between 1 and 64),
	CONSTRAINT "jira_watch_issues_status_check" CHECK ("jira_watch_issues"."status" in ('spawned', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "jira_watch_state" (
	"id" integer PRIMARY KEY NOT NULL,
	"since" timestamp with time zone NOT NULL,
	CONSTRAINT "jira_watch_state_one_row" CHECK ("jira_watch_state"."id" = 1)
);
--> statement-breakpoint
CREATE INDEX "jira_watch_issues_spawned_idx" ON "jira_watch_issues" USING btree ("spawned_at");