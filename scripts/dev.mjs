// Keep the standard Next.js CLI flags for frontend-only development.
if (process.argv[2] === 'all') {
  await import('./dev-all.mjs');
} else {
  process.argv.splice(2, 0, 'dev');
  await import('next/dist/bin/next');
}
