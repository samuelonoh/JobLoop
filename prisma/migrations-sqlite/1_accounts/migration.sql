-- Accounts, and the data that existed before them.
--
-- Every tenant-owned table gains a NOT NULL userId. The rows already in this
-- database belong to whoever was using it when it was single-user, so this
-- creates one account for them and assigns everything to it.
--
-- That account cannot be logged into: its password hash is "!", which no
-- scrypt verification can ever produce. Claim it with
--   npm run account:password -- <email>
-- which sets a real password, or ignore it and sign up fresh.

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "passwordHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" DATETIME
);

-- The pre-accounts owner. Email and name come from the existing Profile so
-- the account is recognisable; "!" is an impossible hash, so it is locked
-- until a password is set deliberately.
INSERT INTO "User" ("id", "email", "name", "passwordHash", "createdAt")
SELECT 'legacy-owner-0001',
       LOWER(COALESCE(NULLIF("email", ''), 'owner@localhost')),
       COALESCE("fullName", ''),
       '!',
       CURRENT_TIMESTAMP
FROM "Profile" LIMIT 1;

-- No Profile row at all (a database that was never used): still make the
-- account, so the migration leaves the same shape either way.
INSERT INTO "User" ("id", "email", "name", "passwordHash", "createdAt")
SELECT 'legacy-owner-0001', 'owner@localhost', '', '!', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = 'legacy-owner-0001');

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PasswordReset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Application" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'manual',
    "coverText" TEXT NOT NULL DEFAULT '',
    "cvId" TEXT,
    "appliedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" TEXT NOT NULL DEFAULT 'applied',
    "notes" TEXT NOT NULL DEFAULT '',
    "nextActionAt" DATETIME,
    "nextAction" TEXT NOT NULL DEFAULT '',
    "lastActivityAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Application_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Application_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Application_cvId_fkey" FOREIGN KEY ("cvId") REFERENCES "Cv" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Application" ("userId", "appliedAt", "coverText", "cvId", "id", "lastActivityAt", "matchId", "method", "nextAction", "nextActionAt", "notes", "result") SELECT 'legacy-owner-0001', "appliedAt", "coverText", "cvId", "id", "lastActivityAt", "matchId", "method", "nextAction", "nextActionAt", "notes", "result" FROM "Application";
DROP TABLE "Application";
ALTER TABLE "new_Application" RENAME TO "Application";
CREATE UNIQUE INDEX "Application_matchId_key" ON "Application"("matchId");
CREATE INDEX "Application_userId_idx" ON "Application"("userId");
CREATE TABLE "new_ApplicationEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApplicationEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApplicationEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ApplicationEvent" ("userId", "applicationId", "at", "detail", "id", "kind") SELECT 'legacy-owner-0001', "applicationId", "at", "detail", "id", "kind" FROM "ApplicationEvent";
DROP TABLE "ApplicationEvent";
ALTER TABLE "new_ApplicationEvent" RENAME TO "ApplicationEvent";
CREATE INDEX "ApplicationEvent_applicationId_at_idx" ON "ApplicationEvent"("applicationId", "at");
CREATE INDEX "ApplicationEvent_userId_idx" ON "ApplicationEvent"("userId");
CREATE TABLE "new_CoachMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CoachMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CoachMessage" ("userId", "content", "createdAt", "id", "role") SELECT 'legacy-owner-0001', "content", "createdAt", "id", "role" FROM "CoachMessage";
DROP TABLE "CoachMessage";
ALTER TABLE "new_CoachMessage" RENAME TO "CoachMessage";
CREATE INDEX "CoachMessage_userId_idx" ON "CoachMessage"("userId");
CREATE TABLE "new_Company" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ats" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "jobCount" INTEGER,
    "checkedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Company_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Company" ("userId", "ats", "checkedAt", "createdAt", "id", "jobCount", "name", "slug") SELECT 'legacy-owner-0001', "ats", "checkedAt", "createdAt", "id", "jobCount", "name", "slug" FROM "Company";
DROP TABLE "Company";
ALTER TABLE "new_Company" RENAME TO "Company";
CREATE UNIQUE INDEX "Company_userId_ats_slug_key" ON "Company"("userId", "ats", "slug");
CREATE TABLE "new_Cv" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "fileName" TEXT NOT NULL DEFAULT '',
    "fileMime" TEXT NOT NULL DEFAULT '',
    "fileData" BLOB,
    "review" TEXT NOT NULL DEFAULT '',
    "reviewScore" INTEGER NOT NULL DEFAULT 0,
    "reviewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Cv_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Cv" ("userId", "createdAt", "fileData", "fileMime", "fileName", "id", "isActive", "label", "review", "reviewScore", "reviewedAt", "text") SELECT 'legacy-owner-0001', "createdAt", "fileData", "fileMime", "fileName", "id", "isActive", "label", "review", "reviewScore", "reviewedAt", "text" FROM "Cv";
