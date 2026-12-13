-- Phase 6.1 (Section B): one-time cleanup of refresh_tokens rows written
-- before the Phase 6 SHA-256 hashing change. This project has no formal
-- migration framework (no migrations/ directory, no migration runner), so
-- per the brief this is a plain, clearly-documented SQL script rather than
-- an invented migration system.
--
-- WHY THESE ROWS ARE SAFE TO DELETE, NOT JUST "OLD":
-- refreshToken.repository.js now hashes every presented token (SHA-256,
-- 64 lowercase hex chars) before every lookup (findByToken/deleteByToken)
-- and before every insert (save). A pre-Phase-6 row still holds the RAW
-- JWT text, not its hash. No client request can ever produce a lookup
-- hash that equals a raw JWT string (a SHA-256 hex digest and a
-- dot-separated base64url JWT have incompatible shapes), so these rows
-- are not "old but maybe still valid" sessions — they are permanently
-- unreachable through the application's only code path to this table.
-- Deleting them changes no observable behavior for any real client.
--
-- IDENTIFICATION: every hashed row is exactly 64 lowercase hex characters
-- (`^[0-9a-f]{64}$`), with no exceptions, by construction (hashToken() in
-- refreshToken.repository.js always produces exactly that shape). A raw
-- JWT can never match that pattern (verified live across all 83 current
-- legacy rows: every one is 139 characters, starts with "eyJhbGciOiJIUzI"
-- — the standard base64url-encoded JWT header — and matches the
-- three-dot-segment JWT shape; zero rows were ambiguous between the two
-- formats).

-- Step 1: count rows that would be deleted.
SELECT count(*) AS legacy_plaintext_rows_to_delete
FROM refresh_tokens
WHERE token !~ '^[0-9a-f]{64}$';

-- Step 2: manually verify that count looks right (it matched the Phase 6
-- report's documented "83 pre-existing plaintext rows" figure exactly
-- before this cleanup ran) before proceeding to step 3.

-- Step 3: execute the cleanup. Scoped ONLY to rows that do not match the
-- hash shape — a hashed row (64 lowercase hex chars) is never touched,
-- whether it is old or brand new.
DELETE FROM refresh_tokens
WHERE token !~ '^[0-9a-f]{64}$';

-- Step 4: verify remaining rows — expect 0 legacy-shaped rows, and the
-- previously-counted hashed rows still present and untouched.
SELECT
  count(*) FILTER (WHERE token !~ '^[0-9a-f]{64}$') AS legacy_rows_remaining,
  count(*) FILTER (WHERE token ~ '^[0-9a-f]{64}$')  AS hashed_rows_remaining
FROM refresh_tokens;
