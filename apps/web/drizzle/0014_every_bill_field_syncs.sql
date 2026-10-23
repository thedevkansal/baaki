-- Everything a device knows about a bill now reaches the server.
--
-- A pull replaces a shared group's local copy with the server's, so any field
-- the server does not keep is a field that silently disappears on the next
-- poll. These three did: recurring series stopped repeating, and an edited
-- percentage split reopened as plain amounts.

ALTER TABLE "expenses" ADD COLUMN "split_values" jsonb;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "repeat" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "repeat_of" text;--> statement-breakpoint
ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_repeat_known" CHECK ("repeat" IN ('weekly', 'monthly'));
