import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { isInternalEmployee } from '../lib/rbac.ts';

interface RecoveryGuardProps {
  children: React.ReactNode;
}

/**
 * Only signed-in employees see the recovery pages. Everyone else goes to the staff
 * sign-in page and comes back here after signing in.
 */
export default function RecoveryGuard({ children }: RecoveryGuardProps) {
  const location = useLocation();
  const { staffSession, staffProfile, adminSession, adminProfile } = useAuth();
  const session = staffSession || adminSession;
  const profile = staffProfile || adminProfile;

  if (!session || !profile || !isInternalEmployee(profile)) {
    const returnUrl = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/staff/login?redirect=${returnUrl}`} replace />;
  }

  return <>{children}</>;
}