DROP TABLE "Cv";
ALTER TABLE "new_Cv" RENAME TO "Cv";
CREATE INDEX "Cv_userId_idx" ON "Cv"("userId");
CREATE TABLE "new_Interview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "matchId" TEXT,
    "role" TEXT NOT NULL DEFAULT '',
    "company" TEXT NOT NULL DEFAULT '',
    "jobDescription" TEXT NOT NULL DEFAULT '',
    "questions" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Interview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Interview" ("userId", "company", "createdAt", "id", "jobDescription", "matchId", "questions", "role") SELECT 'legacy-owner-0001', "company", "createdAt", "id", "jobDescription", "matchId", "questions", "role" FROM "Interview";
DROP TABLE "Interview";
ALTER TABLE "new_Interview" RENAME TO "Interview";
CREATE INDEX "Interview_userId_idx" ON "Interview"("userId");
CREATE TABLE "new_Loop" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "keywords" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT '',
    "remoteOnly" BOOLEAN NOT NULL DEFAULT true,
    "excludeWords" TEXT NOT NULL DEFAULT '',
    "employmentType" TEXT NOT NULL DEFAULT '',
    "seniority" TEXT NOT NULL DEFAULT '',
    "minSalary" INTEGER NOT NULL DEFAULT 0,
    "workplace" TEXT NOT NULL DEFAULT '',
    "postedWithin" INTEGER NOT NULL DEFAULT 0,
    "maxApplicants" INTEGER NOT NULL DEFAULT 0,
    "sourcesOn" TEXT NOT NULL DEFAULT '',
    "minScore" INTEGER NOT NULL DEFAULT 60,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "schedule" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRunAt" DATETIME,
    CONSTRAINT "Loop_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Loop" ("userId", "active", "createdAt", "employmentType", "excludeWords", "id", "keywords", "lastRunAt", "location", "maxApplicants", "minSalary", "minScore", "postedWithin", "remoteOnly", "schedule", "seniority", "sourcesOn", "title", "workplace") SELECT 'legacy-owner-0001', "active", "createdAt", "employmentType", "excludeWords", "id", "keywords", "lastRunAt", "location", "maxApplicants", "minSalary", "minScore", "postedWithin", "remoteOnly", "schedule", "seniority", "sourcesOn", "title", "workplace" FROM "Loop";
DROP TABLE "Loop";
ALTER TABLE "new_Loop" RENAME TO "Loop";
CREATE INDEX "Loop_userId_idx" ON "Loop"("userId");
CREATE TABLE "new_Match" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "loopId" TEXT NOT NULL,
    "jobUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "score" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'new',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Match_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Match_loopId_fkey" FOREIGN KEY ("loopId") REFERENCES "Loop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Match" ("userId", "company", "createdAt", "description", "id", "jobUrl", "location", "loopId", "reason", "score", "source", "status", "title") SELECT 'legacy-owner-0001', "company", "createdAt", "description", "id", "jobUrl", "location", "loopId", "reason", "score", "source", "status", "title" FROM "Match";
