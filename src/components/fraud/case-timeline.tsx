import { Eye, EyeOff } from 'lucide-react';
import { FRAUD_STATUS_INFO } from '@/lib/domain/fraud-workflow';
import { formatDateTime, humanize } from '@/lib/format';
import type { Tables } from '@/types/database';
import { Badge } from '../ui/display';

type Event = Tables<'fraud_investigations'> & { actor?: { full_name: string } | null };

/** Chronological investigation record. Internal notes are only returned to moderators by RLS. */
export function CaseTimeline({ events, showActors }: { events: Event[]; showActors: boolean }) {
  if (events.length === 0) return <p className="px-5 py-4 text-sm text-slate-600">No activity yet.</p>;
  return (
    <ol className="relative space-y-5 px-5 py-4">
      {events.map((event) => (
        <li key={event.id} className="relative border-l-2 border-slate-200 pl-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-slate-900">{humanize(event.action)}</span>
            {event.to_status ? <Badge tone={FRAUD_STATUS_INFO[event.to_status].tone}>{FRAUD_STATUS_INFO[event.to_status].label}</Badge> : null}
            {showActors ? (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                {event.visibility === 'internal' ? <EyeOff className="size-3" aria-hidden="true" /> : <Eye className="size-3" aria-hidden="true" />}
                {event.visibility === 'internal' ? 'Internal' : 'Visible to parties'}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-slate-500">
            {formatDateTime(event.created_at)}
            {event.actor_role ? ` · ${showActors && event.actor ? `${event.actor.full_name} (${humanize(event.actor_role)})` : humanize(event.actor_role)}` : ''}
          </p>
          {event.notes ? <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{event.notes}</p> : null}
        </li>
      ))}
    </ol>
  );
}
