CREATE TYPE "AccessParkingCommunityState" AS ENUM ('reported_available', 'reported_full');

CREATE TABLE "access_parking_community_reports" (
  "site_id" TEXT NOT NULL,
  "reporter_id" TEXT NOT NULL,
  "state" "AccessParkingCommunityState" NOT NULL,
  "observed_at" TIMESTAMP(3) NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "access_parking_community_reports_pkey" PRIMARY KEY ("site_id", "reporter_id"),
  CONSTRAINT "access_parking_reports_expiry_check" CHECK (
    "expires_at" = "observed_at" + INTERVAL '15 minutes'
  ),
  CONSTRAINT "access_parking_community_reports_reporter_id_fkey"
    FOREIGN KEY ("reporter_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "access_parking_reports_site_observed_idx"
  ON "access_parking_community_reports"("site_id", "observed_at" DESC);
CREATE INDEX "access_parking_reports_reporter_expiry_idx"
  ON "access_parking_community_reports"("reporter_id", "expires_at");
CREATE INDEX "access_parking_reports_expiry_idx"
  ON "access_parking_community_reports"("expires_at");
