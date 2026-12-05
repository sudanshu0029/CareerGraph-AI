import type { ReactNode } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { DefaultProviders } from "./components/providers/default.tsx";
import AppLayout from "./components/layout/app-layout.tsx";
import PhasePlaceholder from "./components/phase-placeholder.tsx";
import { NAV_ITEMS } from "./components/layout/nav-items.ts";
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
import ResumePage from "./pages/resume/page.tsx";
import InterviewPage from "./pages/interview/page.tsx";
import ReportsPage from "./pages/reports/page.tsx";

// Workspace pages that are connected to the backend; the rest show a placeholder.
const PAGES: Record<string, ReactNode> = {
  "/app/resume": <ResumePage />,
  "/app/interview": <InterviewPage />,
  "/app/reports": <ReportsPage />,
};

export default function App() {
  return (
    <DefaultProviders>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/app" element={<AppLayout />}>
            <Route path="reports/:sessionId" element={<ReportsPage />} />
            {/* Pages are replaced phase by phase as backend features are wired up */}
            {NAV_ITEMS.map((item) => (
              <Route
                key={item.path}
                index={item.path === "/app"}
                path={item.path === "/app" ? undefined : item.path.replace("/app/", "")}
                element={PAGES[item.path] ?? <PhasePlaceholder path={item.path} />}
              />
            ))}
          </Route>
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </DefaultProviders>
  );
}
