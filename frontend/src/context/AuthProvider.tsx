import { useEffect, useState, type ReactNode } from 'react';
import { AuthContext, getAuthStateFromToken } from './AuthContext';

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [userRole, setUserRole] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [isHydrating, setIsHydrating] = useState(true);

  useEffect(() => {
    const storedToken = localStorage.getItem('jwt');
    const authState = getAuthStateFromToken(storedToken);

    if (!storedToken || !authState) {
      localStorage.removeItem('jwt');
      setToken(null);
      setUserRole('');
      setUserEmail('');
      setIsHydrating(false);

      if (window.location.pathname !== '/login') {
        window.location.replace('/login');
      }

      return;
    }

    setToken(storedToken);
    setUserRole(authState.role);
    setUserEmail(authState.email);
    setIsHydrating(false);
  }, []);

  const login = (newToken: string) => {
    const authState = getAuthStateFromToken(newToken);
    if (!authState) {
      localStorage.removeItem('jwt');
      setToken(null);
      setUserRole('');
      setUserEmail('');
      window.location.replace('/login');
      return;
    }

    localStorage.setItem('jwt', newToken);
    setToken(newToken);
    setUserRole(authState.role);
    setUserEmail(authState.email);
  };

  const logout = () => {
    localStorage.removeItem('jwt');
    setToken(null);
    setUserRole('');
    setUserEmail('');
  };

  if (isHydrating) {
    return (
      <main className='flex min-h-screen items-center justify-center bg-[#050b17] font-mono text-xs uppercase tracking-[0.2em] text-cyan-400'>
        Restoring secure session...
      </main>
    );
  }

  return (
    <AuthContext.Provider value={{ token, userRole, userEmail, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
