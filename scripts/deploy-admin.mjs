import { execFileSync } from 'node:child_process';
// All browser-facing functions share the exact production CORS allowlist.
for (const name of [
  'admin-tools',
  'upload',
  'download',
  'portfolio-download',
  'checkout',
  'stripe-webhook',
  'contact',
  'notify',
  'ai-assistant',
  'promotions',
]) {
  console.log(`Objavljujem ${name} s podrškom za administratorsku poddomenu…`);
  try {
    execFileSync(
      'npx',
      [
        'supabase',
        'functions',
        'deploy',
        name,
        '--project-ref',
        'heseilggogbtmqeuwlku',
        '--use-api',
      ],
      { stdio: 'inherit' },
    );
  } catch (error) {
    process.exit(typeof error.status === 'number' ? error.status : 1);
  }
}
console.log(
  'Funkcije podržavaju admin.formapoint.online. Ovlasti se i dalje provjeravaju za svaki zahtjev.',
);
