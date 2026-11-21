import { createContext, useContext } from 'react';

export interface AuthContextType {
  token: string | null;
  userRole: string;
  userEmail: string;
  userId: string;
  login: (token: string) => void;
  logout: () => void;
}

export interface AuthTokenState {
  role: string;
  email: string;
  userId: string;
}

export const AuthContext = createContext<AuthContextType | null>(null);

function decodeToken(token: string | null): Record<string, unknown> {
  if (!token) {
    return {};
  }

  const tokenParts = token.split('.');
  if (tokenParts.length !== 3) {
    return {};
  }

  const payload = tokenParts[1];
  if (!payload) {
    return {};
  }

  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  return JSON.parse(atob(paddedBase64)) as Record<string, unknown>;
}

export function getAuthStateFromToken(token: string | null): AuthTokenState | null {
  try {
    const decodedToken = decodeToken(token);
    const expiresAt = decodedToken.exp;
    if (typeof expiresAt === 'number' && expiresAt <= Date.now() / 1000) {
      return null;
    }

    const extractedRole =
      decodedToken['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ?? decodedToken.role;
    const role = Array.isArray(extractedRole) ? String(extractedRole[0] ?? '') : String(extractedRole ?? '');
    const extractedEmail =
      decodedToken.email ??
      decodedToken['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'] ??
      decodedToken.name ??
      decodedToken['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'];
    const email = typeof extractedEmail === 'string' ? extractedEmail : '';
    const extractedUserId =
      decodedToken.sub ??
      decodedToken['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'];
    const userId = typeof extractedUserId === 'string' ? extractedUserId : '';

    return role && email ? { role, email, userId } : null;
  } catch {
    return null;
  }
}

export function getRoleFromToken(token: string | null): string {
  return getAuthStateFromToken(token)?.role ?? '';
}

export function getEmailFromToken(token: string | null): string {
  return getAuthStateFromToken(token)?.email ?? '';
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  return context;
}
