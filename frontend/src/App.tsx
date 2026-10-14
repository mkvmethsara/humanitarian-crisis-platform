import './App.css';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import CrisisReportingDashboard from './components/CrisisReportingDashboard';
import CoordinatorDashboard from './components/CoordinatorDashboard';
import Login from './components/Login';
import ShelterDashboard from './components/ShelterDashboard';
import VolunteerDashboard from './components/VolunteerDashboard';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path='/' element={<CrisisReportingDashboard />} />
        <Route path='/login' element={<Login />} />
        <Route path='/coordinator' element={<CoordinatorDashboard />} />
        <Route path='/shelters' element={<ShelterDashboard />} />
        <Route path='/volunteers' element={<VolunteerDashboard />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
