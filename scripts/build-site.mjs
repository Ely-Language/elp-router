import fs from 'node:fs/promises';

await fs.rm('dist', { recursive: true, force: true });
await fs.mkdir('dist', { recursive: true });

await fs.cp('site', 'dist', { recursive: true });
await fs.copyFile('index.json', 'dist/index.json');
await fs.copyFile('names.json', 'dist/names.json');

console.log('dist/ built');