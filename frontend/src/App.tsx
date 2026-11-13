import './App.css';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import CrisisReportingDashboard from './components/CrisisReportingDashboard';
import CoordinatorDashboard from './components/CoordinatorDashboard';
import InventoryDashboard from './components/InventoryDashboard';
import Login from './components/Login';
import Register from './components/Register';
import RequestsDashboard from './components/RequestsDashboard';
import ShelterDashboard from './components/ShelterDashboard';
import VolunteerDashboard from './components/VolunteerDashboard';
import ProtectedRoute from './components/ProtectedRoute';
import AuthProvider from './context/AuthProvider';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path='/' element={<CrisisReportingDashboard />} />
          <Route path='/login' element={<Login />} />
          <Route path='/register' element={<Register />} />
          <Route
            path='/coordinator'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <CoordinatorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/overview'
            element={
              <ProtectedRoute allowedRoles={['Coordinator']}>
                <CoordinatorDashboard />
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
  );
}

export default App;
