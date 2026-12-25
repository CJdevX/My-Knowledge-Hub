import { useCallback, useEffect, useState } from "react";
import { RouterContext } from "./contextStore";

const readLocation = () => ({
  pathname: window.location.pathname || "/",
  search: window.location.search || "",
});

export function RouterProvider({ children }) {
  const [location, setLocation] = useState(readLocation);

  useEffect(() => {
    const handlePopState = () => setLocation(readLocation());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigate = useCallback((to, { replace = false } = {}) => {
    if (to === `${window.location.pathname}${window.location.search}`) {
      return;
    }

    if (replace) {
      window.history.replaceState({}, "", to);
    } else {
      window.history.pushState({}, "", to);
    }

    setLocation(readLocation());
  }, []);

  return (
    <RouterContext.Provider value={{ ...location, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}
