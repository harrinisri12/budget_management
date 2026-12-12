import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthProvider';
import { useAuth } from './context/AuthContext';
import { BudgetProvider } from './context/BudgetProvider';

import { LoginPage } from './pages/LoginPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { FacultyDashboardPage } from './pages/FacultyDashboardPage';
import { FacultyProposalsPage } from './pages/FacultyProposalsPage';
import { FacultySettlementsPage } from './pages/FacultySettlementsPage';
import { NewProposalPage } from './pages/NewProposalPage';
import { FacultyProfilePage } from './pages/FacultyProfilePage';
import { AdminProposalsPage } from './pages/AdminProposalsPage';
import { AdminSettlementsPage } from './pages/AdminSettlementsPage';
import { AcademicYearsPage } from './pages/AcademicYearsPage';
import { FacultyPage } from './pages/FacultyPage';
import { AddFacultyPage } from './pages/AddFacultyPage';
import { AddAdminPage } from './pages/AddAdminPage';
import { CSEAPage } from './pages/CSEAPage';
import { CCCPage } from './pages/CCCPage';
import { BudgetOverviewPage } from './pages/BudgetOverviewPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { HodDashboardPage } from './pages/HodDashboardPage';
import { HodEventsPage } from './pages/HodEventsPage';
import { HodProfilePage } from './pages/HodProfilePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ErrorBoundary } from './components/common/ErrorBoundary';

// Admin (Budget Coordinator) Route Guard
const AdminRoute = ({ children }) => {
  const { isAuthenticated, isFaculty, isHod, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-page)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--gold-text)' }}>Loading CSE Portal...</div>
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (isFaculty) {
    return <Navigate to="/faculty/dashboard" replace />;
  }
  if (isHod) {
    return <Navigate to="/hod/dashboard" replace />;
  }
  return children;
};

