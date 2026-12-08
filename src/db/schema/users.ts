import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamps } from "./columns.js";
import { UserOrganisationRolesEnum, userTypeEnum } from "./enums.js";

export const Organisation = pgTable(
  "organisation",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    gstNumber: text("gst_number"),
    email: text("email").unique(),
    phone: text("phone").unique(),
    address: text("address"),
    state: text("state"),
    city: text("city"),
    pincode: text("pincode"),
    country: text("country"),
    isVerified: boolean("is_verified").default(false).notNull(),
    approvalStatus: text("approval_status").$type<"pending" | "approved" | "rejected">().default("pending").notNull(),
    rejectionReason: text("rejection_reason"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
    notificationSentAt: timestamp("notification_sent_at", { withTimezone: true }),
    isActive: boolean("is_active").default(true).notNull(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("organisation_name_idx").on(sql`lower(${table.name})`),
    index("organisation_created_at_idx").on(table.createdAt),
  ],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userType: userTypeEnum("user_type").default("normal").notNull(),

    // Only populate for userType "other"; clear for all other enum values.
    otherUserType: text("other_user_type"),

    name: text("name").notNull(),
    email: text("email").notNull(),
    mobileNumber: text("mobile_number").unique(),

    isEmailVerified: boolean("is_email_verified").default(false).notNull(),
    isMobileNumberVerified: boolean("is_mobile_number_verified")
      .default(false)
      .notNull(),

    // Non-dealers are approved automatically; dealers require manual account approval.
    isAccountVerified: boolean("is_account_verified").default(false).notNull(),
    totalLoyaltyPoints: integer("total_loyalty_points").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    organisationId: uuid("organisation_id").references(() => Organisation.id, {
      onDelete: "cascade",
    }),
    organisationRole: UserOrganisationRolesEnum("organisation_role"),
    authClientId: text("auth0_client_id").notNull(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("users_email_idx").on(sql`lower(${table.email})`),
    index("users_type_verified_idx").on(
      table.userType,
      table.isAccountVerified,
    ),
    index("users_created_at_idx").on(table.createdAt),
  ],
);

export const OrganisationInvite = pgTable("organisation_invite", {
  id: uuid("id").defaultRandom().primaryKey(),
  organisationId: uuid("organisation_id").references(() => Organisation.id, {
    onDelete: "cascade",
  }),
  email: text("email").notNull(),
  invitedBy: uuid("invited_by").references(() => users.id, {
    onDelete: "cascade",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).default(sql`now() + interval '7 days'`).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  acceptedBy: uuid("accepted_by").references(() => users.id, { onDelete: "set null" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
  ...timestamps(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
