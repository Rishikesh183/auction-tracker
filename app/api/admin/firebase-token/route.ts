import { NextResponse } from 'next/server';
import { usingDefaultCredentials, withAdmin } from '@/lib/adminAuth';
import { adminUid, firebaseAdminConfigured, mintCustomToken } from '@/lib/firebaseToken';

export const dynamic = 'force-dynamic';

// POST: a Firebase custom token with { admin: true } for the signed-in admin.
// Called once per admin session (Firebase refreshes the ID token itself), so the
// auction console writes bids straight to RTDB with no Vercel function per bid.
// Sits under /api/admin, so the Clerk middleware runs here too.
export const POST = withAdmin(async (_req, admin) => {
    if (usingDefaultCredentials) {
        // The fallback demo logins are public knowledge: never hand them write access to the live auction.
        return NextResponse.json(
            { error: 'Set Clerk keys, or ADMIN_USERNAME and ADMIN_PASSWORD, before using the auction console' },
            { status: 403 }
        );
    }
    if (!firebaseAdminConfigured) {
        return NextResponse.json({ error: 'FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY are not set' }, { status: 500 });
    }
    try {
        const token = mintCustomToken(adminUid(admin.id), { admin: true });
        return NextResponse.json({ token }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
        console.error('firebase token', e);
        return NextResponse.json({ error: 'Could not mint Firebase token' }, { status: 500 });
    }
});
