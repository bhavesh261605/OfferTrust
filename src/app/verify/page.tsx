import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PublicPage } from '@/components/site-chrome';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/display';
import { Card, CardBody, Input } from '@/components/ui/primitives';
import { firstParam } from '@/lib/utils';

export const metadata: Metadata = { title: 'Verify a confirmation record' };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const code = firstParam((await searchParams).code)?.trim().toUpperCase();
  if (code) redirect(`/verify/${encodeURIComponent(code)}`);
  return (
    <PublicPage>
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        <PageHeader eyebrow="Public check" title="Verify a confirmation record" description="Candidates can share the confirmation code issued when a company confirmed their offer. Enter it to see what the company confirmed." />
        <Card>
          <CardBody>
            <form method="get" className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="code" className="block text-sm font-medium text-slate-800">Confirmation code</label>
                <Input id="code" name="code" required placeholder="OTC-XXXXXXXXXXXXXXXX" pattern="OTC-[A-Za-z0-9]{16}" aria-describedby="code-hint" className="font-mono uppercase" />
                <p id="code-hint" className="text-xs text-slate-600">Format: OTC- followed by 16 letters or digits.</p>
              </div>
              <Button type="submit">Look up record</Button>
            </form>
          </CardBody>
        </Card>
      </div>
    </PublicPage>
  );
}
