-- CreateTable
CREATE TABLE "mcp_api_token" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "tokenPrefix" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "scopesJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" DATETIME,
    "expiresAt" DATETIME,
    "revokedAt" DATETIME
);

-- CreateTable
CREATE TABLE "mcp_audit_log" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenId" TEXT,
    "clientName" TEXT,
    "toolName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "durationMs" INTEGER NOT NULL,
    "resultCount" INTEGER,
    "requestId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "mcp_api_token_tokenHash_key" ON "mcp_api_token"("tokenHash");

-- CreateIndex
CREATE INDEX "mcp_api_token_revokedAt_idx" ON "mcp_api_token"("revokedAt");

-- CreateIndex
CREATE INDEX "mcp_audit_log_tokenId_createdAt_idx" ON "mcp_audit_log"("tokenId", "createdAt");

-- CreateIndex
CREATE INDEX "mcp_audit_log_createdAt_idx" ON "mcp_audit_log"("createdAt");
