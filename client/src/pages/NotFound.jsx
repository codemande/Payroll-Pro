import { useLocation, Link } from "react-router-dom";
import { useEffect } from "react";
import { Compass } from "lucide-react";

import EmptyState from "../components/EmptyState";
import ThemeToggle from "../components/ThemeToggle";
import { Button } from "../components/ui/button";

import "../styles/notfound.css";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <div className="notfound-container">
      <ThemeToggle className="notfound-theme-toggle" />
      <div className="notfound-content animate-fade-in">
        <EmptyState
          icon={Compass}
          title="Page not found"
          description="The page you are looking for does not exist or has been moved."
          action={
            <Button asChild variant="accent">
              <Link to="/">Back to dashboard</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
};

export default NotFound;
