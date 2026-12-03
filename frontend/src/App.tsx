import { Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import WorkspaceLayout from "@/components/WorkspaceLayout";
import Home from "@/pages/Home";
import WorkspaceToc from "@/pages/WorkspaceToc";
import Dashboard from "@/pages/Dashboard";
import ChatBox from "@/pages/ChatBox";
import AiCollab from "@/pages/AiCollab";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route element={<WorkspaceLayout />}>
          <Route path="/app" element={<WorkspaceToc />} />
          <Route path="/app/dashboard" element={<Dashboard />} />
          <Route path="/app/chat" element={<ChatBox />} />
          <Route path="/app/collab" element={<AiCollab />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster richColors />
    </>
  );
}

