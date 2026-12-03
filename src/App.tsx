import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { lazy, Suspense } from "react";
import { Loader2 } from "lucide-react";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { GlobalPaymentDialog } from "@/components/payments/GlobalPaymentDialog";
import { GlobalVendorReceiptDialog } from "@/components/reports/GlobalVendorReceiptDialog";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import NewInvoice from "./pages/NewInvoice";
import EditInvoice from "./pages/EditInvoice";
import Invoices from "./pages/Invoices";
import Customers from "./pages/Customers";
import Vendors from "./pages/Vendors";
import VendorR from "./pages/VendorR";
import Products from "./pages/Products";
import Units from "./pages/Units";
import Payments from "./pages/Payments";
import CashDaybook from "./pages/CashDaybook";
import Install from "./pages/Install";
import NotFound from "./pages/NotFound";

// Heavier, less-visited pages are code-split so the initial bundle stays small.
const Reports = lazy(() => import("./pages/Reports"));
const Settings = lazy(() => import("./pages/Settings"));
const SuperAdmin = lazy(() => import("./pages/SuperAdmin"));
const Subscription = lazy(() => import("./pages/Subscription"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Short shared cache: pages/tabs reuse fresh data instead of every
      // mounted component re-fetching, while mutations still invalidate.
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const PageFallback = () => (
  <div className="flex items-center justify-center h-64">
    <Loader2 className="w-8 h-8 animate-spin text-primary" />
  </div>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <SonnerToaster />
        <BrowserRouter>
          <GlobalPaymentDialog />
          <GlobalVendorReceiptDialog />
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/dashboard" element={
                <ProtectedRoute><Dashboard /></ProtectedRoute>
              } />
              <Route path="/invoice/new" element={
                <ProtectedRoute><NewInvoice /></ProtectedRoute>
              } />
              <Route path="/invoice/edit/:id" element={
                <ProtectedRoute><EditInvoice /></ProtectedRoute>
              } />
              <Route path="/invoices" element={
                <ProtectedRoute><Invoices /></ProtectedRoute>
              } />
              <Route path="/customers" element={
                <ProtectedRoute><Customers /></ProtectedRoute>
              } />
              <Route path="/vendors" element={
                <ProtectedRoute><Vendors /></ProtectedRoute>
              } />
              <Route path="/vendor-r" element={
                <ProtectedRoute><VendorR /></ProtectedRoute>
              } />
              <Route path="/products" element={
                <ProtectedRoute><Products /></ProtectedRoute>
              } />
              <Route path="/units" element={
                <ProtectedRoute><Units /></ProtectedRoute>
              } />
              <Route path="/reports" element={
                <ProtectedRoute><Reports /></ProtectedRoute>
              } />
              <Route path="/payments" element={
                <ProtectedRoute><Payments /></ProtectedRoute>
              } />
              <Route path="/cash-daybook" element={
                <ProtectedRoute><CashDaybook /></ProtectedRoute>
              } />
              <Route path="/settings" element={
                <ProtectedRoute><Settings /></ProtectedRoute>
              } />
              <Route path="/super-admin" element={
                <ProtectedRoute><SuperAdmin /></ProtectedRoute>
              } />
              <Route path="/subscription" element={
                <ProtectedRoute><Subscription /></ProtectedRoute>
              } />
              <Route path="/install" element={<Install />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;