import { useEffect } from "react";
import { AppShell } from "./components/AppShell";
import { LoadingSpinner } from "./components/LoadingSpinner";
import { ToastContainer } from "./components/ToastContainer";
import { AuthProvider } from "./context/AuthContext";
import { RouterProvider } from "./context/RouterContext";
import { ToastProvider } from "./context/ToastContext";
import { useAuth } from "./hooks/useAuth";
import { useRouter } from "./hooks/useRouter";
import { CapturePage } from "./pages/CapturePage";
import { DashboardPage } from "./pages/DashboardPage";
import { LibraryPage } from "./pages/LibraryPage";
import { PostDetailPage } from "./pages/PostDetailPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TagsPage } from "./pages/TagsPage";

function AppRoutes() {
  const { loading } = useAuth();
  const { pathname, navigate } = useRouter();

  useEffect(() => {
    if (loading) {
      return;
    }

    if (pathname === "/login" || pathname === "/register" || pathname === "/") {
      navigate("/dashboard", { replace: true });
    }
  }, [loading, navigate, pathname]);

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <LoadingSpinner label="Loading workspace..." />
      </div>
    );
  }

  const renderPage = () => {
    if (pathname.startsWith("/posts/")) {
      const postId = pathname.slice("/posts/".length).split("/")[0];
      if (postId) {
        return <PostDetailPage postId={postId} />;
      }
    }

    switch (pathname) {
      case "/capture":
        return <CapturePage />;
      case "/library":
        return <LibraryPage />;
      case "/tags":
        return <TagsPage />;
      case "/settings":
        return <SettingsPage />;
      case "/dashboard":
      default:
        return <DashboardPage />;
    }
  };

  return <AppShell>{renderPage()}</AppShell>;
}

function App() {
  return (
    <ToastProvider>
      <RouterProvider>
        <AuthProvider>
          <AppRoutes />
          <ToastContainer />
        </AuthProvider>
      </RouterProvider>
    </ToastProvider>
  );
}

export default App;
