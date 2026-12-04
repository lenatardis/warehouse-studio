/**
 * The camera scanner's fallback (barcode-detector → zxing-wasm) loads a .wasm
 * file at runtime. Serve it from our own /public instead of a third-party CDN.
 * Runs on postinstall, so the file always matches the installed version.
 */
import { copyFileSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

// pnpm keeps a package's dependencies next to its real folder.
const detector = realpathSync('node_modules/barcode-detector');
const wasm = join(dirname(detector), 'zxing-wasm/dist/reader/zxing_reader.wasm');
if (!existsSync(wasm)) throw new Error(`zxing_reader.wasm not found at ${wasm}`);
mkdirSync('public/zxing', { recursive: true });
copyFileSync(wasm, 'public/zxing/zxing_reader.wasm');
console.log('zxing_reader.wasm copied to public/zxing/');
