import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_members_training_days" AS ENUM('1', '2', '3', '4', '5', '6', '0');
  CREATE TYPE "public"."enum_leads_source" AS ENUM('walk-in', 'website', 'phone', 'instagram', 'referral', 'google');
  CREATE TYPE "public"."enum_leads_stage" AS ENUM('new', 'contacted', 'trial', 'joined', 'lost');
  CREATE TYPE "public"."enum_leads_goal" AS ENUM('Lose weight', 'Get stronger', 'General fitness');
  CREATE TYPE "public"."enum_leads_lost_reason" AS ENUM('price', 'location', 'timing', 'elsewhere', 'no-reply', 'other');
  CREATE TYPE "public"."enum_payments_kind" AS ENUM('new', 'renewal', 'other');
  CREATE TYPE "public"."enum_payments_method" AS ENUM('cash', 'upi', 'card', 'bank');
  CREATE TYPE "public"."enum_memberships_kind" AS ENUM('new', 'renewal');
  CREATE TYPE "public"."enum_contacts_kind" AS ENUM('missed', 'week', 'call', 'manager', 'expiry', 'dues', 'task', 'enquiry', 'other');
  CREATE TYPE "public"."enum_contacts_channel" AS ENUM('message', 'call');
  CREATE TYPE "public"."enum_contacts_reply" AS ENUM('coming', 'pause', 'call-me', 'no-answer');
  CREATE TYPE "public"."enum_users_role" AS ENUM('owner', 'manager', 'trainer', 'frontdesk');
  CREATE TABLE "members_training_days" (
  	"order" integer NOT NULL,
  	"parent_id" uuid NOT NULL,
  	"value" "enum_members_training_days",
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL
  );
  
  CREATE TABLE "members" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"name" varchar NOT NULL,
  	"phone" varchar NOT NULL,
  	"trainer_id" uuid NOT NULL,
  	"messages_ok" boolean DEFAULT false NOT NULL,
  	"under18" boolean DEFAULT false,
  	"joined_on" varchar NOT NULL,
  	"plan_id" uuid,
  	"plan_ends_on" varchar,
  	"due_amount" numeric DEFAULT 0,
  	"last_visit_on" varchar,
  	"snoozed_until" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "leads" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"name" varchar NOT NULL,
  	"phone" varchar NOT NULL,
  	"source" "enum_leads_source" NOT NULL,
  	"stage" "enum_leads_stage" DEFAULT 'new' NOT NULL,
  	"goal" "enum_leads_goal",
  	"enquired_on" varchar,
  	"follow_up_on" varchar,
  	"trial_on" varchar,
  	"owner_id" uuid,
  	"lost_reason" "enum_leads_lost_reason",
  	"note" varchar,
  	"contacted_on" varchar,
  	"closed_on" varchar,
  	"member_id" uuid,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payments" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"receipt_number" varchar NOT NULL,
  	"member_id" uuid NOT NULL,
  	"membership_id" uuid,
  	"kind" "enum_payments_kind" NOT NULL,
  	"method" "enum_payments_method" NOT NULL,
  	"amount" numeric NOT NULL,
  	"paid_at" timestamp(3) with time zone NOT NULL,
  	"refund_of_id" uuid,
  	"note" varchar,
  	"received_by_id" uuid,
  	"request_id" varchar,
  	"request_details" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "memberships" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"member_id" uuid NOT NULL,
  	"plan_id" uuid NOT NULL,
  	"kind" "enum_memberships_kind" NOT NULL,
  	"price" numeric NOT NULL,
  	"discount" numeric DEFAULT 0 NOT NULL,
  	"sold_on" varchar NOT NULL,
  	"starts_on" varchar NOT NULL,
  	"ends_on" varchar NOT NULL,
  	"cancelled_on" varchar,
  	"sold_by_id" uuid,
  	"request_id" varchar,
  	"request_details" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "plans" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"name" varchar NOT NULL,
  	"months" numeric NOT NULL,
  	"price" numeric NOT NULL,
  	"active" boolean DEFAULT true,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "attendance" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"member_id" uuid NOT NULL,
  	"day" varchar NOT NULL,
  	"checked_in_at" timestamp(3) with time zone NOT NULL,
  	"by_id" uuid,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "contacts" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"member_id" uuid,
  	"lead_id" uuid,
  	"day" varchar NOT NULL,
  	"kind" "enum_contacts_kind" NOT NULL,
  	"channel" "enum_contacts_channel" NOT NULL,
  	"step" varchar,
  	"reply" "enum_contacts_reply",
  	"by_id" uuid,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "pauses" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"member_id" uuid NOT NULL,
  	"from" varchar NOT NULL,
  	"until" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "measurements" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"member_id" uuid NOT NULL,
  	"day" varchar NOT NULL,
  	"weight_kg" numeric,
  	"waist_cm" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "tasks" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"gym_id" uuid NOT NULL,
  	"member_id" uuid NOT NULL,
  	"text" varchar NOT NULL,
  	"assignee_id" uuid NOT NULL,
  	"created_on" varchar,
  	"done" boolean DEFAULT false,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "users_sessions" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"created_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone NOT NULL
  );
  
  CREATE TABLE "users" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"name" varchar NOT NULL,
  	"role" "enum_users_role" DEFAULT 'frontdesk' NOT NULL,
  	"active" boolean DEFAULT true,
  	"gym_id" uuid NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"email" varchar NOT NULL,
  	"reset_password_token" varchar,
  	"reset_password_expiration" timestamp(3) with time zone,
  	"salt" varchar,
  	"hash" varchar,
  	"reset_password_requested_at" timestamp(3) with time zone,
  	"login_attempts" numeric DEFAULT 0,
  	"lock_until" timestamp(3) with time zone
  );
  
  CREATE TABLE "gyms" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"name" varchar NOT NULL,
  	"phone" varchar,
  	"address" varchar,
  	"demo_whatsapp_number" varchar,
  	"receipt_prefix" varchar DEFAULT 'R' NOT NULL,
  	"next_receipt" numeric DEFAULT 1 NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_kv" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"key" varchar NOT NULL,
  	"data" jsonb NOT NULL
  );
  
  CREATE TABLE "payload_preferences" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"key" varchar,
  	"value" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_preferences_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" uuid
  );
  
  CREATE TABLE "payload_migrations" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"name" varchar,
  	"batch" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "members_training_days" ADD CONSTRAINT "members_training_days_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "members" ADD CONSTRAINT "members_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "members" ADD CONSTRAINT "members_trainer_id_users_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "members" ADD CONSTRAINT "members_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "leads" ADD CONSTRAINT "leads_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "leads" ADD CONSTRAINT "leads_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payments" ADD CONSTRAINT "payments_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payments" ADD CONSTRAINT "payments_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payments" ADD CONSTRAINT "payments_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payments" ADD CONSTRAINT "payments_refund_of_id_payments_id_fk" FOREIGN KEY ("refund_of_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payments" ADD CONSTRAINT "payments_received_by_id_users_id_fk" FOREIGN KEY ("received_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_sold_by_id_users_id_fk" FOREIGN KEY ("sold_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "plans" ADD CONSTRAINT "plans_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "attendance" ADD CONSTRAINT "attendance_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "attendance" ADD CONSTRAINT "attendance_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "attendance" ADD CONSTRAINT "attendance_by_id_users_id_fk" FOREIGN KEY ("by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "contacts" ADD CONSTRAINT "contacts_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "contacts" ADD CONSTRAINT "contacts_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "contacts" ADD CONSTRAINT "contacts_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "contacts" ADD CONSTRAINT "contacts_by_id_users_id_fk" FOREIGN KEY ("by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "pauses" ADD CONSTRAINT "pauses_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "pauses" ADD CONSTRAINT "pauses_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "measurements" ADD CONSTRAINT "measurements_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "measurements" ADD CONSTRAINT "measurements_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "users_sessions" ADD CONSTRAINT "users_sessions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "users" ADD CONSTRAINT "users_gym_id_gyms_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gyms"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_preferences"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "members_training_days_order_idx" ON "members_training_days" USING btree ("order");
  CREATE INDEX "members_training_days_parent_idx" ON "members_training_days" USING btree ("parent_id");
  CREATE INDEX "members_gym_idx" ON "members" USING btree ("gym_id");
  CREATE INDEX "members_trainer_idx" ON "members" USING btree ("trainer_id");
  CREATE INDEX "members_joined_on_idx" ON "members" USING btree ("joined_on");
  CREATE INDEX "members_plan_idx" ON "members" USING btree ("plan_id");
  CREATE INDEX "members_plan_ends_on_idx" ON "members" USING btree ("plan_ends_on");
  CREATE INDEX "members_due_amount_idx" ON "members" USING btree ("due_amount");
  CREATE INDEX "members_last_visit_on_idx" ON "members" USING btree ("last_visit_on");
  CREATE INDEX "members_updated_at_idx" ON "members" USING btree ("updated_at");
  CREATE INDEX "members_created_at_idx" ON "members" USING btree ("created_at");
  CREATE UNIQUE INDEX "gym_phone_idx" ON "members" USING btree ("gym_id","phone");
  CREATE INDEX "leads_gym_idx" ON "leads" USING btree ("gym_id");
  CREATE INDEX "leads_source_idx" ON "leads" USING btree ("source");
  CREATE INDEX "leads_stage_idx" ON "leads" USING btree ("stage");
  CREATE INDEX "leads_enquired_on_idx" ON "leads" USING btree ("enquired_on");
  CREATE INDEX "leads_follow_up_on_idx" ON "leads" USING btree ("follow_up_on");
  CREATE INDEX "leads_owner_idx" ON "leads" USING btree ("owner_id");
  CREATE INDEX "leads_closed_on_idx" ON "leads" USING btree ("closed_on");
  CREATE INDEX "leads_member_idx" ON "leads" USING btree ("member_id");
  CREATE INDEX "leads_updated_at_idx" ON "leads" USING btree ("updated_at");
  CREATE INDEX "leads_created_at_idx" ON "leads" USING btree ("created_at");
  CREATE INDEX "payments_gym_idx" ON "payments" USING btree ("gym_id");
  CREATE INDEX "payments_member_idx" ON "payments" USING btree ("member_id");
  CREATE INDEX "payments_membership_idx" ON "payments" USING btree ("membership_id");
  CREATE INDEX "payments_paid_at_idx" ON "payments" USING btree ("paid_at");
  CREATE INDEX "payments_refund_of_idx" ON "payments" USING btree ("refund_of_id");
  CREATE INDEX "payments_received_by_idx" ON "payments" USING btree ("received_by_id");
  CREATE INDEX "payments_updated_at_idx" ON "payments" USING btree ("updated_at");
  CREATE INDEX "payments_created_at_idx" ON "payments" USING btree ("created_at");
  CREATE UNIQUE INDEX "gym_receiptNumber_idx" ON "payments" USING btree ("gym_id","receipt_number");
  CREATE UNIQUE INDEX "gym_requestId_idx" ON "payments" USING btree ("gym_id","request_id");
  CREATE INDEX "memberships_gym_idx" ON "memberships" USING btree ("gym_id");
  CREATE INDEX "memberships_member_idx" ON "memberships" USING btree ("member_id");
  CREATE INDEX "memberships_plan_idx" ON "memberships" USING btree ("plan_id");
  CREATE INDEX "memberships_sold_on_idx" ON "memberships" USING btree ("sold_on");
  CREATE INDEX "memberships_starts_on_idx" ON "memberships" USING btree ("starts_on");
  CREATE INDEX "memberships_ends_on_idx" ON "memberships" USING btree ("ends_on");
  CREATE INDEX "memberships_sold_by_idx" ON "memberships" USING btree ("sold_by_id");
  CREATE INDEX "memberships_updated_at_idx" ON "memberships" USING btree ("updated_at");
  CREATE INDEX "memberships_created_at_idx" ON "memberships" USING btree ("created_at");
  CREATE UNIQUE INDEX "gym_requestId_1_idx" ON "memberships" USING btree ("gym_id","request_id");
  CREATE INDEX "plans_gym_idx" ON "plans" USING btree ("gym_id");
  CREATE INDEX "plans_updated_at_idx" ON "plans" USING btree ("updated_at");
  CREATE INDEX "plans_created_at_idx" ON "plans" USING btree ("created_at");
  CREATE INDEX "attendance_gym_idx" ON "attendance" USING btree ("gym_id");
  CREATE INDEX "attendance_member_idx" ON "attendance" USING btree ("member_id");
  CREATE INDEX "attendance_day_idx" ON "attendance" USING btree ("day");
  CREATE INDEX "attendance_checked_in_at_idx" ON "attendance" USING btree ("checked_in_at");
  CREATE INDEX "attendance_by_idx" ON "attendance" USING btree ("by_id");
  CREATE INDEX "attendance_updated_at_idx" ON "attendance" USING btree ("updated_at");
  CREATE INDEX "attendance_created_at_idx" ON "attendance" USING btree ("created_at");
  CREATE UNIQUE INDEX "member_day_idx" ON "attendance" USING btree ("member_id","day");
  CREATE INDEX "contacts_gym_idx" ON "contacts" USING btree ("gym_id");
  CREATE INDEX "contacts_member_idx" ON "contacts" USING btree ("member_id");
  CREATE INDEX "contacts_lead_idx" ON "contacts" USING btree ("lead_id");
  CREATE INDEX "contacts_day_idx" ON "contacts" USING btree ("day");
  CREATE INDEX "contacts_by_idx" ON "contacts" USING btree ("by_id");
  CREATE INDEX "contacts_updated_at_idx" ON "contacts" USING btree ("updated_at");
  CREATE INDEX "contacts_created_at_idx" ON "contacts" USING btree ("created_at");
  CREATE INDEX "pauses_gym_idx" ON "pauses" USING btree ("gym_id");
  CREATE INDEX "pauses_member_idx" ON "pauses" USING btree ("member_id");
  CREATE INDEX "pauses_updated_at_idx" ON "pauses" USING btree ("updated_at");
  CREATE INDEX "pauses_created_at_idx" ON "pauses" USING btree ("created_at");
  CREATE INDEX "measurements_gym_idx" ON "measurements" USING btree ("gym_id");
  CREATE INDEX "measurements_member_idx" ON "measurements" USING btree ("member_id");
  CREATE INDEX "measurements_updated_at_idx" ON "measurements" USING btree ("updated_at");
  CREATE INDEX "measurements_created_at_idx" ON "measurements" USING btree ("created_at");
  CREATE INDEX "tasks_gym_idx" ON "tasks" USING btree ("gym_id");
  CREATE INDEX "tasks_member_idx" ON "tasks" USING btree ("member_id");
  CREATE INDEX "tasks_assignee_idx" ON "tasks" USING btree ("assignee_id");
  CREATE INDEX "tasks_done_idx" ON "tasks" USING btree ("done");
  CREATE INDEX "tasks_updated_at_idx" ON "tasks" USING btree ("updated_at");
  CREATE INDEX "tasks_created_at_idx" ON "tasks" USING btree ("created_at");
  CREATE INDEX "users_sessions_order_idx" ON "users_sessions" USING btree ("_order");
  CREATE INDEX "users_sessions_parent_id_idx" ON "users_sessions" USING btree ("_parent_id");
  CREATE INDEX "users_gym_idx" ON "users" USING btree ("gym_id");
  CREATE INDEX "users_updated_at_idx" ON "users" USING btree ("updated_at");
  CREATE INDEX "users_created_at_idx" ON "users" USING btree ("created_at");
  CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");
  CREATE INDEX "gyms_updated_at_idx" ON "gyms" USING btree ("updated_at");
  CREATE INDEX "gyms_created_at_idx" ON "gyms" USING btree ("created_at");
  CREATE UNIQUE INDEX "payload_kv_key_idx" ON "payload_kv" USING btree ("key");
  CREATE INDEX "payload_preferences_key_idx" ON "payload_preferences" USING btree ("key");
  CREATE INDEX "payload_preferences_updated_at_idx" ON "payload_preferences" USING btree ("updated_at");
  CREATE INDEX "payload_preferences_created_at_idx" ON "payload_preferences" USING btree ("created_at");
  CREATE INDEX "payload_preferences_rels_order_idx" ON "payload_preferences_rels" USING btree ("order");
  CREATE INDEX "payload_preferences_rels_parent_idx" ON "payload_preferences_rels" USING btree ("parent_id");
  CREATE INDEX "payload_preferences_rels_path_idx" ON "payload_preferences_rels" USING btree ("path");
  CREATE INDEX "payload_preferences_rels_users_id_idx" ON "payload_preferences_rels" USING btree ("users_id");
  CREATE INDEX "payload_migrations_updated_at_idx" ON "payload_migrations" USING btree ("updated_at");
  CREATE INDEX "payload_migrations_created_at_idx" ON "payload_migrations" USING btree ("created_at");
  -- Added by hand, because Payload cannot describe it: one open lead per phone number in a gym.
  CREATE UNIQUE INDEX "leads_open_phone_idx" ON "leads" USING btree ("gym_id","phone") WHERE "stage" IN ('new', 'contacted', 'trial');`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "leads_open_phone_idx";
  DROP TABLE "members_training_days" CASCADE;
  DROP TABLE "members" CASCADE;
  DROP TABLE "leads" CASCADE;
  DROP TABLE "payments" CASCADE;
  DROP TABLE "memberships" CASCADE;
  DROP TABLE "plans" CASCADE;
  DROP TABLE "attendance" CASCADE;
  DROP TABLE "contacts" CASCADE;
  DROP TABLE "pauses" CASCADE;
  DROP TABLE "measurements" CASCADE;
  DROP TABLE "tasks" CASCADE;
  DROP TABLE "users_sessions" CASCADE;
  DROP TABLE "users" CASCADE;
  DROP TABLE "gyms" CASCADE;
  DROP TABLE "payload_kv" CASCADE;
  DROP TABLE "payload_preferences" CASCADE;
  DROP TABLE "payload_preferences_rels" CASCADE;
  DROP TABLE "payload_migrations" CASCADE;
  DROP TYPE "public"."enum_members_training_days";
  DROP TYPE "public"."enum_leads_source";
  DROP TYPE "public"."enum_leads_stage";
  DROP TYPE "public"."enum_leads_goal";
  DROP TYPE "public"."enum_leads_lost_reason";
  DROP TYPE "public"."enum_payments_kind";
  DROP TYPE "public"."enum_payments_method";
  DROP TYPE "public"."enum_memberships_kind";
  DROP TYPE "public"."enum_contacts_kind";
  DROP TYPE "public"."enum_contacts_channel";
  DROP TYPE "public"."enum_contacts_reply";
  DROP TYPE "public"."enum_users_role";`)
}
