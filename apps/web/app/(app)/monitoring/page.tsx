import { MonitoringDashboard } from './monitoring-dashboard';

export const metadata = { title: 'Monitoring · HELIX' };

/** Autonomous monitoring: monitors, the anomalies they caught and the investigations they opened. */
export default function MonitoringPage() {
  return <MonitoringDashboard />;
}
