import { Component, lazy, Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { Card } from "../ui/card";
import { Button } from "../ui/button";
import { LoadingState } from "../ui/spinner";
import EmptyState from "../EmptyState";

// The chart library is loaded on demand, so pages that do not show charts (and the login page) never download it.
const DashboardCharts = lazy(() => import("./DashboardCharts"));

// Catches a failed download of the chart code (offline, new deploy) and offers a retry instead of a blank page.
class ChartsBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="section-gap">
        <EmptyState
          icon={AlertCircle}
          title="Could not load the charts"
          description="The chart code did not load. Check your connection and try again."
          action={
            <Button variant="outline" onClick={() => window.location.reload()}>
              Reload page
            </Button>
          }
        />
      </div>
    );
  }
}

export default function DashboardChartsSection() {
  return (
    <ChartsBoundary>
      <Suspense
        fallback={
          <Card className="section-gap">
            <LoadingState label="Loading charts..." />
          </Card>
        }
      >
        <DashboardCharts />
      </Suspense>
    </ChartsBoundary>
  );
}
