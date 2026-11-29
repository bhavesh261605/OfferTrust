/**
 * Measures hot-path query latency with Row Level Security active, on synthetic volume.
 * Creates a throwaway database (offertrust_perf), applies the shim and migrations, generates
 * data, then times each query as the role that runs it in production.
 *
 * Usage: TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres npx tsx scripts/measure-db-performance.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Client } from 'pg';

const DOCS = Number(process.env.PERF_DOCUMENTS ?? 20000);
const USERS = Number(process.env.PERF_USERS ?? 2000);
const RUNS = 25;

function url(database: string): string {
  const base = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/postgres');
  base.pathname = `/${database}`;
  return base.toString();
}

async function main(): Promise<void> {
  const root = new Client({ connectionString: url('postgres') });
  await root.connect();
  await root.query('drop database if exists offertrust_perf with (force)');
  await root.query('create database offertrust_perf');
  await root.end();

  const db = new Client({ connectionString: url('offertrust_perf') });
  await db.connect();
  await db.query(readFileSync(resolve(__dirname, '../tests/db/supabase-shim.sql'), 'utf8'));
  const dir = resolve(__dirname, '../supabase/migrations');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await db.query(readFileSync(join(dir, file), 'utf8'));

  const started = performance.now();
  await db.query(`
    insert into auth.users (id, email, raw_user_meta_data)
    select gen_random_uuid(), 'user' || g || '@perf.example', jsonb_build_object('full_name', 'User ' || g, 'requested_role', case when g % 50 = 0 then 'hr' else 'candidate' end)
    from generate_series(1, ${USERS}) g;
    insert into public.offer_documents (id, owner_id, storage_path, original_filename, mime_type, size_bytes, verification_status, risk_level, risk_score, processing_status, created_at)
    select d.id, p.id, p.id || '/' || d.id || '.pdf', 'offer-' || d.n || '.pdf', 'application/pdf', 50000,
           (array['pending','verified','flagged'])[1 + d.n % 3]::public.verification_status, 'low', 0, 'completed', now() - (d.n || ' minutes')::interval
    from (select gen_random_uuid() id, n from generate_series(1, ${DOCS}) n) d
    join lateral (select id from public.profiles where role = 'candidate' offset (d.n % ${Math.floor(USERS * 0.98)}) limit 1) p on true;
    insert into public.document_fingerprints (document_id, sha256, text_sha256, minhash, lsh_bands)
    select id, encode(extensions.digest(id::text, 'sha256'), 'hex'), encode(extensions.digest(id::text || 't', 'sha256'), 'hex'),
           -- Values derive from each row id (correlated) so documents differ; every 10th document
           -- shares one template signature to simulate a popular employer template.
           array(select ('x' || substr(md5(case when n % 10 = 0 then 'template' else id::text end || g::text), 1, 8))::bit(32)::int from generate_series(1, 64) g),
           array(select 'b' || b || ':' || substr(md5(case when n % 10 = 0 then 'template' else id::text end || b::text), 1, 3) from generate_series(0, 15) b)
    from (select id, row_number() over () as n from public.offer_documents) docs;
    insert into public.extracted_offer_details (document_id, version, source, provider, candidate_name, company_name, offer_reference, annual_ctc)
    select id, 1, 'automated', 'pdf-text', 'Candidate', 'Company ' || (random() * 200)::int, 'OFR-' || upper(substr(id::text, 1, 10)), 1500000 from public.offer_documents;
    insert into public.verification_results (document_id, engine_version, risk_level, risk_score, findings)
    select id, 'perf', 'low', 5, case when random() < 0.05 then '[{"ruleId":"DUP-002","category":"duplicate","severity":"high"}]'::jsonb else '[]'::jsonb end from public.offer_documents;
    insert into public.fraud_registry_seed_dummy select 1 where false;
  `.replace('insert into public.fraud_registry_seed_dummy select 1 where false;', ''));
  await db.query('analyze');
  const seedMs = performance.now() - started;

  const ids = (await db.query(`
    select (select owner_id from public.offer_documents order by created_at desc limit 1) as candidate,
           (select id from public.offer_documents order by created_at desc limit 1) as document,
           (select id from public.profiles where role = 'hr' limit 1) as hr`)).rows[0] as { candidate: string; document: string; hr: string };
  await db.query(`update public.profiles set role = 'moderator' where id = (select id from public.profiles where role = 'candidate' order by created_at desc limit 1 offset 5) returning id`);
  const moderator = (await db.query(`select id from public.profiles where role = 'moderator' limit 1`)).rows[0].id as string;

  const timed = async (label: string, actor: { role: string; sub?: string }, sql: string, params: unknown[] = []) => {
    const samples: number[] = [];
    let plan = '';
    for (let i = 0; i < RUNS; i += 1) {
      await db.query('begin');
      await db.query(`set local role ${actor.role}`);
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: actor.sub, role: actor.role })]);
      const t0 = performance.now();
      await db.query(sql, params);
      samples.push(performance.now() - t0);
      if (i === 0 && sql.trim().toLowerCase().startsWith('select') && !sql.includes('public.get_') && !sql.includes('access_shared')) {
        const explain = await db.query(`explain (format json) ${sql}`, params);
        const nodes = JSON.stringify(explain.rows[0]['QUERY PLAN']).match(/"Node Type":"[^"]+"/g) ?? [];
        plan = [...new Set(nodes.map((n) => n.slice(13, -1)))].join(', ');
      }
      await db.query('rollback');
    }
    samples.sort((a, b) => a - b);
    return { label, medianMs: Number(samples[Math.floor(samples.length / 2)]!.toFixed(2)), p95Ms: Number(samples[Math.floor(samples.length * 0.95)]!.toFixed(2)), plan };
  };

  const results = [
    await timed('Candidate offer list (RLS, page of 20)', { role: 'authenticated', sub: ids.candidate },
      `select id, original_filename, verification_status from public.offer_documents where owner_id = $1 order by created_at desc limit 20`, [ids.candidate]),
    await timed('Current extraction via view (RLS)', { role: 'authenticated', sub: ids.candidate },
      `select * from public.current_offer_details where document_id = (select id from public.offer_documents where owner_id = $1 limit 1)`, [ids.candidate]),
    await timed('Exact duplicate lookup by SHA-256', { role: 'service_role' },
      `select document_id from public.document_fingerprints where sha256 = (select sha256 from public.document_fingerprints limit 1)`),
    await timed('Similarity matching, typical document (get_document_matches)', { role: 'service_role' },
      `select public.get_document_matches($1)`, [ids.document]),
    await timed('Similarity matching, popular template with ~2,000 look-alikes', { role: 'service_role' },
      `select public.get_document_matches((select f.document_id from public.document_fingerprints f where f.lsh_bands[1] = (select lsh_bands[1] from public.document_fingerprints group by 1 order by count(*) desc limit 1) limit 1))`),
    await timed('Full analysis context (get_analysis_context)', { role: 'service_role' },
      `select public.get_analysis_context($1)`, [ids.document]),
    await timed('Admin dashboard metrics (get_admin_metrics)', { role: 'authenticated', sub: moderator },
      `select public.get_admin_metrics()`),
    await timed('Moderator review queue (RLS: flagged/reported only)', { role: 'authenticated', sub: moderator },
      `select id from public.offer_documents order by risk_score desc nulls last, created_at desc limit 20`),
    await timed('Consent-checked compensation access (denied path, logged)', { role: 'authenticated', sub: ids.hr },
      `select public.access_shared_compensation(gen_random_uuid())`),
  ];
  await db.end();

  const report = { generatedAt: new Date().toISOString(), postgres: 'local', documents: DOCS, users: USERS, runsPerQuery: RUNS, seedSeconds: Number((seedMs / 1000).toFixed(1)), results };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
