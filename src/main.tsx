import React, { useEffect } from 'react';
const SeoCenter = React.lazy(() =>
  import('./pages/admin/seo-center').then((module) => ({ default: module.SeoCenter })),
);
import { AnalyticsConsent } from './components/analytics-consent';
import { PublicSeoNavigation } from './components/public-seo-navigation';
import { SeoPublicPage } from './pages/seo-public';
import { PortalBoundary } from './components/portal-boundary';
import { isAdminPortal } from './lib/portal';
import { SeoMetadata } from './components/seo-metadata';
import { seedPublicQueries } from './lib/public-bootstrap';
import { AIAssistant } from './components/ai-assistant';
import { GuestPage } from './pages/guest';
import { CartPage, CatalogOrderPage } from './pages/cart';
const ContactInquiries = React.lazy(() =>
  import('./pages/admin/inquiries').then((module) => ({ default: module.ContactInquiries })),
);
const PlatformSettings = React.lazy(() =>
  import('./pages/admin/settings').then((module) => ({ default: module.PlatformSettings })),
);
const CatalogAdmin = React.lazy(() =>
  import('./pages/admin/catalog').then((module) => ({ default: module.CatalogAdmin })),
);
const ContentPages = React.lazy(() =>
  import('./pages/admin/content').then((module) => ({ default: module.ContentPages })),
);
const PortfolioAdmin = React.lazy(() =>
  import('./pages/admin/content').then((module) => ({ default: module.PortfolioAdmin })),
);
const NewsletterAdmin = React.lazy(() =>
  import('./pages/admin/newsletter').then((module) => ({ default: module.NewsletterAdmin })),
);
const AdminUsers = React.lazy(() =>
  import('./pages/admin/users').then((module) => ({ default: module.AdminUsers })),
);
const VisualIdentity = React.lazy(() =>
  import('./pages/admin/identity').then((module) => ({ default: module.VisualIdentity })),
);
const DiscountsAdmin = React.lazy(() =>
  import('./pages/admin/discounts').then((module) => ({ default: module.DiscountsAdmin })),
);
import { ContentPageView, PublicPortfolio, NewsletterUnsubscribe } from './pages/content';
const DesignSystemPage = React.lazy(() =>
  import('./pages/design-system').then((module) => ({ default: module.DesignSystemPage })),
);
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider } from './hooks/use-auth';
import { AppShell, DashboardLayout, ProtectedRoute } from './components/layout';
import {
  HomePage,
  ServicesPage,
  ServiceDetail,
  CategoryPage,
  InfoPage,
  NotFound,
} from './pages/public';
import { AuthPage } from './pages/auth';
import { AuthContinuePage } from './pages/auth-continue';
import { AccountSecurityBoundary } from './components/account-security-boundary';
import {
  DashboardPage,
  OrdersPage,
  OrderDetailPage,
  PaymentsPage,
  FilesPage,
  MessagesPage,
  NotificationsPage,
  ProfilePage,
  SettingsPage,
  SupportPage,
  ContactPage,
} from './pages/workspace';
const AdminServiceRoute = React.lazy(() =>
  import('./pages/admin').then((module) => ({ default: module.AdminServiceRoute })),
);
const CategoriesPage = React.lazy(() =>
  import('./pages/admin').then((module) => ({ default: module.CategoriesPage })),
);
const QuotesPage = React.lazy(() =>
  import('./pages/admin').then((module) => ({ default: module.QuotesPage })),
);
const AuditPage = React.lazy(() =>
  import('./pages/admin').then((module) => ({ default: module.AuditPage })),
);
const ReportsPage = React.lazy(() =>
  import('./pages/admin').then((module) => ({ default: module.ReportsPage })),
);
const AdminSupport = React.lazy(() =>
  import('./pages/admin').then((module) => ({ default: module.AdminSupport })),
);
import './index.css';
import './reference.css';
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15000, retry: 1, refetchOnWindowFocus: false } },
});
seedPublicQueries(queryClient);
function NavigationEffects() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="container section">
        <h1>Dogodila se pogreška.</h1>
        <p>Osvježite stranicu i pokušajte ponovno.</p>
        <button className="button button-primary" onClick={() => window.location.reload()}>
          Osvježi stranicu
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
function App() {
  return (
    <>
      <NavigationEffects />
      <PublicSeoNavigation />
      <AnalyticsConsent />
      <SeoMetadata />
      <React.Suspense
        fallback={
          <div className="container section" role="status">
            Učitavanje…
          </div>
        }
      >
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="usluge" element={<ServicesPage />} />
            <Route path="usluge/:slug" element={<ServiceDetail />} />
            <Route path=":categorySlug" element={<CategoryPage />} />
            <Route path=":categorySlug/:slug" element={<ServiceDetail />} />
            {[
              'cjenik',
              'kako-funkcionira',
              'o-nama',
              'faq',
              'uvjeti-koristenja',
              'pravila-privatnosti',
              'kolacici',
              'otkazivanje-i-povrati',
              'prigovori',
            ].map((kind) => (
              <Route key={kind} path={kind} element={<InfoPage kind={kind} />} />
            ))}
            <Route path="blog" element={<SeoPublicPage />} />
            <Route path="blog/:slug" element={<SeoPublicPage />} />
            <Route path="recenzije" element={<SeoPublicPage />} />
            <Route path="portfolio" element={<PublicPortfolio />} />
            <Route path="p/:slug" element={<ContentPageView />} />
            <Route path="odjava-newslettera" element={<NewsletterUnsubscribe />} />
            <Route path="kontakt" element={<ContactPage />} />
            <Route path="kupnja-kao-gost" element={<GuestPage />} />
            <Route path="prijava" element={<AuthPage />} />
            <Route path="auth-nastavak" element={<AuthContinuePage />} />
            <Route path="registracija" element={<AuthPage mode="register" />} />
            <Route path="zaboravljena-lozinka" element={<AuthPage mode="forgot" />} />
            <Route path="reset-lozinke" element={<AuthPage mode="reset" />} />
            <Route path="potvrda-emaila" element={<AuthPage mode="confirm" />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route path="app" element={<DashboardLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="nova-narudzba" element={<CatalogOrderPage />} />
              <Route path="narudzbe" element={<OrdersPage />} />
              <Route path="narudzbe/:id" element={<OrderDetailPage />} />
              <Route path="kosarica" element={<CartPage />} />
              <Route path="checkout" element={<CartPage />} />
              <Route path="placanja" element={<PaymentsPage />} />
              <Route path="placanja/:id" element={<PaymentsPage />} />
              <Route path="datoteke" element={<FilesPage />} />
              <Route path="poruke" element={<MessagesPage />} />
              <Route path="poruke/:id" element={<MessagesPage />} />
              <Route path="obavijesti" element={<NotificationsPage />} />
              <Route path="profil" element={<ProfilePage />} />
              <Route path="postavke" element={<SettingsPage />} />
              <Route path="podrska" element={<SupportPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
          <Route element={<ProtectedRoute admin />}>
            <Route path="admin" element={<DashboardLayout admin />}>
              <Route index element={<DashboardPage admin />} />
              <Route path="narudzbe" element={<OrdersPage admin />} />
              <Route path="narudzbe/:id" element={<OrderDetailPage admin />} />
              <Route path="usluge" element={<CatalogAdmin />} />
              <Route path="usluge/nova" element={<AdminServiceRoute />} />
              <Route path="usluge/:id" element={<AdminServiceRoute />} />
              <Route path="stranice" element={<ContentPages />} />
              <Route path="portfolio" element={<PortfolioAdmin />} />
              <Route path="newsletter" element={<NewsletterAdmin />} />
              <Route path="vizualni-identitet" element={<VisualIdentity />} />
              <Route path="upiti" element={<ContactInquiries />} />
              <Route path="kategorije" element={<CategoriesPage />} />
              <Route path="ponude" element={<QuotesPage />} />
              <Route path="placanja" element={<PaymentsPage admin />} />
              <Route path="korisnici" element={<AdminUsers />} />
              <Route path="korisnici/:id" element={<AdminUsers />} />
              <Route path="kuponi" element={<DiscountsAdmin />} />
              <Route path="audit-log" element={<AuditPage />} />
              <Route path="izvjestaji" element={<ReportsPage />} />
              <Route path="seo" element={<SeoCenter />} />
              <Route path="postavke" element={<PlatformSettings />} />
              <Route path="dizajn-sustav" element={<DesignSystemPage />} />
              <Route path="poruke" element={<MessagesPage admin />} />
              <Route path="poruke/:id" element={<MessagesPage admin />} />
              <Route path="datoteke" element={<FilesPage />} />
              <Route path="podrska" element={<AdminSupport />} />
              <Route path="obavijesti" element={<NotificationsPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
      </React.Suspense>
    </>
  );
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <PortalBoundary>
              <AccountSecurityBoundary>
                <App />
                {!isAdminPortal() && <AIAssistant />}
              </AccountSecurityBoundary>
            </PortalBoundary>
          </BrowserRouter>
          <Toaster position="bottom-right" richColors closeButton />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
