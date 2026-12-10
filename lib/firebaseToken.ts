import { createHash, createSign } from 'node:crypto';

// SERVER ONLY. Mints a Firebase Auth custom token without the firebase-admin SDK
// (a ~1 KB RS256 JWT, so no heavy dependency and no cold-start cost on Vercel).
// The admin browser exchanges it with signInWithCustomToken and then writes to
// RTDB directly: no Vercel function runs per bid.
//
// Needs a service account (Firebase console → Project settings → Service accounts →
// Generate new private key) in env:
//   FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxx@<project>.iam.gserviceaccount.com
//   FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

if (typeof window !== 'undefined') {
    throw new Error('firebaseToken must not be imported in the browser');
}

const AUD = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';

export const firebaseAdminConfigured = Boolean(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY);

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/** Stable Firebase uid for an admin id (email or username), without exposing it. */
export function adminUid(adminId: string): string {
    return 'admin-' + createHash('sha256').update(adminId.toLowerCase()).digest('hex').slice(0, 20);
}

/** Custom token valid for 1 hour (Firebase's maximum). Claims persist into refreshed ID tokens. */
export function mintCustomToken(uid: string, claims: Record<string, unknown>): string {
    const email = process.env.FIREBASE_CLIENT_EMAIL;
    // Vercel env vars often store the key with literal "\n"
    const key = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
    if (!email || !key) throw new Error('FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY are not set');

    const iat = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = b64url(JSON.stringify({ iss: email, sub: email, aud: AUD, iat, exp: iat + 3600, uid, claims }));
    const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(key);
    return `${header}.${payload}.${b64url(signature)}`;
}
