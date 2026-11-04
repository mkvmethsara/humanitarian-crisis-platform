import { createContext, useContext } from 'react';

export interface AuthContextType {
  token: string | null;
  userRole: string;
  userEmail: string;
  login: (token: string) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextType | null>(null);

function decodeToken(token: string | null): Record<string, unknown> {
  if (!token) {
    return {};
  }

  const payload = token.split('.')[1];
  if (!payload) {
    return {};
  }

  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  return JSON.parse(atob(paddedBase64)) as Record<string, unknown>;
}

export function getRoleFromToken(token: string | null): string {
  try {
    const decodedToken = decodeToken(token);
    const extractedRole =
      decodedToken['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ?? decodedToken.role;

    return Array.isArray(extractedRole) ? String(extractedRole[0] ?? '') : String(extractedRole ?? '');
  } catch {
    return '';
  }
}

export function getEmailFromToken(token: string | null): string {
  try {
    const decodedToken = decodeToken(token);
    const extractedEmail =
      decodedToken.email ??
      decodedToken['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'] ??
      decodedToken.name ??
      decodedToken['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'];

    return typeof extractedEmail === 'string' ? extractedEmail : '';
  } catch {
    return '';
  }
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  return context;
}
