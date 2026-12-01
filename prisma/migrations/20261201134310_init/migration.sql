-- CreateTable
CREATE TABLE "owner_account" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "singletonKey" INTEGER NOT NULL DEFAULT 1,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    "locale" TEXT NOT NULL DEFAULT 'zh-CN',
    "weekStartsOn" INTEGER NOT NULL DEFAULT 1,
    "dateFormat" TEXT NOT NULL DEFAULT 'yyyy-MM-dd',
    "theme" TEXT NOT NULL DEFAULT 'system',
    "lastLoginAt" DATETIME,
    "passwordChangedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "absoluteExpiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "userAgent" TEXT,
    "ipHash" TEXT,
    CONSTRAINT "session_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "owner_account" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "auth_throttle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "firstFailureAt" DATETIME,
    "lastFailureAt" DATETIME,
    "lockedUntil" DATETIME,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "clientName" TEXT,
    "description" TEXT,
    "phase" TEXT NOT NULL DEFAULT 'PRE_SALES',
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "plannedStartAt" DATETIME,
    "plannedEndAt" DATETIME,
    "actualStartAt" DATETIME,
    "actualEndAt" DATETIME,
    "healthNote" TEXT,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "task" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT,
    "parentTaskId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "assigneeLabel" TEXT,
    "plannedStartAt" DATETIME,
    "dueAt" DATETIME,
    "completedAt" DATETIME,
    "estimateMinutes" INTEGER,
    "actualMinutes" INTEGER,
    "tagsJson" TEXT,
    "sourceCaptureId" TEXT,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "task_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "task_parentTaskId_fkey" FOREIGN KEY ("parentTaskId") REFERENCES "task" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "task_sourceCaptureId_fkey" FOREIGN KEY ("sourceCaptureId") REFERENCES "quick_capture" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "milestone" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "plannedAt" DATETIME,
    "forecastAt" DATETIME,
    "completedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "acceptanceCriteria" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "milestone_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "raid_item" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "severity" TEXT,
    "likelihood" TEXT,
    "ownerLabel" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "identifiedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "targetResolutionAt" DATETIME,
    "mitigation" TEXT,
    "closureNote" TEXT,
    "closedAt" DATETIME,
    "relatedTaskId" TEXT,
    "relatedMilestoneId" TEXT,
    "sourceCaptureId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "raid_item_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "raid_item_relatedTaskId_fkey" FOREIGN KEY ("relatedTaskId") REFERENCES "task" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "raid_item_relatedMilestoneId_fkey" FOREIGN KEY ("relatedMilestoneId") REFERENCES "milestone" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "raid_item_sourceCaptureId_fkey" FOREIGN KEY ("sourceCaptureId") REFERENCES "quick_capture" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "work_log" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT,
    "occurredAt" DATETIME NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "content" TEXT NOT NULL,
    "outcome" TEXT,
    "blocker" TEXT,
    "nextAction" TEXT,
    "durationMinutes" INTEGER,
    "sourceCaptureId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "work_log_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "work_log_sourceCaptureId_fkey" FOREIGN KEY ("sourceCaptureId") REFERENCES "quick_capture" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quick_capture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientCaptureId" TEXT NOT NULL,
    "rawText" TEXT NOT NULL,
    "domain" TEXT NOT NULL DEFAULT 'UNCLASSIFIED',
    "entryType" TEXT,
    "occurredAt" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "projectId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'WEB',
    "suggestionJson" TEXT,
    "confirmedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "quick_capture_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "activity_event" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "domain" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "occurredAt" DATETIME NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "invalidatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "beforeJson" TEXT,
    "afterJson" TEXT,
    "actor" TEXT NOT NULL DEFAULT 'OWNER',
    "ipHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "workout_session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workoutType" TEXT NOT NULL DEFAULT 'STRENGTH',
    "occurredAt" DATETIME NOT NULL,
    "durationMinutes" INTEGER,
    "perceivedEffort" INTEGER,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "exercise" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "isCustom" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "exercise_set" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "exerciseId" TEXT,
    "exerciseNameSnapshot" TEXT NOT NULL,
    "setOrder" INTEGER NOT NULL,
    "weight" REAL,
    "weightUnit" TEXT,
    "reps" INTEGER,
    "durationSeconds" INTEGER,
    "distance" REAL,
    "distanceUnit" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "exercise_set_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "workout_session" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "exercise_set_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "exercise" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "body_metric" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "metricType" TEXT NOT NULL,
    "value" REAL NOT NULL,
    "unit" TEXT NOT NULL,
    "measuredAt" DATETIME NOT NULL,
    "method" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "learning_goal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "startAt" DATETIME,
    "targetAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "study_session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "goalId" TEXT,
    "occurredAt" DATETIME NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "resource" TEXT,
    "completionNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "study_session_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "learning_goal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "daily_review" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "localDate" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "highlights" TEXT,
    "unfinished" TEXT,
    "reasons" TEXT,
    "personalNote" TEXT,
    "aiDraft" TEXT,
    "finalText" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "weekly_review" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "weekStartLocalDate" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "factsJson" TEXT NOT NULL,
    "aiDraft" TEXT,
    "finalText" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "owner_account_singletonKey_key" ON "owner_account"("singletonKey");

-- CreateIndex
CREATE UNIQUE INDEX "owner_account_email_key" ON "owner_account"("email");

