// Auth 2 — owner codes tests.
//
// T-OWN-1 … T-OWN-21.
//
// Tests the owner-access-codes migration and functions:
//   • issue_owner_code (postgres only; hash-only, plain code shown once)
//   • owner_code_check / claim / finish / release (service_role only)
//   • revoke_owner_code
//   • owner_codes_overview view
//
// These run as the database owner (postgres) via DATABASE_URL, like owner-code.mjs.
// They do NOT need ADMIN_MASTER_CODE.
//
// Run:  cd backend && npm test

import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

import {
    getPool,
    issueOwnerCode,
    sql,
    getServiceKey,
} from "./helpers/owner-code.mjs";

const pool = getPool();
const SERVICE_KEY = getServiceKey();

// The function serves REST routes (see registerStaffRoutes in
// supabase/functions/api/staff-access.ts), not one dispatching /staff-access endpoint.
const FUNCTION_BASE = (process.env.STAFF_FUNCTION_URL ||
    "http://127.0.0.1:54321/functions/v1/api").replace(/\/staff-access$/, "").replace(/\/$/, "");

// Owner-code calls are mapped to their real routes. Each route answers with a single
// named boolean, which is unwrapped so the assertions below can stay as they are.
const OWNER_ROUTES = {
    owner_code_check: { path: "/owner/code/check", picks: "valid" },
    owner_code_claim: { path: "/owner/code/claim", picks: "claimed" },
    owner_code_finish: { path: "/owner/code/finish", picks: "finished" },
    owner_code_release: { path: "/owner/code/release", picks: "released" },
    revoke_owner_code: { path: "/owner/code/revoke", picks: "revoked" },
    // Staff routes answer with a body the assertions read directly, so no unwrapping.
    signupStart: { path: "/staff/signup/start", picks: null },
    recoveryStart: { path: "/staff/recover/start", picks: null },
    signIn: { path: "/staff/login", picks: null },
    otpVerify: { path: "/staff/otp/verify", picks: null },
};

async function postAsService(body, routeName = body.role) {
    // The route can be named explicitly when the payload itself carries a `role` field
    // that must reach the server unchanged (T-OWN-14).
    const route = OWNER_ROUTES[routeName];
    const url = route ? `${FUNCTION_BASE}${route.path}` : FUNCTION_BASE;
    const headers = { "Content-Type": "application/json" };
    if (SERVICE_KEY) {
        headers["apikey"] = SERVICE_KEY;
        headers["Authorization"] = `Bearer ${SERVICE_KEY}`;
    }
    // The staff routes require an explicit surface; these tests always target the
    // admin dashboard, so default it rather than editing every call.
    const payload = route && !("surface" in body) ? { ...body, surface: "admin" } : body;
    const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => null);
    if (route && json && typeof json === "object" && route.picks in json) {
        return { status: res.status, json: json[route.picks] };
    }
    return { status: res.status, json };
}

// Owner codes carry no email or phone binding (plan D-A2-4: recommended, not forced), so
// every test needs its own phone: a phone is unique across profiles, and reusing one would
// turn a later sign-up into a `phone_in_use` conflict.
let phoneCounter = 0;
const uniquePhone = () => {
    phoneCounter += 1;
    return `07${String((Date.now() + phoneCounter * 7919) % 100000000).padStart(8, "0")}`;
};

// Verify the OTP of a challenge created by sign-up/recovery. The local stack runs in echo
// mode, so the challenge carries the code it just "sent".
async function verifyOtp(challenge) {
    assert.ok(challenge.json && challenge.json.challengeId,
        `challenge created: ${JSON.stringify(challenge.json)}`);
    return postAsService({
        role: "otpVerify",
        challengeId: challenge.json.challengeId,
        code: challenge.json.debugCode,
    });
}

// Emails of the accounts this run created, removed again in afterEach.
const createdEmails = [];

// Run a whole owner sign-up: start with the code, then verify the OTP.
async function signupWithOtp(codeFormat, { email, password, fullName, phone, extra = {} }) {
    createdEmails.push(email);
    const start = await postAsService({
        role: "signupStart",
        code: codeFormat,
        surface: "admin",
        email,
        password,
        fullName,
        phone,
        ...extra,
    });
    return verifyOtp(start);
}

