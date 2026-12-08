/**
 * Put the State Register of Medicines into the database (RegisterEntry).
 * Used by the seed; does nothing when the same copy is already loaded.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { PrismaClient } from '@/generated/prisma/client';
import type { RegisterRow } from './parse';

export const REGISTER_FILE = 'prisma/data/medicine-register.json.gz';

export type RegisterFile = {
  source: string;
  licence: string;
  /** When it was downloaded, and the newest registration in it (ISO dates). */
  fetchedOn: string;
  latestRegistration: string;
  /** Hash of the downloaded CSV: an unchanged register isn't loaded twice. */
  version: string;
  rows: RegisterRow[];
};

const COLUMNS = [
  'regNumber',
  'tradeName',
  'inn',
  'form',
  'dispensing',
  'dispensingText',
  'composition',
  'pharmGroup',
  'atc',
  'applicant',
  'applicantCountry',
  'manufacturer',
  'manufacturerCountry',
  'validFrom',
  'validUntil',
  'terminatedOn',
  'terminationReason',
  'shelfLifeMonths',
  'shelfLifeText',
  'instructionUrl',
] as const satisfies readonly (keyof RegisterRow)[];

const CHUNK = 1000;

export function readRegisterFileSync(path = REGISTER_FILE): RegisterFile {
  return JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as RegisterFile;
}

export async function loadRegister(db: PrismaClient, file: RegisterFile) {
  const current = await db.registerSource.findUnique({ where: { id: 1 } });
  if (current?.version === file.version) return { loaded: false, rows: current.rows };

  const cols = COLUMNS.map((c) => `"${c}"`).join(', ');
  const updates = COLUMNS.filter((c) => c !== 'regNumber')
    .map((c) => `"${c}" = EXCLUDED."${c}"`)
    .join(', ');
  await db.$transaction(
    async (tx) => {
      // Registrations gone from the register: variants linked to them are unlinked (SET NULL).
      await tx.$executeRaw`DELETE FROM "RegisterEntry" WHERE NOT ("regNumber" = ANY(${file.rows.map((r) => r.regNumber)}))`;
      for (let i = 0; i < file.rows.length; i += CHUNK) {
        const chunk = JSON.stringify(file.rows.slice(i, i + CHUNK));
        await tx.$executeRawUnsafe(
          `INSERT INTO "RegisterEntry" (${cols})
           SELECT ${cols} FROM json_populate_recordset(NULL::"RegisterEntry", $1::json)
           ON CONFLICT ("regNumber") DO UPDATE SET ${updates}`,
          chunk,
        );
      }
      const source = {
        version: file.version,
        source: file.source,
        licence: file.licence,
        fetchedOn: new Date(file.fetchedOn),
        latestRegistration: new Date(file.latestRegistration),
        rows: file.rows.length,
        loadedAt: new Date(),
      };
      await tx.registerSource.upsert({
        where: { id: 1 },
        create: { id: 1, ...source },
        update: source,
      });
    },
    { timeout: 180_000, maxWait: 20_000 },
  );
  return { loaded: true, rows: file.rows.length };
}