// HOD Route Guard (Read-Only Portal)
const HodRoute = ({ children }) => {
  const { isAuthenticated, isFaculty, isAdmin, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-page)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--gold-text)' }}>Loading CSE HOD Portal...</div>
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (isFaculty) {
    return <Navigate to="/faculty/dashboard" replace />;
  }
  if (isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

// Faculty Route Guard
const FacultyRoute = ({ children }) => {
  const { isAuthenticated, isAdmin, isHod, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-page)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--gold-text)' }}>Loading CSE Faculty Portal...</div>
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/faculty/login" replace />;
  }
  if (isHod) {
    return <Navigate to="/hod/dashboard" replace />;
  }
  if (isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

// Public Route Guard (Redirects to relevant dashboard if already logged in)
const PublicRoute = ({ children }) => {
  const { isAuthenticated, isFaculty, isHod, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-page)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--gold-text)' }}>Loading CSE Portal...</div>
      </div>
    );
  }
  if (isAuthenticated) {
    if (isFaculty) return <Navigate to="/faculty/dashboard" replace />;
    if (isHod) return <Navigate to="/hod/dashboard" replace />;
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BudgetProvider>
          <BrowserRouter>
            <Routes>
            {/* Login & Recovery Routes */}
            <Route
              path="/login"
              element={
                <PublicRoute>
                  <LoginPage />
                </PublicRoute>
              }
            />
            <Route
              path="/faculty/login"
              element={
                <PublicRoute>
                  <LoginPage initialMode="faculty" />
                </PublicRoute>
              }
            />
            <Route
              path="/reset-password"
              element={<ResetPasswordPage />}
            />

            {/* Admin Dashboard & Management Routes */}
            <Route
              path="/dashboard"
              element={
                <AdminRoute>
                  <DashboardPage />
                </AdminRoute>
              }
            />
            <Route
              path="/faculty"
              element={
                <AdminRoute>
                  <FacultyPage />
                </AdminRoute>
              }
            />
            <Route
              path="/faculty/add"
              element={
                <AdminRoute>
                  <AddFacultyPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/add"
              element={
                <AdminRoute>
                  <AddAdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/add-admin"
              element={
                <AdminRoute>
                  <AddAdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/proposals"
              element={
                <AdminRoute>
                  <AdminProposalsPage />
                </AdminRoute>
              }
            />
            <Route
              path="/settlements"
              element={
                <AdminRoute>
                  <AdminSettlementsPage />
                </AdminRoute>
              }
            />
            <Route
              path="/academic-years"
              element={
                <AdminRoute>
                  <AcademicYearsPage />
                </AdminRoute>
              }
            />

            {/* Faculty Portal Routes */}
            <Route
              path="/faculty/dashboard"
              element={
                <FacultyRoute>
                  <FacultyDashboardPage />
                </FacultyRoute>
              }
            />
            <Route
              path="/faculty/proposals"
              element={
                <FacultyRoute>
                  <FacultyProposalsPage />
                </FacultyRoute>
              }
            />
            <Route
              path="/faculty/settlements"
              element={
                <FacultyRoute>
                  <FacultySettlementsPage />
                </FacultyRoute>
              }
            />
            <Route
              path="/faculty/proposal/new"
              element={
                <FacultyRoute>
                  <NewProposalPage />
                </FacultyRoute>
              }
            />
            <Route
              path="/faculty/proposals/new"
              element={
                <FacultyRoute>
                  <NewProposalPage />
                </FacultyRoute>
              }
            />
            <Route
              path="/faculty/profile"
              element={
                <FacultyRoute>
                  <FacultyProfilePage />
                </FacultyRoute>
              }
            />

            {/* CSE Activities Routes */}
            <Route
              path="/csea"
              element={
                <AdminRoute>
                  <CSEAPage />
                </AdminRoute>
              }
            />
            <Route
              path="/ccc"
              element={
                <AdminRoute>
                  <CCCPage />
                </AdminRoute>
              }
            />

            {/* Budget Routes */}
            <Route
              path="/budget/overview"
              element={
                <AdminRoute>
                  <BudgetOverviewPage />
                </AdminRoute>
              }
            />
            <Route
              path="/budget/allocations"
              element={
                <AdminRoute>
                  <BudgetOverviewPage />
                </AdminRoute>
              }
            />
            <Route
              path="/budget/requests"
              element={
                <AdminRoute>
                  <DashboardPage />
                </AdminRoute>
              }
            />
            <Route
              path="/budget/expenses"
              element={
                <AdminRoute>
                  <DashboardPage />
                </AdminRoute>
              }
            />

            {/* Transactions, Categories, Reports, Settings */}
            <Route
              path="/transactions"
              element={
                <AdminRoute>
                  <DashboardPage />
                </AdminRoute>
              }
            />
            <Route
              path="/categories"
              element={
                <AdminRoute>
                  <BudgetOverviewPage />
                </AdminRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <AdminRoute>
                  <ReportsPage />
                </AdminRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <AdminRoute>
                  <SettingsPage />
                </AdminRoute>
              }
            />

            {/* HOD Portal Routes (Read-Only) */}
            <Route
              path="/hod/dashboard"
              element={
                <HodRoute>
                  <HodDashboardPage />
                </HodRoute>
              }
            />
            <Route
              path="/hod/events"
              element={
                <HodRoute>
                  <HodEventsPage />
                </HodRoute>
              }
            />
            <Route
              path="/hod/events/:eventId"
              element={
                <HodRoute>
                  <HodEventsPage />
                </HodRoute>
              }
            />
            <Route
              path="/hod/profile"
              element={
                <HodRoute>
                  <HodProfilePage />
                </HodRoute>
              }
            />

            {/* Default root redirect */}
            <Route path="/" element={<Navigate to="/dashboard" replace />} />

            {/* Catch-all 404 */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </BudgetProvider>
    </AuthProvider>
  </ErrorBoundary>
  );
}
