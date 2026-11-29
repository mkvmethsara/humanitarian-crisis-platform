import './App.css';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import AiGovernanceDashboard from './components/AiGovernanceDashboard';
import AnalyticsDashboard from './components/AnalyticsDashboard';
import AdminDashboard from './components/AdminDashboard';
import CrisisReportingDashboard from './components/CrisisReportingDashboard';
import InventoryDashboard from './components/InventoryDashboard';
import CoordinatorDashboard from './components/CoordinatorDashboard';
import PartnerOrganizationsDashboard from './components/PartnerOrganizationsDashboard';
import Login from './components/Login';
import Register from './components/Register';
import ForgotPassword from './pages/ForgotPassword';
import DonationsDashboard from './pages/DonationsDashboard';
import CitizenProfile from './pages/CitizenProfile';
import RequestsDashboard from './components/RequestsDashboard';
import ShelterDashboard from './pages/ShelterDashboard';
import VolunteerDashboard from './components/VolunteerDashboard';
import Overview from './components/Overview';
import ProtectedRoute from './components/ProtectedRoute';
import AuthProvider from './context/AuthProvider';
import { ThemeProvider } from './context/useTheme';

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
          <Route path='/' element={<CrisisReportingDashboard />} />
          <Route path='/login' element={<Login />} />
          <Route path='/register' element={<Register />} />
          <Route path='/forgot-password' element={<ForgotPassword />} />
          <Route
            path='/citizen/profile'
            element={
              <ProtectedRoute allowedRoles={['Citizen']}>
                <CitizenProfile />
              </ProtectedRoute>
            }
          />
          <Route
            path='/coordinator'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <Overview />
              </ProtectedRoute>
            }
          />
          <Route
            path='/coordinator-operations'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <CoordinatorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/partners'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <PartnerOrganizationsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/overview'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <Overview />
              </ProtectedRoute>
            }
          />
          <Route
            path='/requests'
            element={
              <ProtectedRoute allowedRoles={['Coordinator', 'FieldVolunteer']}>
                <RequestsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/shelters'
            element={
              <ProtectedRoute allowedRoles={['Coordinator', 'ShelterManager']}>
                <ShelterDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/volunteers'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <VolunteerDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/inventory'
            element={
              <ProtectedRoute allowedRoles={['Coordinator', 'EmergencyCoordinator', 'IncidentManager', 'SystemAdministrator']}>
                <InventoryDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/ai-governance'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <AiGovernanceDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/analytics'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <AnalyticsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/admin'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/donations'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <DonationsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/donor'
            element={
              <ProtectedRoute allowedRoles={['Donor']}>
                <DonationsDashboard />
              </ProtectedRoute>
            }
          />
          <Route path='/transparency' element={<DonationsDashboard />} />
          <Route
            path='/unauthorized'
            element={
              <main className='flex min-h-screen items-center justify-center bg-slate-950 text-white'>
                <p>You are not authorized to access this page.</p>
              </main>
            }
          />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
