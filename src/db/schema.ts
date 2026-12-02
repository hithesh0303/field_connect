import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

// 1. roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // 'admin' | 'enumerator' | 'researcher'
  description: text('description').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    roleId: integer('role_id')
      .references(() => roles.id)
      .notNull(),
    phone: text('phone').default(''),
    organization: text('organization').default('FieldCollect NGO Partner'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_users_role_id').on(table.roleId)]
);

// 3. enumerators
export const enumerators = pgTable(
  'enumerators',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    employeeCode: text('employee_code').notNull().unique(),
    assignedRegion: text('assigned_region').notNull(),
    deviceId: text('device_id').default(''),
    gpsConsentGranted: boolean('gps_consent_granted').default(false).notNull(),
    lastSyncAt: timestamp('last_sync_at'),
    status: text('status').default('active').notNull(), // 'active' | 'inactive' | 'field_offline'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_enumerators_region').on(table.assignedRegion)]
);

// 4. researchers
export const researchers = pgTable('researchers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  department: text('department').default('Field Research').notNull(),
  institution: text('institution').default('NGO Research Unit').notNull(),
  clearanceLevel: text('clearance_level').default('standard').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. households
export const households = pgTable(
  'households',
  {
    id: serial('id').primaryKey(),
    householdCode: text('household_code').notNull().unique(),
    clientUuid: text('client_uuid').notNull().unique(),
    headName: text('head_name').notNull(),
    phone: text('phone').default(''),
    villageOrWard: text('village_or_ward').notNull(),
    district: text('district').notNull(),
    addressNotes: text('address_notes').default(''),
    memberCount: integer('member_count').default(1).notNull(),
    registeredBy: integer('registered_by').references(() => users.id),
    version: integer('version').default(1).notNull(), // Optimistic concurrency control
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_households_district').on(table.district),
    index('idx_households_village').on(table.villageOrWard),
  ]
);

// 6. household_members
export const householdMembers = pgTable(
  'household_members',
  {
    id: serial('id').primaryKey(),
    householdId: integer('household_id')
      .references(() => households.id, { onDelete: 'cascade' })
      .notNull(),
    fullName: text('full_name').notNull(),
    relationship: text('relationship').notNull(),
    age: integer('age'),
    gender: text('gender').default('unspecified'),
    educationLevel: text('education_level').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_household_members_hh').on(table.householdId)]
);

// 7. surveys
export const surveys = pgTable(
  'surveys',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').default('').notNull(),
    category: text('category').default('Household Baseline').notNull(),
    isTemplate: boolean('is_template').default(false).notNull(),
    status: text('status').default('draft').notNull(), // 'draft' | 'published' | 'archived'
    currentVersion: integer('current_version').default(1).notNull(),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_surveys_status').on(table.status)]
);

// 8. survey_versions
export const surveyVersions = pgTable(
  'survey_versions',
  {
    id: serial('id').primaryKey(),
    surveyId: integer('survey_id')
      .references(() => surveys.id, { onDelete: 'cascade' })
      .notNull(),
    versionNumber: integer('version_number').notNull(),
    changeNotes: text('change_notes').default('Initial version').notNull(),
    schemaSnapshotJson: text('schema_snapshot_json').notNull(),
    publishedAt: timestamp('published_at').defaultNow().notNull(),
    createdBy: integer('created_by').references(() => users.id),
  },
  (table) => [
    uniqueIndex('uq_survey_version').on(table.surveyId, table.versionNumber),
  ]
);

// 9. survey_sections
export const surveySections = pgTable(
  'survey_sections',
  {
    id: serial('id').primaryKey(),
    surveyVersionId: integer('survey_version_id')
      .references(() => surveyVersions.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').default(''),
    orderIndex: integer('order_index').default(0).notNull(),
  },
  (table) => [index('idx_survey_sections_ver').on(table.surveyVersionId)]
);

// 10. survey_questions
export const surveyQuestions = pgTable(
  'survey_questions',
  {
    id: serial('id').primaryKey(),
    sectionId: integer('section_id')
      .references(() => surveySections.id, { onDelete: 'cascade' })
      .notNull(),
    questionKey: text('question_key').notNull(),
    label: text('label').notNull(),
    questionType: text('question_type').notNull(),
    isRequired: boolean('is_required').default(false).notNull(),
    minValue: doublePrecision('min_value'),
    maxValue: doublePrecision('max_value'),
    optionsJson: text('options_json').default('[]'),
    conditionalRuleJson: text('conditional_rule_json'),
    helpText: text('help_text').default(''),
    orderIndex: integer('order_index').default(0).notNull(),
  },
  (table) => [index('idx_survey_questions_sec').on(table.sectionId)]
);

// 11. survey_assignments
export const surveyAssignments = pgTable(
  'survey_assignments',
  {
    id: serial('id').primaryKey(),
    surveyId: integer('survey_id')
      .references(() => surveys.id, { onDelete: 'cascade' })
      .notNull(),
    enumeratorUserId: integer('enumerator_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    assignedBy: integer('assigned_by').references(() => users.id),
    targetRegion: text('target_region').notNull(),
    targetCount: integer('target_count').default(25).notNull(),
    dueDate: text('due_date').notNull(),
    status: text('status').default('assigned').notNull(), // 'assigned' | 'in_progress' | 'completed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_assignments_enum').on(table.enumeratorUserId),
    index('idx_assignments_survey').on(table.surveyId),
  ]
);

// 12. survey_responses
export const surveyResponses = pgTable(
  'survey_responses',
  {
    id: serial('id').primaryKey(),
    submissionUuid: text('submission_uuid').notNull().unique(), // Idempotency key
    surveyId: integer('survey_id')
      .references(() => surveys.id, { onDelete: 'cascade' })
      .notNull(),
    surveyVersionNumber: integer('survey_version_number').default(1).notNull(),
    householdId: integer('household_id').references(() => households.id, {
      onDelete: 'set null',
    }),
    enumeratorUserId: integer('enumerator_user_id')
      .references(() => users.id)
      .notNull(),
    startedAt: timestamp('started_at').notNull(),
    submittedAt: timestamp('submitted_at').notNull(),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
    gpsLatitude: doublePrecision('gps_latitude'),
    gpsLongitude: doublePrecision('gps_longitude'),
    gpsAccuracy: doublePrecision('gps_accuracy'),
    completionPct: integer('completion_pct').default(100).notNull(),
    qualityScore: integer('quality_score').default(100).notNull(),
    status: text('status').default('synced').notNull(), // 'synced' | 'flagged' | 'conflict' | 'verified'
    conflictReason: text('conflict_reason'),
    baseVersion: integer('base_version').default(1).notNull(),
    payloadHash: text('payload_hash').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_responses_survey').on(table.surveyId),
    index('idx_responses_enum').on(table.enumeratorUserId),
    index('idx_responses_status').on(table.status),
    index('idx_responses_hh').on(table.householdId),
  ]
);

// 13. response_answers
export const responseAnswers = pgTable(
  'response_answers',
  {
    id: serial('id').primaryKey(),
    responseId: integer('response_id')
      .references(() => surveyResponses.id, { onDelete: 'cascade' })
      .notNull(),
    questionKey: text('question_key').notNull(),
    questionLabel: text('question_label').notNull(),
    answerValue: text('answer_value').default('').notNull(),
    attachmentDataUrl: text('attachment_data_url'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_answers_response').on(table.responseId)]
);

// 14. household_locations
export const householdLocations = pgTable(
  'household_locations',
  {
    id: serial('id').primaryKey(),
    householdId: integer('household_id')
      .references(() => households.id, { onDelete: 'cascade' })
      .notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    accuracyMeters: doublePrecision('accuracy_meters'),
    capturedBy: integer('captured_by').references(() => users.id),
    consentRecorded: boolean('consent_recorded').default(true).notNull(),
    capturedAt: timestamp('captured_at').defaultNow().notNull(),
  },
  (table) => [index('idx_hh_locations_hh').on(table.householdId)]
);

// 15. sync_logs
export const syncLogs = pgTable(
  'sync_logs',
  {
    id: serial('id').primaryKey(),
    submissionUuid: text('submission_uuid').notNull(),
    userId: integer('user_id').references(() => users.id),
    operationType: text('operation_type').notNull(), // 'response_sync' | 'household_sync' | 'conflict_resolve'
    status: text('status').notNull(), // 'success' | 'duplicate_ignored' | 'conflict' | 'failed'
    httpStatus: integer('http_status').default(200).notNull(),
    errorMessage: text('error_message'),
    clientTimestamp: timestamp('client_timestamp').notNull(),
    serverTimestamp: timestamp('server_timestamp').defaultNow().notNull(),
  },
  (table) => [
    index('idx_sync_logs_user').on(table.userId),
    index('idx_sync_logs_uuid').on(table.submissionUuid),
  ]
);

// 16. data_quality_flags
export const dataQualityFlags = pgTable(
  'data_quality_flags',
  {
    id: serial('id').primaryKey(),
    responseId: integer('response_id')
      .references(() => surveyResponses.id, { onDelete: 'cascade' })
      .notNull(),
    flagType: text('flag_type').notNull(), // 'missing_mandatory' | 'duplicate_household' | 'out_of_range' | 'inconsistent_answer' | 'suspicious_speed' | 'missing_gps'
    severity: text('severity').default('medium').notNull(), // 'low' | 'medium' | 'high'
    description: text('description').notNull(),
    resolved: boolean('resolved').default(false).notNull(),
    resolvedBy: integer('resolved_by').references(() => users.id),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_quality_flags_resp').on(table.responseId),
    index('idx_quality_flags_resolved').on(table.resolved),
  ]
);

// 17. enumerator_activity
export const enumeratorActivity = pgTable(
  'enumerator_activity',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    activityType: text('activity_type').notNull(),
    description: text('description').notNull(),
    gpsLatitude: doublePrecision('gps_latitude'),
    gpsLongitude: doublePrecision('gps_longitude'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_enum_activity_user').on(table.userId)]
);

// 18. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').default(''),
    detailsJson: text('details_json').default('{}'),
    ipAddress: text('ip_address').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_logs_created').on(table.createdAt)]
);

// Drizzle Relations
export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(users),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  role: one(roles, { fields: [users.roleId], references: [roles.id] }),
  enumeratorProfile: one(enumerators, {
    fields: [users.id],
    references: [enumerators.userId],
  }),
  researcherProfile: one(researchers, {
    fields: [users.id],
    references: [researchers.userId],
  }),
  assignments: many(surveyAssignments),
  responses: many(surveyResponses),
}));

export const householdsRelations = relations(households, ({ many }) => ({
  members: many(householdMembers),
  locations: many(householdLocations),
  responses: many(surveyResponses),
}));

export const householdMembersRelations = relations(householdMembers, ({ one }) => ({
  household: one(households, {
    fields: [householdMembers.householdId],
    references: [households.id],
  }),
}));

export const householdLocationsRelations = relations(householdLocations, ({ one }) => ({
  household: one(households, {
    fields: [householdLocations.householdId],
    references: [households.id],
  }),
}));

export const surveysRelations = relations(surveys, ({ many }) => ({
  versions: many(surveyVersions),
  assignments: many(surveyAssignments),
  responses: many(surveyResponses),
}));

export const surveyVersionsRelations = relations(surveyVersions, ({ one, many }) => ({
  survey: one(surveys, {
    fields: [surveyVersions.surveyId],
    references: [surveys.id],
  }),
  sections: many(surveySections),
}));

export const surveySectionsRelations = relations(surveySections, ({ one, many }) => ({
  version: one(surveyVersions, {
    fields: [surveySections.surveyVersionId],
    references: [surveyVersions.id],
  }),
  questions: many(surveyQuestions),
}));

export const surveyQuestionsRelations = relations(surveyQuestions, ({ one }) => ({
  section: one(surveySections, {
    fields: [surveyQuestions.sectionId],
    references: [surveySections.id],
  }),
}));

export const surveyResponsesRelations = relations(surveyResponses, ({ one, many }) => ({
  survey: one(surveys, {
    fields: [surveyResponses.surveyId],
    references: [surveys.id],
  }),
  household: one(households, {
    fields: [surveyResponses.householdId],
    references: [households.id],
  }),
  enumerator: one(users, {
    fields: [surveyResponses.enumeratorUserId],
    references: [users.id],
  }),
  answers: many(responseAnswers),
  flags: many(dataQualityFlags),
}));

export const responseAnswersRelations = relations(responseAnswers, ({ one }) => ({
  response: one(surveyResponses, {
    fields: [responseAnswers.responseId],
    references: [surveyResponses.id],
  }),
}));

export const dataQualityFlagsRelations = relations(dataQualityFlags, ({ one }) => ({
  response: one(surveyResponses, {
    fields: [dataQualityFlags.responseId],
    references: [surveyResponses.id],
  }),
}));
