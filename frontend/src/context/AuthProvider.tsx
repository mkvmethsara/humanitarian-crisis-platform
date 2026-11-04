import { useState, type ReactNode } from 'react';
import { AuthContext, getEmailFromToken, getRoleFromToken } from './AuthContext';

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('jwt'));
  const [userRole, setUserRole] = useState(() => getRoleFromToken(token));
  const [userEmail, setUserEmail] = useState(() => getEmailFromToken(token));

  const login = (newToken: string) => {
    localStorage.setItem('jwt', newToken);
    setToken(newToken);
    setUserRole(getRoleFromToken(newToken));
    setUserEmail(getEmailFromToken(newToken));
  };

  const logout = () => {
    localStorage.removeItem('jwt');
    setToken(null);
    setUserRole('');
    setUserEmail('');
  };

  return (
    <AuthContext.Provider value={{ token, userRole, userEmail, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
