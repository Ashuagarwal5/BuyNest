// Expo declares CSS imports in expo-env.d.ts, which is generated locally and not committed,
// so a fresh copy (CI, a new clone) would fail the type check without this.
declare module '*.css';
