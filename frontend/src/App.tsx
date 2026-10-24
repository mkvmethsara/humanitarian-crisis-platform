import './App.css';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import CrisisReportingDashboard from './components/CrisisReportingDashboard';
import CoordinatorDashboard from './components/CoordinatorDashboard';
import Login from './components/Login';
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
          <Route
            path='/coordinator'
            element={
              <ProtectedRoute>
                <CoordinatorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/requests'
            element={
              <ProtectedRoute>
                <RequestsDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/shelters'
            element={
              <ProtectedRoute>
                <ShelterDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path='/volunteers'
            element={
              <ProtectedRoute>
                <VolunteerDashboard />
              </ProtectedRoute>
            }
          />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
