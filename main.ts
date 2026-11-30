import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const sourcePath = join(scriptDirectory, 'entry.png');
const outputDirectory = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');
const outputPath = join(outputDirectory, 'entry.png');
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function crc32(buffer) {
  let crc = 0xffffffff;

  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

async function main() {
  const image = await readFile(sourcePath);
  const fileInfo = await stat(sourcePath);

  if (!image.subarray(0, pngSignature.length).equals(pngSignature)) {
    throw new Error('entry.png does not start with the PNG signature');
  }

  if (fileInfo.size > 1_048_576) {
    throw new Error(`entry.png is too large (${fileInfo.size} bytes; maximum is 1048576)`);
  }

  if (image.length < 33 || image.readUInt32BE(8) !== 13 || image.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('entry.png has an invalid or missing IHDR chunk');
  }

  if (image.readUInt32BE(29) !== crc32(image.subarray(12, 29))) {
    throw new Error('entry.png has an invalid IHDR CRC');
  }

  const width = image.readUInt32BE(16);
  const height = image.readUInt32BE(20);
  if (width > 1024 || height > 1024) {
    throw new Error(`entry.png dimensions exceed 1024 pixels (${width}x${height})`);
  }

  const iend = image.subarray(-12);
  if (
    iend.length !== 12
    || iend.readUInt32BE(0) !== 0
    || iend.toString('ascii', 4, 8) !== 'IEND'
    || iend.readUInt32BE(8) !== crc32(iend.subarray(4, 8))
  ) {
    throw new Error('entry.png does not end with a valid IEND chunk');
  }

  await mkdir(outputDirectory, { recursive: true });
  await copyFile(sourcePath, outputPath);

  const copiedImage = await readFile(outputPath);
  const sourceHash = createHash('sha256').update(image).digest('hex');
  const copiedHash = createHash('sha256').update(copiedImage).digest('hex');
  if (sourceHash !== copiedHash) {
    throw new Error('copied entry.png does not match the source file');
  }

  console.log(`${outputPath} ${copiedImage.length} ${width}x${height} ${copiedHash}`);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
