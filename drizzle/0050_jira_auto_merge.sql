ALTER TABLE "jira_watch_issues" ADD COLUMN "merge_state" text;--> statement-breakpoint
ALTER TABLE "jira_watch_issues" ADD COLUMN "merge_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jira_watch_issues" ADD COLUMN "merge_done_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jira_watch_issues" ADD COLUMN "merge_detail" text;--> statement-breakpoint
ALTER TABLE "jira_watch_state" ADD COLUMN "auto_merge" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "jira_watch_state" ADD COLUMN "auto_merge_halted_key" text;--> statement-breakpoint
ALTER TABLE "jira_watch_state" ADD COLUMN "auto_merge_halted_reason" text;--> statement-breakpoint
ALTER TABLE "jira_watch_state" ADD COLUMN "auto_merge_halted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jira_watch_issues" ADD CONSTRAINT "jira_watch_issues_merge_state_check" CHECK ("jira_watch_issues"."merge_state" in ('sent', 'merged', 'comment-only', 'failed'));--> statement-breakpoint
ALTER TABLE "jira_watch_issues" ADD CONSTRAINT "jira_watch_issues_merge_times_check" CHECK (case when "jira_watch_issues"."merge_state" is null then "jira_watch_issues"."merge_sent_at" is null and "jira_watch_issues"."merge_done_at" is null when "jira_watch_issues"."merge_state" = 'sent' then "jira_watch_issues"."merge_sent_at" is not null and "jira_watch_issues"."merge_done_at" is null else "jira_watch_issues"."merge_sent_at" is not null and "jira_watch_issues"."merge_done_at" is not null end);--> statement-breakpoint
ALTER TABLE "jira_watch_state" ADD CONSTRAINT "jira_watch_state_halt_check" CHECK (("jira_watch_state"."auto_merge_halted_key" is null) = ("jira_watch_state"."auto_merge_halted_reason" is null) and ("jira_watch_state"."auto_merge_halted_key" is null) = ("jira_watch_state"."auto_merge_halted_at" is null));