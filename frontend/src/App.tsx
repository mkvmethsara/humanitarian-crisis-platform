import './App.css';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import CrisisReportingDashboard from './components/CrisisReportingDashboard';
import CoordinatorDashboard from './components/CoordinatorDashboard';
import Login from './components/Login';
import ShelterDashboard from './components/ShelterDashboard';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path='/' element={<CrisisReportingDashboard />} />
        <Route path='/login' element={<Login />} />
        <Route path='/coordinator' element={<CoordinatorDashboard />} />
        <Route path='/shelters' element={<ShelterDashboard />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
