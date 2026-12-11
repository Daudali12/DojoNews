import React from "react";
import { BrowserRouter as Router, Navigate, Route, Routes, useLocation } from "react-router-dom";
import AdminSources from "./pages/AdminSources";
import AgentWorkspace from "./pages/agent/AgentWorkspace";
import { AuthProvider } from "./context/AuthContext";
import BlogDetails from "./pages/BlogDetails";
import BlogIndex from "./pages/BlogIndex";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import Navbar from "./components/layout/Navbar";
import NotFound from "./pages/NotFound";
import PostEditor from "./pages/PostEditor";
import RequireAdmin from "./guards/RequireAdmin";
import RequireAuth from "./guards/RequireAuth";
import WriterPosts from "./pages/WriterPosts";
import GenesisLanding from "./pages/GenesisLanding";

function AppShell() {
  const location = useLocation();
  const isStandalone = location.pathname === "/" || location.pathname === "/genesis";

  return (
    <div className="App">
      {!isStandalone && <Navbar />}
      <div className={isStandalone ? "" : "content"}>
        <Routes>
          <Route path="/" element={<GenesisLanding />} />
          <Route path="/news" element={<HomePage />} />
          <Route path="/genesis" element={<Navigate to="/" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/blogs" element={<BlogIndex />} />
          <Route path="/blogs/:slug" element={<BlogDetails />} />
          <Route
            path="/admin/sources"
            element={
              <RequireAdmin>
                <AdminSources />
              </RequireAdmin>
            }
          />
          <Route path="/admin" element={<Navigate to="/admin/sources" replace />} />
          <Route
            path="/dashboard/posts"
            element={
              <RequireAuth>
                <WriterPosts />
              </RequireAuth>
            }
          />
          <Route
            path="/dashboard/agent"
            element={
              <RequireAuth>
                <AgentWorkspace />
              </RequireAuth>
            }
          />
          <Route
            path="/dashboard/posts/new"
            element={
              <RequireAuth>
                <PostEditor />
              </RequireAuth>
            }
          />
          <Route
            path="/dashboard/posts/:id/edit"
            element={
              <RequireAuth>
                <PostEditor />
              </RequireAuth>
            }
          />
          <Route path="/create" element={<Navigate to="/dashboard/posts/new" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <Router>
        <AppShell />
      </Router>
    </AuthProvider>
  );
}

export default App;
