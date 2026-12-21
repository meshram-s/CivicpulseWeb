import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Portal, Role } from '@civicpulse/types';
import { ToastContainer } from './components/ui';
import { RoleGuard } from './components/RoleGuard';
import { LandingPage } from './pages/LandingPage';
import { PublicStatsPage } from './pages/PublicStatsPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import {
  CitizenHomePage,
  CitizenReportFlow,
  CitizenTicketDetailPage,
} from './pages/CitizenPortal';
import { WardOfficerPortal } from './pages/WardOfficerPortal';
import { EngineerPortal } from './pages/EngineerPortal';
import { DeptHeadPortal } from './pages/DeptHeadPortal';
import { FieldCrewPortal } from './pages/FieldCrewPortal';
import { ContractorPortal } from './pages/ContractorPortal';
import { AdminPortal } from './pages/AdminPortal';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          {/* Public entry */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/stats" element={<PublicStatsPage />} />

          {/* Dedicated role-specific login routes (design.md §3) */}
          <Route path="/login" element={<LoginPage portal={Portal.CITIZEN} />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/admin/login" element={<LoginPage portal={Portal.ADMIN} />} />
          <Route path="/ward/login" element={<LoginPage portal={Portal.WARD} />} />
          <Route path="/engineer/login" element={<LoginPage portal={Portal.ENGINEER} />} />
          <Route path="/department/login" element={<LoginPage portal={Portal.DEPARTMENT} />} />
          <Route path="/crew/login" element={<LoginPage portal={Portal.CREW} />} />
          <Route path="/contractor/login" element={<LoginPage portal={Portal.CONTRACTOR} />} />

          {/* Citizen Portal */}
          <Route
            path="/citizen"
            element={
              <RoleGuard allowedRoles={[Role.CITIZEN]} loginPortal={Portal.CITIZEN}>
                <CitizenHomePage />
              </RoleGuard>
            }
          />
          <Route
            path="/citizen/report"
            element={
              <RoleGuard allowedRoles={[Role.CITIZEN, Role.WARD_OFFICER, Role.ADMIN]} loginPortal={Portal.CITIZEN}>
                <CitizenReportFlow />
              </RoleGuard>
            }
          />
          <Route
            path="/citizen/tickets/:id"
            element={
              <RoleGuard allowedRoles={[Role.CITIZEN, Role.ADMIN]} loginPortal={Portal.CITIZEN}>
                <CitizenTicketDetailPage />
              </RoleGuard>
            }
          />

          {/* Staff Portals */}
          <Route
            path="/ward"
            element={
              <RoleGuard allowedRoles={[Role.WARD_OFFICER]} loginPortal={Portal.WARD}>
                <WardOfficerPortal />
              </RoleGuard>
            }
          />
          <Route
            path="/engineer"
            element={
              <RoleGuard allowedRoles={[Role.ENGINEER]} loginPortal={Portal.ENGINEER}>
                <EngineerPortal />
              </RoleGuard>
            }
          />
          <Route
            path="/department"
            element={
              <RoleGuard allowedRoles={[Role.DEPT_HEAD]} loginPortal={Portal.DEPARTMENT}>
                <DeptHeadPortal />
              </RoleGuard>
            }
          />
          <Route
            path="/crew"
            element={
              <RoleGuard allowedRoles={[Role.FIELD_CREW]} loginPortal={Portal.CREW}>
                <FieldCrewPortal />
              </RoleGuard>
            }
          />
          <Route
            path="/contractor"
            element={
              <RoleGuard allowedRoles={[Role.CONTRACTOR]} loginPortal={Portal.CONTRACTOR}>
                <ContractorPortal />
              </RoleGuard>
            }
          />
          <Route
            path="/admin"
            element={
              <RoleGuard allowedRoles={[Role.ADMIN]} loginPortal={Portal.ADMIN}>
                <AdminPortal initialTab="overview" />
              </RoleGuard>
            }
          />
          <Route
            path="/admin/ai"
            element={
              <RoleGuard allowedRoles={[Role.ADMIN]} loginPortal={Portal.ADMIN}>
                <AdminPortal initialTab="ai" />
              </RoleGuard>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
