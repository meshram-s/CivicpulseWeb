import React, { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Portal, PORTAL_LOGIN_PATH, Role } from '@civicpulse/types';
import { useAuthStore } from '../stores/authStore';

interface RoleGuardProps {
  allowedRoles: Role[];
  loginPortal: Portal;
  children: React.ReactNode;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({ allowedRoles, loginPortal, children }) => {
  const { user, accessToken, pushToast } = useAuthStore();

  const { pathname } = useLocation();

  const isAuthorized = Boolean(accessToken && user && allowedRoles.includes(user.role));

  useEffect(() => {
    if (!isAuthorized && accessToken && user) {
      pushToast('Please sign in with the authorized account for this portal.', 'warning');
    }
  }, [isAuthorized, accessToken, user, pushToast]);

  if (!isAuthorized) {
    return <Navigate to={PORTAL_LOGIN_PATH[loginPortal]} replace state={{ from: pathname }} />;
  }

  return <>{children}</>;
};