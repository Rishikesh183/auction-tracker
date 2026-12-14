'use client';

import type { FirebaseApp } from 'firebase/app';

// Firebase client, loaded lazily so pages that never touch the auction don't ship it.
// The database MUST live in asia-southeast1 (Singapore) for low latency from India:
// NEXT_PUBLIC_FIREBASE_DATABASE_URL looks like
//   https://<project>-default-rtdb.asia-southeast1.firebasedatabase.app

const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const firebaseConfigured = Boolean(config.apiKey && config.databaseURL && config.projectId);

export type DbMod = typeof import('firebase/database');
export type AuthMod = typeof import('firebase/auth');

let appP: Promise<FirebaseApp> | null = null;

function getApp(): Promise<FirebaseApp> {
    if (!firebaseConfigured) return Promise.reject(new Error('Firebase is not configured (NEXT_PUBLIC_FIREBASE_* env vars)'));
    appP ??= import('firebase/app').then(({ initializeApp, getApps }) => getApps()[0] ?? initializeApp(config));
    return appP;
}

/** The RTDB instance plus the firebase/database module (ref, onValue, update, ...). */
export async function getDb() {
    const [app, m] = await Promise.all([getApp(), import('firebase/database')]);
    return { db: m.getDatabase(app), m };
}

/** Firebase Auth instance plus module. Only loaded when someone chats or an admin signs in. */
export async function getFirebaseAuth() {
    const [app, m] = await Promise.all([getApp(), import('firebase/auth')]);
    return { auth: m.getAuth(app), m };
}