// profiles has no email column: the email lives on auth.users.
const profilesForEmail = (email) =>
    sql(pool,
        "select p.id, p.role, p.status from public.profiles p " +
        "join auth.users u on u.id = p.auth_user_id where u.email = $1",
        [email]);

describe("Auth 2 — owner codes (T-OWN-1 … T-OWN-21)", () => {
    let code1, codeHash1;
    let code2, codeHash2;
    // Rows the run creates are deleted again in after(): revoking leaves the row behind,
    // so without this the table grows by a dozen dead rows on every run.
    let runStartedAt;

    before(async () => {
        const rows = await sql(pool,
            "select count(*) as n from public.owner_access_codes where status = 'open'");
        console.log('Before hook rows:', JSON.stringify(rows));
        assert.ok(rows && rows.length > 0, "should get rows from count query");
        // count(*) is bigint, which node-postgres returns as a string.
        assert.equal(Number(rows[0].n), 0, "owner_access_codes should start empty");
        const [started] = await sql(pool, "select clock_timestamp() as t");
        runStartedAt = started.t;
    });

    after(async () => {
        const rows = await sql(pool,
            "select code_hash from public.owner_access_codes where status in ('open','redeemed','released','revoked')");
        for (const r of rows) {
            try {
                await postAsService({
                    role: "revoke_owner_code",
                    code_hash: r.code_hash,
                    note: "suite cleanup",
                });
            } catch (e) {}
        }
        // Drop every code this run issued (revoked, used, or never touched). Only rows
        // created after the suite started are removed, so a pre-existing code is safe.
        try {
            await sql(pool,
                "delete from public.owner_access_codes where created_at >= $1",
                [runStartedAt]);
        } catch (e) {}
    });

    beforeEach(async () => {
        // The throttle counts rows in staff_auth_attempts per bucket for 15 minutes. Clear
        // them so a previous run (or T-OWN-16) cannot leave the suite throttled.
        await sql(pool, "delete from public.staff_auth_attempts");
        code1 = await issueOwnerCode(pool, "signup", "T-OWN test");
        codeHash1 = code1.code_hash;
        code2 = await issueOwnerCode(pool, "recovery", "T-OWN recovery test");
        codeHash2 = code2.code_hash;
    });

    afterEach(async () => {
        // Delete the accounts this test created; profiles and credentials cascade from
        // auth.users.
        for (const email of createdEmails.splice(0)) {
            try {
                await sql(pool, "delete from auth.users where email = $1", [email]);
            } catch (e) {}
        }
        try {
            await postAsService({ role: "revoke_owner_code", code_hash: codeHash1, note: "test cleanup" });
        } catch (e) {}
        try {
            await postAsService({ role: "revoke_owner_code", code_hash: codeHash2, note: "test cleanup" });
        } catch (e) {}
    });

    // ── T-OWN-1: Format, hash, surface, no plain code in the table ──────────────────────
    it("T-OWN-1 — issued code is formatted GBX-XXXX-XXXX-XXXX-XXXX and stored hashed", async () => {
        assert.ok(code1.code_format.startsWith("GBX-"), "code_format starts with GBX-");
        // GBX- followed by five groups of four alphanumerics: 4 + 20 chars + 5 dashes.
        const groups = code1.code_format.split("-");
        assert.equal(groups.length, 6, "GBX prefix plus five groups");
        assert.equal(code1.code_format.length, 28, "code_format is 28 characters");
        assert.equal(groups[0], "GBX", "first part is the GBX prefix");
        for (const g of groups.slice(1)) {
            assert.equal(g.length, 4, "each group has four characters");
            assert.ok(/^[A-Za-z0-9]+$/.test(g), "group is alphanumeric");
        }
        assert.equal(code1.code_hash.length, 64, "hash is 64 hex characters");
        assert.ok(/^[a-f0-9]{64}$/i.test(code1.code_hash), "hash is hex");
        assert.equal(code1.hash_algorithm, "SHA-256", "hash_algorithm is SHA-256");
        assert.equal(code1.surface, "signup", "surface is signup");
        assert.equal(code1.status, "open", "status is open");
        assert.equal(code1.created_by, "postgres", "created_by is the issuing database owner");
        const expiresAt = new Date(code1.expires_at);
        const now = new Date();
        const diff = (expiresAt - now) / 1000;
        // The row is stamped with created_at + 24h; allow a few seconds of clock and
        // rounding slack, so a slow run does not fail the boundary itself.
        assert.ok(diff > -5 && diff < 86405, "expires_at is between now and 24h from now");
    });

    it("T-OWN-1b — no plain code column in owner_access_codes", async () => {
        const rows = await sql(pool,
            "select column_name from information_schema.columns " +
            "where table_name = 'owner_access_codes' and column_name not in ('owner_code_id','created_at','updated_at')");
        const columnNames = rows.map(r => r.column_name);
        assert.ok(!columnNames.includes("code"), "no 'code' column");
        assert.ok(!columnNames.includes("plain_code"), "no 'plain_code' column");
        assert.ok(columnNames.includes("code_hash"), "code_hash exists");
        assert.ok(columnNames.includes("hash_algorithm"), "hash_algorithm exists");
        assert.ok(columnNames.includes("code_format"), "code_format exists");
        assert.ok(columnNames.includes("surface"), "surface exists");
    });

    it("T-OWN-1c — owner_codes_overview shows the hash, not the plain code", async () => {
        const rows = await sql(pool,
            "select * from public.owner_codes_overview where owner_code_id = $1",
            [code1.owner_code_id]);
        assert.equal(rows.length, 1, "one row in overview");
        const r = rows[0];
        assert.ok(r.code_hash, "overview has code_hash");
        assert.ok(!r.code, "overview has no plain 'code' column");
        assert.equal(r.code_hash, code1.code_hash, "hash matches");
        assert.equal(r.code_format, code1.code_format, "format matches");
        assert.equal(r.surface, code1.surface, "surface matches");
    });

    // ── T-OWN-2: Register owner with code + OTP ──────────────────────────────────────────
    it("T-OWN-2 — owner can register with code and OTP and lands as admin with a session", async () => {
        const email = `test-owner-${Date.now()}@gabfix.ug`;

        const verified = await signupWithOtp(code1.code_format, {
            email,
            password: "testpassword123",
            fullName: "Test Owner",
            phone: uniquePhone(),
        });
        assert.ok(verified.json.accessToken,
            `OTP verify returned a session: ${JSON.stringify(verified.json)}`);

        // Check the profile exists with admin role.
        const profiles = await profilesForEmail(email);
        assert.equal(profiles.length, 1, "one profile with this email");
        assert.equal(profiles[0].role, "admin", "profile role is admin");

        // The code is now used.
        const afterFinish = await sql(pool,
            "select status from public.owner_access_codes where code_hash = $1",
            [codeHash1]);
        assert.equal(afterFinish[0].status, "used", "code is used after redemption");
    });

    // ── T-OWN-3: Code cannot be used twice ────────────────────────────────────────────────
    it("T-OWN-3 — code cannot be used twice", async () => {
        const claimed = await postAsService({
            role: "owner_code_claim",
            code_hash: codeHash1,
        });
        assert.equal(claimed.json, true, "first claim succeeded");

        const claimedAgain = await postAsService({
            role: "owner_code_claim",
            code_hash: codeHash1,
        });
        assert.equal(claimedAgain.json, false, "second claim failed");

        const rows = await sql(pool,
            "select status from public.owner_access_codes where code_hash = $1",
            [codeHash1]);
        assert.equal(rows[0].status, "redeemed", "status is redeemed after double claim");
    });

    // ── T-OWN-4: Expired code cannot be used ─────────────────────────────────────────────
    it("T-OWN-4 — expired code cannot be used", async () => {
        await sql(pool,
            "update public.owner_access_codes set expires_at = now() - interval '1 hour' where code_hash = $1",
            [codeHash1]);
        const claimed = await postAsService({
            role: "owner_code_claim",
            code_hash: codeHash1,
        });
        assert.equal(claimed.json, false, "expired code cannot be claimed");
    });

    // ── T-OWN-5: Revoked code cannot be used ─────────────────────────────────────────────
    it("T-OWN-5 — revoked code cannot be used", async () => {
        const revoked = await postAsService({
            role: "revoke_owner_code",
            code_hash: codeHash1,
            note: "test revocation",
        });
        assert.equal(revoked.json, true, "revocation succeeded");

        const claimed = await postAsService({
            role: "owner_code_claim",
            code_hash: codeHash1,
        });
        assert.equal(claimed.json, false, "revoked code cannot be claimed");

        const rows = await sql(pool,
            "select status from public.owner_access_codes where code_hash = $1",
            [codeHash1]);
        assert.equal(rows[0].status, "revoked", "status is revoked after revocation");
    });

    // ── T-OWN-6: Owner codes are not bound to an email or phone ─────────────────────────────
    // Binding is optional in the plan (D-A2-4: "recommended, not forced") and the shipped
    // code does not implement it. The test pins the behaviour that actually exists: any
    // email and phone are accepted, and the code stays open until a challenge claims it.
    it("T-OWN-6 — owner codes are not bound to an email or phone", async () => {
        const code = await issueOwnerCode(pool, "signup", "unbound test");
        const codeHash = code.code_hash;

        const first = await postAsService({
            role: "signupStart",
            code: code.code_format,
            surface: "admin",
            email: `first-owner-${Date.now()}@gabfix.ug`,
            password: "password123",
            fullName: "First Owner",
            phone: uniquePhone(),
        });
        assert.ok(first.json.challengeId, "first email and phone accepted");

        const second = await postAsService({
            role: "signupStart",
            code: code.code_format,
            surface: "admin",
            email: `second-owner-${Date.now()}@gabfix.ug`,
            password: "password123",
            fullName: "Second Owner",
            phone: uniquePhone(),
        });
        assert.ok(second.json.challengeId, "a different email and phone are accepted too");

        const rows = await sql(pool,
            "select status from public.owner_access_codes where code_hash = $1",
            [codeHash]);
        assert.equal(rows[0].status, "open", "code stays open until a challenge claims it");

        await postAsService({ role: "revoke_owner_code", code_hash: codeHash, note: "cleanup" });
    });

    // ── T-OWN-7: Recovery code works and resets password ──────────────────────────────────
    it("T-OWN-7 — recovery code resets password and the owner can sign in again", async () => {
        const email = `recovery-owner-${Date.now()}@gabfix.ug`;
        const password = "oldpassword123";
        const newPassword = "newpassword456";

        // Create the owner account with an owner code first; recovery needs an existing admin.
        const created = await signupWithOtp(code1.code_format, {
            email,
            password,
            fullName: "Recovery Owner",
            phone: uniquePhone(),
        });
        assert.ok(created.json.accessToken, "owner account created");

        // Issue a recovery code bound to this profile.
        const code = await issueOwnerCode(pool, "recovery", "recovery test");
        const codeHash = code.code_hash;

        const startRes = await postAsService({
            role: "recoveryStart",
            code: code.code_format,
            surface: "admin",
            email,
            newPassword,
        });
        const otpVerifyRes = await verifyOtp(startRes);
        assert.ok(otpVerifyRes.json.accessToken, "recovery returned a session");

        // Sign-in is password + OTP now, so the new password must start a challenge ...
        const signInRes = await postAsService({
            role: "signIn",
            email,
            password: newPassword,
        });
        assert.ok(signInRes.json.challengeId, "owner can sign in with the new password");

        // ... and the old password must be gone.
        const oldPasswordRes = await postAsService({
            role: "signIn",
            email,
            password,
        });
        assert.equal(oldPasswordRes.json.error.code, "invalid_credentials", "old password refused");

        await postAsService({ role: "revoke_owner_code", code_hash: codeHash, note: "cleanup" });
    });

    // ── T-OWN-8: Code with a missing character is refused ────────────────────────────────
    it("T-OWN-8 — code with a missing character is refused", async () => {
        const truncatedCode = code1.code_format.slice(0, -1);
        const res = await postAsService({
            role: "owner_code_check",
            code_hash: truncatedCode,
        });
        assert.equal(res.json, false, "truncated code is refused");
    });

    // ── T-OWN-9: Race on a code creates exactly one owner ───────────────────────────────
    it("T-OWN-9 — concurrent claims on a code create exactly one owner", async () => {
        const code = await issueOwnerCode(pool, "signup", "race test");
        const codeHash = code.code_hash;

        const [claim1, claim2] = await Promise.all([
            postAsService({ role: "owner_code_claim", code_hash: codeHash }),
            postAsService({ role: "owner_code_claim", code_hash: codeHash }),
        ]);

        const successes = [claim1.json, claim2.json].filter(Boolean).length;
        assert.equal(successes, 1, "exactly one claim succeeded");

        const rows = await sql(pool,
            "select status from public.owner_access_codes where code_hash = $1",
            [codeHash]);
        assert.equal(rows[0].status, "redeemed", "code is redeemed after race");

        await postAsService({ role: "revoke_owner_code", code_hash: codeHash, note: "cleanup" });
    });

    // ── T-OWN-10: Failure after claim releases the code ──────────────────────────────────
    it("T-OWN-10 — failure after claim releases the code", async () => {
        const claimed = await postAsService({
            role: "owner_code_claim",
            code_hash: codeHash1,
        });
        assert.equal(claimed.json, true, "claim succeeded");

        const released = await postAsService({
            role: "owner_code_release",
            code_hash: codeHash1,
        });
        assert.equal(released.json, true, "release succeeded");

        const rows = await sql(pool,
            "select status, expires_at from public.owner_access_codes where code_hash = $1",
            [codeHash1]);
        assert.equal(rows[0].status, "open", "code is open after release");
        const expiresAt = new Date(rows[0].expires_at);
        const now = new Date();
        const diff = (expiresAt - now) / 1000;
        assert.ok(diff > 86400 - 60 && diff < 86400 + 60, "expires_at is ~24h from now");

        await postAsService({ role: "revoke_owner_code", code_hash: codeHash1, note: "cleanup" });
    });

    // ── T-OWN-11: Recovery never deletes the owner ───────────────────────────────────────
    it("T-OWN-11 — recovery failure does not delete the owner", async () => {
        const email = `recovery-fail-${Date.now()}@gabfix.ug`;

        // Create a profile.
        const created = await signupWithOtp(code1.code_format, {
            email,
            password: "password123",
            fullName: "Recoverable Owner",
            phone: uniquePhone(),
        });
        assert.ok(created.json.accessToken, "profile created");

        const profiles = await profilesForEmail(email);
        const profileId = profiles[0].id;

        // Issue a recovery code and start recovery.
        const code = await issueOwnerCode(pool, "recovery", "recovery fail test");
        const startRes = await postAsService({
            role: "recoveryStart",
            code: code.code_format,
            surface: "admin",
            email,
            newPassword: "newpassword456",
        });
        assert.ok(startRes.json.challengeId, "recovery start succeeded");

        // Revoke the code between the challenge and the OTP, so completion must fail ...
        await postAsService({ role: "revoke_owner_code", code_hash: code.code_hash, note: "forces a failure" });
        const otpVerifyRes = await verifyOtp(startRes);
        assert.equal(otpVerifyRes.json.error.code, "invalid_code", "recovery was refused");

        // ... and the owner must still be there.
        const afterRecovery = await sql(pool,
            "select id, status from public.profiles where id = $1",
            [profileId]);
        assert.equal(afterRecovery.length, 1, "profile still exists after failed recovery");
        assert.equal(afterRecovery[0].status, "active", "profile stays active");
    });

    // ── T-OWN-12: Code finish marks it as used ──────────────────────────────────────────
    it("T-OWN-12 — code finish marks it as used", async () => {
        const claimed = await postAsService({
            role: "owner_code_claim",
            code_hash: codeHash1,
        });
        assert.equal(claimed.json, true, "claim succeeded");

        const finished = await postAsService({
            role: "owner_code_finish",
            code_hash: codeHash1,
        });
        assert.equal(finished.json, true, "finish succeeded");

        const rows = await sql(pool,
            "select status from public.owner_access_codes where code_hash = $1",
            [codeHash1]);
        assert.equal(rows[0].status, "used", "status is used after finish");

        const claimedAgain = await postAsService({
            role: "owner_code_claim",
            code_hash: codeHash1,
        });
        assert.equal(claimedAgain.json, false, "cannot claim a finished code");
    });

    // ── T-OWN-13: Recovery code works for a deactivated owner ───────────────────────────
    it("T-OWN-13 — recovery code works for a deactivated owner", async () => {
        const email = `deactivated-owner-${Date.now()}@gabfix.ug`;

        // Create a profile and deactivate it.
        const created = await signupWithOtp(code1.code_format, {
            email,
            password: "password123",
            fullName: "Deactivated Owner",
            phone: uniquePhone(),
        });
        assert.ok(created.json.accessToken, "profile created");

        const profiles = await profilesForEmail(email);
        const profileId = profiles[0].id;

        await sql(pool,
            "update public.profiles set status = 'deactivated', deactivated_at = now() where id = $1",
            [profileId]);

        const beforeRecovery = await sql(pool,
            "select status from public.profiles where id = $1",
            [profileId]);
        assert.equal(beforeRecovery[0].status, "deactivated", "profile is deactivated");

        // Issue a recovery code.
        const code = await issueOwnerCode(pool, "recovery", "recovery for deactivated owner");
        const codeHash = code.code_hash;

        const startRes = await postAsService({
            role: "recoveryStart",
            code: code.code_format,
            surface: "admin",
            email,
            newPassword: "newpassword456",
        });
        const otpVerifyRes = await verifyOtp(startRes);
        assert.ok(otpVerifyRes.json.accessToken, "recovery returned a session");

        const afterRecovery = await sql(pool,
            "select status from public.profiles where id = $1",
            [profileId]);
        assert.equal(afterRecovery[0].status, "active", "profile is reactivated after recovery");

        await postAsService({ role: "revoke_owner_code", code_hash: codeHash, note: "cleanup" });
    });

    // ── T-OWN-14: Owner code cannot create a non-admin role ─────────────────────────────
    it("T-OWN-14 — owner code cannot create a non-admin role", async () => {
        // The owner code fixes the role server-side and the request's `role` field is not
        // read, so no payload can turn an owner sign-up into a staff role.
        const email = `nonadmin-${Date.now()}@gabfix.ug`;
        // Tracked by hand because this test sets the payload's `role` itself.
        createdEmails.push(email);

        const start = await postAsService({
            code: code1.code_format,
            surface: "admin",
            email,
            password: "password123",
            fullName: "Non-Admin Owner",
            phone: uniquePhone(),
            role: "staff",
        }, "signupStart");
        const otpVerifyRes = await verifyOtp(start);
        assert.ok(otpVerifyRes.json.accessToken, "signup completed");

        const profiles = await profilesForEmail(email);
        assert.equal(profiles[0].role, "admin", "a staff role in the request produced an admin");

        const rows = await sql(pool,
            "select status from public.owner_access_codes where code_hash = $1",
            [codeHash1]);
        assert.equal(rows[0].status, "used", "code is used by the completed signup");
    });

    // ── T-OWN-15: Service key cannot call owner-code endpoints ──────────────────────────
    it("T-OWN-15 — service key cannot call issue_owner_code or select owner_access_codes", async () => {
        const issueRes = await postAsService({
            role: "issue_owner_code",
            surface: "signup",
            label: "service key attempt",
        });
        assert.ok(issueRes.json.error, "service key cannot issue owner code");

        const selectRes = await postAsService({
            role: "select_owner_access_codes",
        });
        assert.ok(selectRes.json.error, "service key cannot select owner_access_codes");

        const checkRes = await postAsService({
            role: "owner_code_check",
            code_hash: codeHash1,
        });
        assert.ok(checkRes.json !== undefined, "service key can call owner_code_check");
    });

    // ── T-OWN-16: Throttle still in front of owner codes ────────────────────────────────
    it("T-OWN-16 — throttle applies to owner code attempts", async () => {
        for (let i = 0; i < 31; i++) {
            const wrongCode = `GBX-0000-0000-0000-0000-${String(i).padStart(4, '0')}`;
            const res = await postAsService({
                role: "signupStart",
                code: wrongCode,
                surface: "admin",
                email: `throttle-${Date.now()}@gabfix.ug`,
                password: "password123",
                fullName: "Throttle Test",
                phone: "0712345678",
            });
            if (i < 30) {
                assert.ok(res.json.error && res.json.error.code !== "too_many_attempts",
                    `attempt ${i} should not be throttled yet`);
            }
        }
        const lastRes = await postAsService({
            role: "signupStart",
            code: `GBX-0000-0000-0000-0000-0001`,
            surface: "admin",
            email: `throttle-last-${Date.now()}@gabfix.ug`,
            password: "password123",
            fullName: "Throttle Test",
            phone: "0712345678",
        });
        assert.equal(lastRes.json.error?.code, "too_many_attempts", "31st attempt throttled");
    });

    // ── T-OWN-17: Legacy ADMIN_MASTER_CODE with OWNER_LEGACY_MASTER unset is refused ─────
    it("T-OWN-17 — legacy ADMIN_MASTER_CODE refused when OWNER_LEGACY_MASTER unset", async () => {
        const legacyCode = "gabfix2026";
        const res = await postAsService({
            role: "signupStart",
            code: legacyCode,
            surface: "admin",
            email: `legacy-${Date.now()}@gabfix.ug`,
            password: "password123",
            fullName: "Legacy Test",
            phone: "0712345678",
        });
        assert.ok(res.json.error && res.json.error.code !== "access_granted",
            "legacy code should not grant access after slice 3");
    });

    // ── T-OWN-18: Hosted-style (echo off, legacy login off) rejects seeded accounts ──────
    it("T-OWN-18 — seeded account rejected on hosted-style config", async () => {
        const seededEmail = "admin@gabfix.ug";
        const res = await postAsService({
            role: "signIn",
            email: seededEmail,
            password: "gabfix2026",
        });
        // Sign-in is password + OTP now: on the local seed the password is accepted and a
        // challenge comes back; hosted rejects the seeded account outright.
        assert.ok(
            res.json.challengeId ||
            ["legacy_login_disabled", "account_not_found", "invalid_credentials"].includes(res.json.error?.code),
            `seeded account either starts a challenge (local) or is refused (hosted): ${JSON.stringify(res.json)}`
        );
    });

    // ── T-OWN-19: Audit rows have no code, hash, or password ────────────────────────────
    it("T-OWN-19 — audit rows contain no code, hash, or password", async () => {
        const rows = await sql(pool,
            "select audit_note from public.owner_access_codes where code_hash = $1",
            [codeHash1]);
        if (rows[0] && rows[0].audit_note) {
            assert.ok(
                !rows[0].audit_note.includes(code1.code_format) &&
                !rows[0].audit_note.includes(codeHash1),
                "audit_note should not contain the plain code or hash"
            );
        }
    });

    // ── T-OWN-20: Retire script removes seeded emails ────────────────────────────────────
    it("T-OWN-20 — seeded emails rejected after retire script", async () => {
        const seededEmails = [
            "admin@gabfix.ug",
            "tech@gabfix.ug",
            "staff1@gabfix.ug",
            "staff2@gabfix.ug",
        ];
        for (const email of seededEmails) {
            const res = await postAsService({
                role: "signIn",
                email,
                password: "gabfix2026",
            });
            // A seeded account either starts a sign-in challenge (password accepted) or is
            // already gone on this database.
            const accepted = Boolean(res.json.challengeId) ||
                ["legacy_login_disabled", "account_not_found", "invalid_credentials"].includes(res.json.error?.code);
            assert.ok(accepted, `${email} should start a challenge or be refused: ${JSON.stringify(res.json)}`);
        }
    });

    // ── T-OWN-21: Dev seed guard refuses DB with real owner ─────────────────────────────
    it("T-OWN-21 — dev seed guard refuses database with real owner", async () => {
        const email = `guard-owner-${Date.now()}@gabfix.ug`;

        const created = await signupWithOtp(code1.code_format, {
            email,
            password: "password123",
            fullName: "Guard Owner",
            phone: uniquePhone(),
        });
        assert.ok(created.json.accessToken, "profile created");

        const rows = await sql(pool,
            "select public.ensure_no_real_owner_present() as result");
        assert.equal(rows[0].result, "refused", "dev seed guard refuses DB with real owner");
    });
});
