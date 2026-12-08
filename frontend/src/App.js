import React from "react";
import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";
import AdminSources from "./AdminSources";
import AgentWorkspace from "./agent/AgentWorkspace";
import AuthForm from "./AuthForm";
import { AuthProvider } from "./AuthContext";
import BlogDetails from "./BlogDetails";
import BlogIndex from "./BlogIndex";
import Home from "./Home";
import Navbar from "./Navbar";
import NotFound from "./NotFound";
import PostEditor from "./PostEditor";
import RequireAdmin from "./RequireAdmin";
import RequireAuth from "./RequireAuth";
import WriterPosts from "./WriterPosts";

function App() {
  return (
    <AuthProvider>
      <Router>
        <div className="App">
          <Navbar />
          <div className="content">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/login" element={<AuthForm mode="login" />} />
              <Route path="/register" element={<AuthForm mode="register" />} />
              <Route path="/forgot-password" element={<AuthForm mode="reset-request" />} />
              <Route path="/reset-password" element={<AuthForm mode="reset-confirm" />} />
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
              <Route
                path="/admin"
                element={<Navigate to="/admin/sources" replace />}
              />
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
              <Route
                path="/create"
                element={<Navigate to="/dashboard/posts/new" replace />}
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </div>
        </div>
      </Router>
    </AuthProvider>
  );
}

export default App;
