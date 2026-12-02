import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Outlet } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppLayout from "@/components/AppLayout";
import RouteFallback from "@/components/layout/RouteFallback";

// Cada página vira um chunk próprio: o inicial leva só o shell (auth, layout, roteador).
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Campaigns = lazy(() => import("@/pages/Campaigns"));
const Contacts = lazy(() => import("@/pages/Contacts"));
const FoldersPage = lazy(() => import("./pages/FoldersPage"));
const Scraping = lazy(() => import("@/pages/Scraping"));
const Dispatch = lazy(() => import("@/pages/Dispatch"));
const Messages = lazy(() => import("@/pages/Messages"));
const Pipeline = lazy(() => import("@/pages/Pipeline"));
const Followup = lazy(() => import("@/pages/Followup"));
const Analytics = lazy(() => import("@/pages/Analytics"));
const ABTest = lazy(() => import("@/pages/ABTest"));
const Instances = lazy(() => import("@/pages/Instances"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const VoiceProfiles = lazy(() => import("@/pages/VoiceProfiles"));
const Flows = lazy(() => import("@/pages/Flows"));
const FlowEditor = lazy(() => import("@/pages/FlowEditor"));
const Auth = lazy(() => import("@/pages/Auth"));
const UsersAdmin = lazy(() => import("@/pages/UsersAdmin"));
const ListDetailPage = lazy(() => import("@/pages/ListDetailPage"));
const ContactDetailPage = lazy(() => import("@/pages/ContactDetailPage"));
const ExportPage = lazy(() => import("@/pages/ExportPage"));
const ComporPage = lazy(() => import("@/pages/mensagens/ComporPage"));
const EnviadosPage = lazy(() => import("@/pages/mensagens/EnviadosPage"));
const InboxPage = lazy(() => import("@/pages/mensagens/InboxPage"));
const FilaPage = lazy(() => import("@/pages/mensagens/FilaPage"));
const TasksPage = lazy(() => import("@/pages/TasksPage"));
const Ajuda = lazy(() => import("@/pages/Ajuda"));
const Unsubscribe = lazy(() => import("@/pages/Unsubscribe"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

// Dentro do layout o esqueleto ocupa só a área de conteúdo; sidebar e header ficam de pé.
const LazyOutlet = () => (
  <Suspense fallback={<RouteFallback />}>
    <Outlet />
  </Suspense>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Suspense fallback={<RouteFallback fullScreen />}>
            <Routes>
              <Route path="/auth" element={<Auth />} />
              {/* Pública: link "sair da lista" dos e-mails. */}
              <Route path="/descadastro" element={<Unsubscribe />} />
              <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
                <Route element={<LazyOutlet />}>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/campaigns" element={<Campaigns />} />
                  <Route path="/contacts" element={<Contacts />} />
                  <Route path="/pastas" element={<FoldersPage />} />
                  <Route path="/contacts/:contactId" element={<ContactDetailPage />} />
                  <Route path="/lists/:listId" element={<ListDetailPage />} />
                  <Route path="/export" element={<ExportPage />} />
                  <Route path="/mensagens/compor" element={<ComporPage />} />
                  <Route path="/mensagens/inbox" element={<InboxPage />} />
                  <Route path="/mensagens/enviados" element={<EnviadosPage />} />
                  <Route path="/mensagens/fila" element={<FilaPage />} />
                  <Route path="/tarefas" element={<TasksPage />} />
                  <Route path="/ajuda" element={<Ajuda />} />
                  <Route path="/ajuda/:slug" element={<Ajuda />} />
                  <Route path="/scraping" element={<Scraping />} />
                  <Route path="/dispatch" element={<Dispatch />} />
                  <Route path="/messages" element={<Messages />} />
                  <Route path="/pipeline" element={<Pipeline />} />
                  <Route path="/followup" element={<Followup />} />
                  <Route path="/analytics" element={<Analytics />} />
                  <Route path="/ab-test" element={<ABTest />} />
                  <Route path="/instances" element={<Instances />} />
                  <Route path="/voice-profiles" element={<VoiceProfiles />} />
                  <Route path="/flows" element={<Flows />} />
                  <Route path="/flows/:id/edit" element={<FlowEditor />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/users" element={<UsersAdmin />} />
                </Route>
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
