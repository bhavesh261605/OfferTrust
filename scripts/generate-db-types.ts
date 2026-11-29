/**
 * Generates src/types/database.ts in the same shape as `supabase gen types typescript`
 * by introspecting a PostgreSQL database that has the migrations applied.
 *
 * With the Supabase CLI available you can equivalently run:
 *   supabase gen types typescript --local > src/types/database.ts
 *
 * Usage: DATABASE_URL=postgres://... npm run db:types
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';

const SCALARS: Record<string, string> = {
  uuid: 'string', text: 'string', varchar: 'string', bpchar: 'string', citext: 'string',
  date: 'string', timestamptz: 'string', timestamp: 'string', time: 'string', interval: 'string',
  int2: 'number', int4: 'number', int8: 'number', float4: 'number', float8: 'number', numeric: 'number',
  bool: 'boolean', json: 'Json', jsonb: 'Json', bytea: 'string', inet: 'string', void: 'undefined',
};

interface ColumnRow { table_name: string; column_name: string; udt_name: string; is_nullable: string; has_default: boolean; is_view: boolean; ordinal: number }
interface FkRow { constraint_name: string; table_name: string; columns: string[]; foreign_table: string; foreign_columns: string[]; is_one_to_one: boolean }
interface FnRow { name: string; arg_names: string[] | null; arg_types: string[]; arg_defaults: number; return_type: string; returns_set: boolean }

async function main(): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/ot_scratch' });
  await client.connect();

  const enums = await client.query<{ name: string; values: string[] }>(`
    select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder)::text[] as values
    from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' group by t.typname order by t.typname`);
  const enumNames = new Set(enums.rows.map((e) => e.name));

  const tsType = (udt: string): string => {
    const isArray = udt.startsWith('_');
    const base = isArray ? udt.slice(1) : udt;
    const mapped = enumNames.has(base) ? `Database["public"]["Enums"]["${base}"]` : (SCALARS[base] ?? 'unknown');
    return isArray ? `${mapped}[]` : mapped;
  };

  const columns = await client.query<ColumnRow>(`
    select c.relname as table_name, a.attname as column_name, t.typname as udt_name,
           case when a.attnotnull then 'NO' else 'YES' end as is_nullable,
           (a.atthasdef or a.attidentity <> '') as has_default,
           c.relkind = 'v' as is_view, a.attnum as ordinal
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_type t on t.oid = a.atttypid
    where n.nspname = 'public' and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped
    order by c.relname, a.attnum`);

  const fks = await client.query<FkRow>(`
    select con.conname as constraint_name, cl.relname as table_name,
           array(select attname from pg_attribute where attrelid = con.conrelid and attnum = any(con.conkey) order by attnum)::text[] as columns,
           fcl.relname as foreign_table,
           array(select attname from pg_attribute where attrelid = con.confrelid and attnum = any(con.confkey) order by attnum)::text[] as foreign_columns,
           exists (select 1 from pg_index i where i.indrelid = con.conrelid and i.indisunique
                   and i.indkey::int2[] @> con.conkey and cardinality(con.conkey) = i.indnatts) as is_one_to_one
    from pg_constraint con
    join pg_class cl on cl.oid = con.conrelid join pg_namespace n on n.oid = cl.relnamespace
    join pg_class fcl on fcl.oid = con.confrelid join pg_namespace fn on fn.oid = fcl.relnamespace
    where con.contype = 'f' and n.nspname = 'public' and fn.nspname = 'public'
    order by cl.relname, con.conname`);

  const fns = await client.query<FnRow>(`
    select p.proname as name, p.proargnames::text[] as arg_names,
           array(select t.typname from unnest(p.proargtypes) with ordinality as a(oid, ord) join pg_type t on t.oid = a.oid order by a.ord)::text[] as arg_types,
           p.pronargdefaults as arg_defaults, rt.typname as return_type, p.proretset as returns_set
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type rt on rt.oid = p.prorettype
    where n.nspname = 'public' and p.prokind = 'f'
    order by p.proname`);
  await client.end();

  const byTable = new Map<string, ColumnRow[]>();
  for (const col of columns.rows) {
    byTable.set(col.table_name, [...(byTable.get(col.table_name) ?? []), col]);
  }

  const relationships = (table: string): string => {
    const rels = fks.rows.filter((f) => f.table_name === table);
    if (rels.length === 0) return '[]';
    return `[\n${rels.map((f) => `          {
            foreignKeyName: "${f.constraint_name}"
            columns: [${f.columns.map((c) => `"${c}"`).join(', ')}]
            isOneToOne: ${f.is_one_to_one}
            referencedRelation: "${f.foreign_table}"
            referencedColumns: [${f.foreign_columns.map((c) => `"${c}"`).join(', ')}]
          },`).join('\n')}\n        ]`;
  };

  const renderRelation = (name: string, cols: ColumnRow[], isView: boolean): string => {
    const row = cols.map((c) => `          ${c.column_name}: ${tsType(c.udt_name)}${c.is_nullable === 'YES' || isView ? ' | null' : ''}`).join('\n');
    if (isView) {
      return `      ${name}: {\n        Row: {\n${row}\n        }\n        Relationships: ${relationships(name)}\n      }`;
    }
    const insert = cols.map((c) => {
      const optional = c.is_nullable === 'YES' || c.has_default;
      return `          ${c.column_name}${optional ? '?' : ''}: ${tsType(c.udt_name)}${c.is_nullable === 'YES' ? ' | null' : ''}`;
    }).join('\n');
    const update = cols.map((c) => `          ${c.column_name}?: ${tsType(c.udt_name)}${c.is_nullable === 'YES' ? ' | null' : ''}`).join('\n');
    return `      ${name}: {\n        Row: {\n${row}\n        }\n        Insert: {\n${insert}\n        }\n        Update: {\n${update}\n        }\n        Relationships: ${relationships(name)}\n      }`;
  };

  const tables: string[] = [];
  const views: string[] = [];
  for (const [name, cols] of byTable) {
    const isView = cols[0]?.is_view ?? false;
    (isView ? views : tables).push(renderRelation(name, cols, isView));
  }

  const functions = fns.rows.map((f) => {
    const names = f.arg_names ?? [];
    const firstOptional = f.arg_types.length - f.arg_defaults;
    const args = f.arg_types.length === 0
      ? 'Record<PropertyKey, never>'
      : `{\n${f.arg_types.map((t, i) => `          ${names[i]}${i >= firstOptional ? '?' : ''}: ${tsType(t)}`).join('\n')}\n        }`;
    const ret = f.return_type === 'trigger' ? null : `${tsType(f.return_type)}${f.returns_set ? '[]' : ''}`;
    return ret === null ? null : `      ${f.name}: {\n        Args: ${args}\n        Returns: ${ret}\n      }`;
  }).filter((f): f is string => f !== null);

  const enumBlock = enums.rows.map((e) => `      ${e.name}: ${e.values.map((v) => `"${v}"`).join(' | ')}`).join('\n');
  const constantsBlock = enums.rows.map((e) => `      ${e.name}: [${e.values.map((v) => `"${v}"`).join(', ')}],`).join('\n');

  const output = `// Generated by scripts/generate-db-types.ts — do not edit by hand.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "12"
  }
  public: {
    Tables: {
${tables.join('\n')}
    }
    Views: {
${views.join('\n')}
    }
    Functions: {
${functions.join('\n')}
    }
    Enums: {
${enumBlock}
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type PublicSchema = Database["public"]
export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"]
export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"]
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T]

export const Constants = {
  public: {
    Enums: {
${constantsBlock}
    },
  },
} as const
`;
  const target = resolve(process.cwd(), 'src/types/database.ts');
  writeFileSync(target, output);
  console.warn(`Wrote ${target}: ${tables.length} tables, ${views.length} views, ${functions.length} functions, ${enums.rows.length} enums`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
