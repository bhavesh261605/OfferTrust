import Link from 'next/link';
import { Alert } from '@/components/ui/primitives';

export function NoCompany() {
  return (
    <Alert tone="warning" title="Register your company first">
      Company features become available after you <Link href="/app/company" className="font-medium underline">register your company</Link> and a moderator verifies it.
    </Alert>
  );
}
