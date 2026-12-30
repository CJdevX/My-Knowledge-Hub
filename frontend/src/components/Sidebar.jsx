import { useAuth } from "../hooks/useAuth";
import { useRouter } from "../hooks/useRouter";
import { getInitials } from "../utils/formatters";
import {
  BrandIcon,
  CaptureIcon,
  DashboardIcon,
  LibraryIcon,
  SettingsIcon,
  TagIcon,
} from "./Icons";

const NAV_ITEMS = [
  { path: "/dashboard", label: "Dashboard", Icon: DashboardIcon },
  { path: "/capture", label: "Capture Post", Icon: CaptureIcon },
  { path: "/library", label: "Knowledge Library", Icon: LibraryIcon },
  { path: "/tags", label: "Tags", Icon: TagIcon },
  { path: "/settings", label: "Settings", Icon: SettingsIcon },
];

export function Sidebar({ isOpen, onClose }) {
  const { pathname, navigate } = useRouter();
  const { user } = useAuth();

  const handleNavigate = (path) => {
    navigate(path);
    onClose();
  };

  return (
    <>
      <div
        className={`sidebar-backdrop ${isOpen ? "open" : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className={`sidebar ${isOpen ? "open" : ""}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <span className="brand-icon">
              <BrandIcon />
            </span>
            <span>Knowledge Hub</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map(({ path, label, Icon }) => {
            const isActive =
              pathname === path ||
              (pathname === "/" && path === "/dashboard") ||
              (pathname.startsWith("/posts/") && path === "/library");
            return (
              <button
                key={path}
                type="button"
                className={`nav-item ${isActive ? "active" : ""}`}
                onClick={() => handleNavigate(path)}
              >
                <Icon />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {user && (
          <div className="sidebar-footer">
            <div className="user-summary" style={{ marginBottom: 0 }}>
              <div className="user-avatar">{getInitials(user.name, user.email)}</div>
              <div className="user-meta">
                <div className="user-name">{user.name}</div>
                <div className="user-email">{user.email}</div>
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
