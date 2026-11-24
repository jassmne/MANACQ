import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { ProfilePage } from './pages/ProfilePage';

// Student Pages
import { StudentDashboard } from './pages/student/StudentDashboard';
import { BrowseLabsItems } from './pages/student/BrowseLabsItems';
import { MyRequests } from './pages/student/MyRequests';
import { BorrowingHistory } from './pages/student/BorrowingHistory';
import { StudentWarnings } from './pages/student/StudentWarnings';

// Instructor Pages
import { InstructorDashboard } from './pages/instructor/InstructorDashboard';
import { LabManagement } from './pages/instructor/LabManagement';
import { InventoryManagement } from './pages/instructor/InventoryManagement';
import { RequestQueue } from './pages/instructor/RequestQueue';
import { ReturnsBreakage } from './pages/instructor/ReturnsBreakage';
import { WarningsManagement } from './pages/instructor/WarningsManagement';
import { ReportsPage } from './pages/instructor/ReportsPage';
import { AuditTrailPage } from './pages/instructor/AuditTrailPage';

const AppRoutes: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f5f7fb] text-slate-600 text-sm font-semibold">
        Loading CHMSU Laboratory System...
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<AuthPage />} />
      </Routes>
    );
  }

  const homePath = user.role === 'instructor' ? '/instructor/dashboard' : '/student/dashboard';

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to={homePath} replace />} />
        <Route path="/profile" element={<ProfilePage />} />

        {/* Student-only routes */}
        {user.role === 'student' && (
          <>
            <Route path="/student/dashboard" element={<StudentDashboard />} />
            <Route path="/student/browse" element={<BrowseLabsItems />} />
            <Route path="/student/requests" element={<MyRequests />} />
            <Route path="/student/history" element={<BorrowingHistory />} />
            <Route path="/student/warnings" element={<StudentWarnings />} />
          </>
        )}

        {/* Instructor-only routes */}
        {user.role === 'instructor' && (
          <>
            <Route path="/instructor/dashboard" element={<InstructorDashboard />} />
            <Route path="/instructor/labs" element={<LabManagement />} />
            <Route path="/instructor/inventory" element={<InventoryManagement />} />
            <Route path="/instructor/requests" element={<RequestQueue />} />
            <Route path="/instructor/returns" element={<ReturnsBreakage />} />
            <Route path="/instructor/warnings" element={<WarningsManagement />} />
            <Route path="/instructor/reports" element={<ReportsPage />} />
            <Route path="/instructor/audit" element={<AuditTrailPage />} />
          </>
        )}

        <Route path="*" element={<Navigate to={homePath} replace />} />
      </Routes>
    </Layout>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
