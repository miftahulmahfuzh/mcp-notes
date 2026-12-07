ALTER TABLE "jira_watch_issues" ADD COLUMN "source" text DEFAULT 'watch' NOT NULL;--> statement-breakpoint
ALTER TABLE "jira_watch_issues" ADD COLUMN "note_id" text;--> statement-breakpoint
ALTER TABLE "jira_watch_issues" ADD CONSTRAINT "jira_watch_issues_source_check" CHECK ("jira_watch_issues"."source" in ('watch', 'manual'));