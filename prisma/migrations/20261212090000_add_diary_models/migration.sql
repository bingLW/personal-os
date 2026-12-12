-- Phase 5 / PDS: additive diary mirror, sync state, webhook events, analysis runs.
-- No existing table or column is modified.

CREATE TABLE "diary_memo_mirror" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "memosName" TEXT NOT NULL,
    "memosUid" TEXT,
    "content" TEXT NOT NULL DEFAULT '',
    "contentHash" TEXT NOT NULL,
    "creatorName" TEXT,
    "visibility" TEXT,
    "parentMemosName" TEXT,
    "tagsJson" TEXT NOT NULL DEFAULT '[]',
    "attachmentsJson" TEXT,
    "metadataJson" TEXT,
    "createTime" DATETIME NOT NULL,
    "updateTime" DATETIME NOT NULL,
    "displayTime" DATETIME,
    "localDate" TEXT NOT NULL,
    "syncedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "diary_memo_mirror_memosName_key" ON "diary_memo_mirror"("memosName");
CREATE INDEX "diary_memo_mirror_localDate_idx" ON "diary_memo_mirror"("localDate");
CREATE INDEX "diary_memo_mirror_updateTime_idx" ON "diary_memo_mirror"("updateTime");
CREATE INDEX "diary_memo_mirror_deletedAt_idx" ON "diary_memo_mirror"("deletedAt");
CREATE INDEX "diary_memo_mirror_creatorName_idx" ON "diary_memo_mirror"("creatorName");

CREATE TABLE "diary_sync_state" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL DEFAULT 'memos',
    "lastIncrementalSyncAt" DATETIME,
    "lastFullSyncAt" DATETIME,
    "lastSuccessfulFullSyncAt" DATETIME,
    "lastErrorCode" TEXT,
    "lastErrorAt" DATETIME,
    "syncStatus" TEXT NOT NULL DEFAULT 'IDLE',
    "lockToken" TEXT,
    "lockExpiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "diary_webhook_event" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "webhookId" TEXT NOT NULL,
    "activityType" TEXT NOT NULL,
    "memosName" TEXT,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT
);

CREATE UNIQUE INDEX "diary_webhook_event_webhookId_key" ON "diary_webhook_event"("webhookId");
CREATE INDEX "diary_webhook_event_status_receivedAt_idx" ON "diary_webhook_event"("status", "receivedAt");
CREATE INDEX "diary_webhook_event_memosName_idx" ON "diary_webhook_event"("memosName");

CREATE TABLE "diary_analysis_run" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "analysisType" TEXT NOT NULL,
    "periodStart" TEXT NOT NULL,
    "periodEnd" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'GENERATED',
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "contextHash" TEXT NOT NULL,
    "memosCount" INTEGER NOT NULL DEFAULT 0,
    "workFactsCount" INTEGER NOT NULL DEFAULT 0,
    "learningFactsCount" INTEGER NOT NULL DEFAULT 0,
    "fitnessFactsCount" INTEGER NOT NULL DEFAULT 0,
    "omittedCount" INTEGER NOT NULL DEFAULT 0,
    "wasTruncated" BOOLEAN NOT NULL DEFAULT false,
    "resultJson" TEXT NOT NULL,
    "sourceRefsJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "diary_analysis_run_analysisType_periodStart_periodEnd_idx" ON "diary_analysis_run"("analysisType", "periodStart", "periodEnd");
CREATE INDEX "diary_analysis_run_createdAt_idx" ON "diary_analysis_run"("createdAt");
