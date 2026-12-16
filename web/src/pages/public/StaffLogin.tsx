import { Navigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { LoginForm } from './Login';

export default function StaffLogin() {
  const { session, isStaff } = useAuth();
  if (session && isStaff) return <Navigate to="/admin" replace />;
  return <div className="container-page max-w-md py-16"><LoginForm staff />{session && !isStaff && <p className="mt-4 text-center text-sm text-red-700">This account does not have staff access.</p>}</div>;
}