DROP TABLE "Match";
ALTER TABLE "new_Match" RENAME TO "Match";
CREATE INDEX "Match_userId_idx" ON "Match"("userId");
CREATE UNIQUE INDEX "Match_loopId_jobUrl_key" ON "Match"("loopId", "jobUrl");
CREATE TABLE "new_Outreach" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "matchId" TEXT,
    "company" TEXT NOT NULL DEFAULT '',
    "jobTitle" TEXT NOT NULL DEFAULT '',
    "domain" TEXT NOT NULL DEFAULT '',
    "recipient" TEXT NOT NULL DEFAULT '',
    "recipientName" TEXT NOT NULL DEFAULT '',
    "candidates" TEXT NOT NULL DEFAULT '[]',
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" DATETIME,
    "angle" TEXT NOT NULL DEFAULT 'recruiter',
    "followUpSubject" TEXT NOT NULL DEFAULT '',
    "followUpBody" TEXT NOT NULL DEFAULT '',
    "sendCount" INTEGER NOT NULL DEFAULT 0,
    "attachSrc" TEXT NOT NULL DEFAULT '',
    "attachId" TEXT NOT NULL DEFAULT '',
    "verifyStatus" TEXT NOT NULL DEFAULT '',
    "verifyScore" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" DATETIME,
    "verifiedEmail" TEXT NOT NULL DEFAULT '',
    "nextActionAt" DATETIME,
    "nextAction" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "Outreach_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Outreach" ("userId", "angle", "attachId", "attachSrc", "body", "candidates", "company", "createdAt", "domain", "followUpBody", "followUpSubject", "id", "jobTitle", "matchId", "nextAction", "nextActionAt", "recipient", "recipientName", "sendCount", "sentAt", "status", "subject", "verifiedAt", "verifiedEmail", "verifyScore", "verifyStatus") SELECT 'legacy-owner-0001', "angle", "attachId", "attachSrc", "body", "candidates", "company", "createdAt", "domain", "followUpBody", "followUpSubject", "id", "jobTitle", "matchId", "nextAction", "nextActionAt", "recipient", "recipientName", "sendCount", "sentAt", "status", "subject", "verifiedAt", "verifiedEmail", "verifyScore", "verifyStatus" FROM "Outreach";
DROP TABLE "Outreach";
ALTER TABLE "new_Outreach" RENAME TO "Outreach";
CREATE INDEX "Outreach_userId_idx" ON "Outreach"("userId");
CREATE TABLE "new_Profile" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "fullName" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "cvText" TEXT NOT NULL DEFAULT '',
    "answers" TEXT NOT NULL DEFAULT '[]',
    "excludeCompanies" TEXT NOT NULL DEFAULT '',
    "coverSample" TEXT NOT NULL DEFAULT '',
    "templateText" TEXT NOT NULL DEFAULT '',
    "templateName" TEXT NOT NULL DEFAULT '',
    "templateMime" TEXT NOT NULL DEFAULT '',
    "templateData" BLOB,
    "coverTemplateText" TEXT NOT NULL DEFAULT '',
    "coverTemplateName" TEXT NOT NULL DEFAULT '',
    "coverTemplateMime" TEXT NOT NULL DEFAULT '',
    "coverTemplateData" BLOB,
    "cvPending" TEXT NOT NULL DEFAULT '',
    "coverPending" TEXT NOT NULL DEFAULT '',
    "cvReview" TEXT NOT NULL DEFAULT '',
    "cvReviewScore" INTEGER NOT NULL DEFAULT 0,
    "cvReviewedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Profile" ("userId", "answers", "coverPending", "coverSample", "coverTemplateData", "coverTemplateMime", "coverTemplateName", "coverTemplateText", "cvPending", "cvReview", "cvReviewScore", "cvReviewedAt", "cvText", "email", "excludeCompanies", "fullName", "phone", "templateData", "templateMime", "templateName", "templateText", "updatedAt") SELECT 'legacy-owner-0001', "answers", "coverPending", "coverSample", "coverTemplateData", "coverTemplateMime", "coverTemplateName", "coverTemplateText", "cvPending", "cvReview", "cvReviewScore", "cvReviewedAt", "cvText", "email", "excludeCompanies", "fullName", "phone", "templateData", "templateMime", "templateName", "templateText", "updatedAt" FROM "Profile";
DROP TABLE "Profile";
ALTER TABLE "new_Profile" RENAME TO "Profile";
CREATE TABLE "new_Tailoring" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "matchId" TEXT,
    "cvId" TEXT,
    "jobTitle" TEXT NOT NULL DEFAULT '',
    "company" TEXT NOT NULL DEFAULT '',
    "jobDescription" TEXT NOT NULL DEFAULT '',
    "resume" TEXT NOT NULL DEFAULT '',
    "cover" TEXT NOT NULL DEFAULT '',
    "tailored" BOOLEAN NOT NULL DEFAULT true,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Tailoring_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Tailoring" ("userId", "attempt", "company", "cover", "createdAt", "cvId", "id", "jobDescription", "jobTitle", "matchId", "resume", "tailored") SELECT 'legacy-owner-0001', "attempt", "company", "cover", "createdAt", "cvId", "id", "jobDescription", "jobTitle", "matchId", "resume", "tailored" FROM "Tailoring";
DROP TABLE "Tailoring";
ALTER TABLE "new_Tailoring" RENAME TO "Tailoring";
CREATE INDEX "Tailoring_userId_idx" ON "Tailoring"("userId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordReset_tokenHash_key" ON "PasswordReset"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordReset_userId_idx" ON "PasswordReset"("userId");

