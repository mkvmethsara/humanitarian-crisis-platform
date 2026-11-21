import { useEffect, useState, type ReactNode } from 'react';
import { AuthContext, getAuthStateFromToken } from './AuthContext';

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [userRole, setUserRole] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userId, setUserId] = useState('');
  const [isHydrating, setIsHydrating] = useState(true);

  useEffect(() => {
    const storedToken = localStorage.getItem('jwt');
    const authState = getAuthStateFromToken(storedToken);

    if (!storedToken || !authState) {
      localStorage.removeItem('jwt');
      setToken(null);
      setUserRole('');
      setUserEmail('');
      setUserId('');
      setIsHydrating(false);
      return;
    }

    setToken(storedToken);
    setUserRole(authState.role);
    setUserEmail(authState.email);
    setUserId(authState.userId);
    setIsHydrating(false);
  }, []);

  const login = (newToken: string) => {
    const authState = getAuthStateFromToken(newToken);
    if (!authState) {
      localStorage.removeItem('jwt');
      setToken(null);
      setUserRole('');
      setUserEmail('');
      setUserId('');
      window.location.replace('/login');
      return;
    }

    localStorage.setItem('jwt', newToken);
    setToken(newToken);
    setUserRole(authState.role);
    setUserEmail(authState.email);
    setUserId(authState.userId);
  };

  const logout = () => {
    localStorage.removeItem('jwt');
    setToken(null);
    setUserRole('');
    setUserEmail('');
    setUserId('');
  };

  if (isHydrating) {
    return (
      <main className='flex min-h-screen items-center justify-center bg-[#050b17] font-mono text-xs uppercase tracking-[0.2em] text-cyan-400'>
        Restoring secure session...
      </main>
    );
  }

  return (
    <AuthContext.Provider value={{ token, userRole, userEmail, userId, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
