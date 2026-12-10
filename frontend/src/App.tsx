import { useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { getStoredToken } from "./services/api";
import { LoginGate } from "./components/LoginGate";
import { AppLayout } from "./layouts/AppLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { KnowledgeBrainPage } from "./pages/KnowledgeBrainPage";
import { InboxAgentPage } from "./pages/InboxAgentPage";
import { MeetingIntelligencePage } from "./pages/MeetingIntelligencePage";
import { HumanReviewPage } from "./pages/HumanReviewPage";
import { EvaluationCenterPage } from "./pages/EvaluationCenterPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ApiDocsPage } from "./pages/ApiDocsPage";

export function App() {
  const [authed, setAuthed] = useState<boolean>(() => Boolean(getStoredToken()));

  if (!authed) {
    return <LoginGate onSuccess={() => setAuthed(true)} />;
  }

  return (
    <BrowserRouter>
      <AppLayout onLogout={() => setAuthed(false)}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/knowledge" element={<KnowledgeBrainPage />} />
          <Route path="/inbox" element={<InboxAgentPage />} />
          <Route path="/meetings" element={<MeetingIntelligencePage />} />
          <Route path="/reviews" element={<HumanReviewPage />} />
          <Route path="/evals" element={<EvaluationCenterPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/api-docs" element={<ApiDocsPage />} />
        </Routes>
      </AppLayout>
    </BrowserRouter>
  );
}

export default App;
