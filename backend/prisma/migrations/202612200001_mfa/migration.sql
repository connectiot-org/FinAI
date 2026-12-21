-- Multi-factor authentication for privileged accounts (DDR F-10).
-- TOTP secrets are base32 strings; recovery codes are stored as sha256
-- digests so a database read cannot reveal usable codes. Pending secrets
-- (mfa_secret set, mfa_enabled_at NULL) only become active after the user
-- proves a working authenticator, and issuing a challenge snapshots the
-- account password hash so a password reset invalidates pending challenges.
ALTER TABLE "Account" ADD COLUMN "mfaSecret" text,
 ADD COLUMN "mfaEnabledAt" timestamptz,
 ADD COLUMN "mfaRecoveryHashes" text[] NOT NULL DEFAULT '{}',
 ADD COLUMN "mfaLastCounter" bigint;
CREATE TABLE "MfaChallenge" (
 "tokenHash" char(64) PRIMARY KEY,
 "userId" uuid NOT NULL,
 "organisationId" uuid NOT NULL,
 "accountHash" char(64) NOT NULL,
 "expiresAt" timestamptz NOT NULL,
 "consumedAt" timestamptz,
 FOREIGN KEY ("userId") REFERENCES "Account"("userId") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "MfaChallenge_expiry" ON "MfaChallenge"("expiresAt");
