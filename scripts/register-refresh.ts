/**
 * Download the State Register of Medicines from data.gov.ua and write the
 * compact copy the seed loads (prisma/data/medicine-register.json.gz).
 *
 *   pnpm register:refresh            # download
 *   pnpm register:refresh file.csv   # use a file already downloaded
 *
 * Then `pnpm db:seed` (or `pnpm register:load`) puts it into the database.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { parseRegister, REGISTER_SOURCE } from '../src/lib/register/parse';
import { REGISTER_FILE, type RegisterFile } from '../src/lib/register/load';

async function main() {
  const path = process.argv[2];
  let bytes: Buffer;
  if (path) {
    bytes = await readFile(path);
  } else {
    console.log(`Downloading ${REGISTER_SOURCE.csv} …`);
    const res = await fetch(REGISTER_SOURCE.csv, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText}`);
    bytes = Buffer.from(await res.arrayBuffer());
  }
  const rows = parseRegister(new TextDecoder('windows-1251').decode(bytes));
  if (rows.length < 1000) throw new Error(`Only ${rows.length} entries: is this the register?`);
  const latest = rows.reduce(
    (max, r) => ((r.validFrom ?? '') > max ? (r.validFrom ?? '') : max),
    '',
  );
  const file: RegisterFile = {
    source: REGISTER_SOURCE.page,
    licence: REGISTER_SOURCE.licence,
    fetchedOn: new Date().toISOString().slice(0, 10),
    latestRegistration: latest,
    version: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    rows,
  };
  await writeFile(REGISTER_FILE, gzipSync(JSON.stringify(file), { level: 9 }));
  console.log(`${rows.length} registrations (newest ${latest}) → ${REGISTER_FILE}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
