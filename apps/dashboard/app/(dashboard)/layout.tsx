// Single auth-gated shell for all dashboard routes: session + claimed-account
// context mount once and persist across navigation (no per-page re-fetch).

import { Shell } from '@/components/Shell';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <Shell>{children}</Shell>;
}
