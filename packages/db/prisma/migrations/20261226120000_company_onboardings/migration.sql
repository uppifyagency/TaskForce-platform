CREATE TABLE "company_onboardings" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "websiteUrl" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "pages" JSONB NOT NULL DEFAULT '[]',
    "draft" JSONB,
    "chiefBotId" TEXT,
    "groupId" TEXT,
    "team" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_onboardings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "company_onboardings_spaceId_key" ON "company_onboardings"("spaceId");

ALTER TABLE "company_onboardings" ADD CONSTRAINT "company_onboardings_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "company_onboardings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_onboardings_tenant ON "company_onboardings"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY company_onboardings_system ON "company_onboardings"
  USING ((SELECT app_rls_bypass()));
