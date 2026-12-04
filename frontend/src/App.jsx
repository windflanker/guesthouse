import { Navigate, Route, Routes } from 'react-router-dom';
import GuestPage from './pages/GuestPage.jsx';
import DeskPage from './pages/DeskPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import StaffGate from './components/StaffGate.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<GuestPage />} />
      {/* One sign-in for everyone; then admins go to the admin pages, other staff to the bookings desk. */}
      <Route path="/login" element={<StaffGate portal="manager">{(u) => <Navigate to={u.role === 'admin' ? '/admin' : '/manager'} replace />}</StaffGate>} />
      <Route path="/manager" element={<DeskPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
