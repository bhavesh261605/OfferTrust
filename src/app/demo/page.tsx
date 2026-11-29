import type { Metadata } from 'next';
import { PublicPage } from '@/components/site-chrome';
import { DemoWorkspace } from '@/components/demo-workspace';
import { PageHeader } from '@/components/ui/display';

export const metadata: Metadata = { title: 'Interactive demo' };

export default function DemoPage() {
  return <PublicPage><div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
    <PageHeader eyebrow="Explore OfferTrust" title="See trust take shape" description="Inspect offer risks and try candidate-controlled compensation sharing in a guided, fictional workspace." />
    <DemoWorkspace />
  </div></PublicPage>;
}
