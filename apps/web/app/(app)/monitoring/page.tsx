import Link from 'next/link';
import { Panel } from '../../../components/panel';
import { Reveal } from '../../../components/motion';
import { PageHeader, buttonClass } from '../../../components/ui';

export const metadata = { title: 'Monitoring · HELIX' };

/**
 * Autonomous monitoring is hidden for now. The full screen lives in
 * monitoring-dashboard.tsx; render <MonitoringDashboard /> here to bring it back.
 */
export default function MonitoringPage() {
  return (
    <main className="space-y-6">
      <PageHeader eyebrow="Monitoring" title="Autonomous monitoring" />
      <Reveal>
        <Panel className="helix-dots">
          <div className="flex flex-col items-center px-4 py-16 text-center">
            <span className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--text-secondary)]">
              Coming soon
            </span>
            <h2 className="mt-5 text-2xl font-semibold tracking-tight">HELIX will watch your metrics around the clock</h2>
            <p className="mt-2 max-w-lg text-sm text-[var(--text-secondary)]">
              When a number breaks, it will open an investigation on its own and tell your team why. Until then, ask HELIX
              directly.
            </p>
            <Link href="/investigations" className={`mt-6 ${buttonClass('primary', 'md')}`}>
              Ask a question
            </Link>
          </div>
        </Panel>
      </Reveal>
    </main>
  );
}
