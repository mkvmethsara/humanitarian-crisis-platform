import { type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: string[];
  unauthorizedRedirect?: string;
}

const roleDashboards: Record<string, string> = {
  Coordinator: '/overview',
  FieldVolunteer: '/requests',
  ShelterManager: '/shelters',
  Citizen: '/citizen/profile',
  Donor: '/donor',
};

export default function ProtectedRoute({
  children,
  allowedRoles,
  unauthorizedRedirect = '/unauthorized',
}: ProtectedRouteProps) {
  const { token, userRole } = useAuth();

  if (!token) {
    return <Navigate replace to='/login' />;
  }

  if (allowedRoles && !allowedRoles.includes(userRole)) {
    return <Navigate replace to={roleDashboards[userRole] ?? unauthorizedRedirect} />;
  }

  return children;
}
