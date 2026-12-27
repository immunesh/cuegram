import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './styles.css';
import { AuthProvider, CatalogProvider, useAuth } from './lib/auth.jsx';
import { ToastProvider, Spinner } from './components/ui.jsx';
import MarketingLayout from './pages/marketing/Layout.jsx';
import Home from './pages/marketing/Home.jsx';
import Pricing from './pages/marketing/Pricing.jsx';
import Product from './pages/marketing/Product.jsx';
import Contact from './pages/marketing/Contact.jsx';
import { Login, Signup } from './pages/marketing/Auth.jsx';
import Invite from './pages/marketing/Invite.jsx';

const Docs = lazy(() => import('./pages/marketing/Docs.jsx'));
const ConsoleApp = lazy(() => import('./pages/console/ConsoleApp.jsx'));

function ConsoleEntry() {
  const { loading, user, projects } = useAuth();
  if (loading) return <FullPageSpinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!projects.length) return <Navigate to="/login" replace />;
  return <Navigate to={`/project/${projects[0].id}`} replace />;
}

const FullPageSpinner = () => <div style={{ display: 'grid', placeItems: 'center', height: '100vh' }}><Spinner size={28} /></div>;

function App() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <Routes>
        <Route element={<MarketingLayout />}>
          <Route index element={<Home />} />
          <Route path="pricing" element={<Pricing />} />
          <Route path="product/:slug" element={<Product />} />
          <Route path="docs" element={<Docs />} />
          <Route path="contact" element={<Contact />} />
        </Route>
        <Route path="login" element={<Login />} />
        <Route path="signup" element={<Signup />} />
        <Route path="invite/:token" element={<Invite />} />
        <Route path="console" element={<ConsoleEntry />} />
        <Route path="project/:pid/*" element={<ConsoleApp />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <CatalogProvider>
            <App />
          </CatalogProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
