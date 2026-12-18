export type Auth = any;
export type User = any;
export type FirebaseUser = any;
export type OAuthCredential = any;
export type AuthError = {
  code?: string;
  message?: string;
  customData?: Record<string, unknown>;
};

export const indexedDBLocalPersistence = {};

export const AuthErrorCodes = {
  INVALID_PASSWORD: 'auth/wrong-password',
  USER_DELETED: 'auth/user-not-found',
} as const;

function unsupported(message = 'Firebase Auth is disabled in the extension build. Use the website sign-in flow instead.') {
  const error: AuthError = new Error(message);
  error.code = 'auth/operation-not-supported-in-this-environment';
  error.message = message;
  return error;
}

export function getAuth(): Auth | null {
  return null;
}

export function initializeAuth(): Auth | null {
  return null;
}

export function onAuthStateChanged(_auth: Auth | null, next?: (user: User | null) => void) {
  if (typeof next === 'function') {
    queueMicrotask(() => next(null));
  }
  return () => {};
}

export async function getRedirectResult(): Promise<null> {
  return null;
}

export async function signOut(): Promise<void> {
  return;
}

export async function updateProfile(): Promise<void> {
  return;
}

export async function fetchSignInMethodsForEmail(): Promise<string[]> {
  return [];
}

export async function signInWithEmailAndPassword(): Promise<never> {
  throw unsupported();
}

export async function createUserWithEmailAndPassword(): Promise<never> {
  throw unsupported();
}

export async function signInWithCredential(): Promise<never> {
  throw unsupported();
}

export async function linkWithCredential(): Promise<never> {
  throw unsupported();
}

export async function sendEmailVerification(): Promise<void> {
  throw unsupported();
}

export async function sendPasswordResetEmail(): Promise<void> {
  throw unsupported();
}

export async function verifyPasswordResetCode(): Promise<never> {
  throw unsupported();
}

export async function confirmPasswordReset(): Promise<void> {
  throw unsupported();
}

export async function applyActionCode(): Promise<void> {
  throw unsupported();
}

export class GoogleAuthProvider {
  static PROVIDER_ID = 'google.com';
  providerId = 'google.com';
  addScope(_scope: string) {}
  setCustomParameters(_params: Record<string, string>) {}
  static credential(idToken?: string | null): OAuthCredential {
    return { providerId: 'google.com', idToken: idToken || null };
  }
  static credentialFromError(error: any): OAuthCredential | undefined {
    return error?.customData?.credential;
  }
}

export class TwitterAuthProvider {
  static PROVIDER_ID = 'twitter.com';
  providerId = 'twitter.com';
  static credentialFromError(error: any): OAuthCredential | undefined {
    return error?.customData?.credential;
  }
}

export class FacebookAuthProvider {
  static PROVIDER_ID = 'facebook.com';
  providerId = 'facebook.com';
  addScope(_scope: string) {}
  static credentialFromError(error: any): OAuthCredential | undefined {
    return error?.customData?.credential;
  }
}