-- CreateIndex
CREATE UNIQUE INDEX "session_tokenHash_key" ON "session"("tokenHash");

-- CreateIndex
CREATE INDEX "session_ownerId_expiresAt_idx" ON "session"("ownerId", "expiresAt");

-- CreateIndex
CREATE INDEX "session_expiresAt_idx" ON "session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "auth_throttle_key_key" ON "auth_throttle"("key");

-- CreateIndex
CREATE INDEX "auth_throttle_lockedUntil_idx" ON "auth_throttle"("lockedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "project_code_key" ON "project"("code");

-- CreateIndex
CREATE INDEX "project_status_idx" ON "project"("status");

-- CreateIndex
CREATE INDEX "project_phase_idx" ON "project"("phase");

-- CreateIndex
CREATE INDEX "project_plannedEndAt_idx" ON "project"("plannedEndAt");

-- CreateIndex
CREATE INDEX "project_updatedAt_idx" ON "project"("updatedAt");

-- CreateIndex
CREATE INDEX "project_archivedAt_idx" ON "project"("archivedAt");

-- CreateIndex
CREATE INDEX "task_projectId_status_idx" ON "task"("projectId", "status");

-- CreateIndex
CREATE INDEX "task_status_dueAt_idx" ON "task"("status", "dueAt");

-- CreateIndex
CREATE INDEX "task_dueAt_idx" ON "task"("dueAt");

-- CreateIndex
CREATE INDEX "task_parentTaskId_idx" ON "task"("parentTaskId");

-- CreateIndex
CREATE INDEX "task_sourceCaptureId_idx" ON "task"("sourceCaptureId");

-- CreateIndex
CREATE INDEX "milestone_projectId_status_idx" ON "milestone"("projectId", "status");

-- CreateIndex
CREATE INDEX "milestone_plannedAt_idx" ON "milestone"("plannedAt");

-- CreateIndex
CREATE INDEX "milestone_forecastAt_idx" ON "milestone"("forecastAt");

-- CreateIndex
CREATE INDEX "raid_item_projectId_status_idx" ON "raid_item"("projectId", "status");

-- CreateIndex
CREATE INDEX "raid_item_type_idx" ON "raid_item"("type");

-- CreateIndex
CREATE INDEX "raid_item_status_targetResolutionAt_idx" ON "raid_item"("status", "targetResolutionAt");

-- CreateIndex
CREATE INDEX "raid_item_severity_idx" ON "raid_item"("severity");

-- CreateIndex
CREATE INDEX "work_log_projectId_occurredAt_idx" ON "work_log"("projectId", "occurredAt");

-- CreateIndex
CREATE INDEX "work_log_occurredAt_idx" ON "work_log"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "quick_capture_clientCaptureId_key" ON "quick_capture"("clientCaptureId");

-- CreateIndex
CREATE INDEX "quick_capture_domain_status_idx" ON "quick_capture"("domain", "status");

-- CreateIndex
CREATE INDEX "quick_capture_occurredAt_idx" ON "quick_capture"("occurredAt");

-- CreateIndex
CREATE INDEX "quick_capture_projectId_idx" ON "quick_capture"("projectId");

-- CreateIndex
CREATE INDEX "quick_capture_status_idx" ON "quick_capture"("status");

-- CreateIndex
CREATE INDEX "activity_event_occurredAt_idx" ON "activity_event"("occurredAt");

-- CreateIndex
CREATE INDEX "activity_event_domain_occurredAt_idx" ON "activity_event"("domain", "occurredAt");

-- CreateIndex
CREATE INDEX "activity_event_entityType_entityId_idx" ON "activity_event"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_event_entityType_entityId_idx" ON "audit_event"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_event_action_createdAt_idx" ON "audit_event"("action", "createdAt");

-- CreateIndex
CREATE INDEX "audit_event_createdAt_idx" ON "audit_event"("createdAt");

-- CreateIndex
CREATE INDEX "workout_session_occurredAt_idx" ON "workout_session"("occurredAt");

-- CreateIndex
CREATE INDEX "workout_session_workoutType_occurredAt_idx" ON "workout_session"("workoutType", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "exercise_name_key" ON "exercise"("name");

-- CreateIndex
CREATE INDEX "exercise_set_exerciseId_idx" ON "exercise_set"("exerciseId");

-- CreateIndex
CREATE UNIQUE INDEX "exercise_set_sessionId_setOrder_key" ON "exercise_set"("sessionId", "setOrder");

-- CreateIndex
CREATE INDEX "body_metric_metricType_measuredAt_idx" ON "body_metric"("metricType", "measuredAt");

-- CreateIndex
CREATE INDEX "body_metric_measuredAt_idx" ON "body_metric"("measuredAt");

-- CreateIndex
CREATE INDEX "learning_goal_status_idx" ON "learning_goal"("status");

-- CreateIndex
CREATE INDEX "learning_goal_targetAt_idx" ON "learning_goal"("targetAt");

-- CreateIndex
CREATE INDEX "study_session_goalId_occurredAt_idx" ON "study_session"("goalId", "occurredAt");

-- CreateIndex
CREATE INDEX "study_session_occurredAt_idx" ON "study_session"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "daily_review_localDate_key" ON "daily_review"("localDate");

-- CreateIndex
CREATE UNIQUE INDEX "weekly_review_weekStartLocalDate_key" ON "weekly_review"("weekStartLocalDate");
