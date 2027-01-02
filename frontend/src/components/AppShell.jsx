import { useState } from "react";
import { useRouter } from "../hooks/useRouter";
import { MenuIcon, SearchIcon } from "./Icons";
import { Sidebar } from "./Sidebar";

export function AppShell({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const { navigate } = useRouter();

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const cleaned = searchValue.trim().replace(/^#+/, "");
    if (!cleaned) {
      navigate("/library");
      return;
    }

    navigate(`/library?tag=${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="app-layout">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <MenuIcon />
            </button>

            <form className="search-form" onSubmit={handleSearchSubmit} role="search">
              <SearchIcon />
              <input
                type="search"
                className="search-input"
                placeholder="Search library by tags (e.g. networking, react)..."
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                aria-label="Search library by tags"
              />
            </form>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/capture")}
          >
            + Capture
          </button>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
