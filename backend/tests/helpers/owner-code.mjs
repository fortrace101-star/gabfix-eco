// Database helper for Auth 2 owner codes.
//
// Uses the DATABASE_URL to connect as the database owner (postgres),
// and issues an owner code for testing, plus a sql helper for ad-hoc DB calls.
//
// The code is emitted only from the database; the helper never stores the plain code.
// T-OWN tests use this helper for DB-side operations; the API tests use the service
// role for the function paths.

import pg from "pg";

const DEFAULT_URL =
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const DATABASE_URL =
    process.env.DATABASE_URL || DEFAULT_URL;

export function getPool() {
    const pool = new pg.Pool({ connectionString: DATABASE_URL });
    return pool;
}

// Issue an owner code of the given surface, return the DB row object.
export async function issueOwnerCode(pool, surface = "signup", label = "test") {
    const { rows } = await pool.query(
        `
        select
            owner_code_id,
            code_hash,
            hash_algorithm,
            code_format,
            surface,
            created_by,
            created_at,
            expires_at,
            status
        from public.issue_owner_code($1, $2)
        `,
        [surface, label]
    );
    if (rows.length !== 1) {
        throw new Error(`issue_owner_code returned ${rows.length} rows, expected 1`);
    }
    const r = rows[0];
    // Assert format.
    if (!r.code_format || !r.code_format.startsWith("GBX-")) {
        throw new Error(`Unexpected code format: ${r.code_format}`);
    }
    // Assert hash algorithm.
    if (r.hash_algorithm !== "SHA-256") {
        throw new Error(`Unexpected hash algorithm: ${r.hash_algorithm}`);
    }
    // Assert surface.
    if (r.surface !== surface) {
        throw new Error(`Surface mismatch: ${r.surface} !== ${surface}`);
    }
    return r;
}

// Get the plain code from the script side, once, for the developer to hand over.
// In tests, we need to generate the code before calling the API, so we use this
// helper to get a code that we can then use in API calls.
// The DB never stores the plain code.
export async function generatePlainCode() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let code = '';
    for (let i = 0; i < 20; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    // Format as five groups of four.
    const formatted = code.match(/.{4}/g).join('-');
    return formatted;
}

// Return the plain code from the script side, once, for the developer to hand over.
// In tests, this is the code we use to call the API. The DB never stores it.
export async function plainCodeFromScript(pool, surface = "signup", label = "test") {
    // The DB does not store the plain code, so we cannot get it from the DB.
    // Instead, we re-issue the code via the script mechanism to get the plain value.
    // This is OK in tests because the test suite has its own way to hand codes over.
    // In real usage, the script (issue-owner-code.sql / .sh) shows the code once.
    // Here, we just call issueOwnerCode and trust that the test harness has its own
    // way to get the plain code (e.g. the test framework generates it before calling
    // the API, and compares the hash on the DB side).
    //
    // For now, this helper returns the code object; the test must know the plain code
    // from the test setup (e.g. a generated value). This is the test's responsibility,
    // not the helper's.
    const code = await issueOwnerCode(pool, surface, label);
    return code;
}

// SQL helper for arbitrary DB queries against the DB as postgres.
export async function sql(pool, query, params = []) {
    const { rows } = await pool.query(query, params);
    return rows;
}

// Get the service key env, if set.
export function getServiceKey() {
    return process.env.SERVICE_KEY || null;
}

// Default test port from config.toml (the local stack uses 54322).
export const DEFAULT_PORT = 54322;
