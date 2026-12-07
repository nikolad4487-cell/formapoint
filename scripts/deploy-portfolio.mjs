import { execFileSync } from 'node:child_process';
// Apply the generated 0029 + 0030 portfolio SQL bundle to the FormaPoint database first.
// This command only updates the two portfolio-related functions; it never changes other functions.
for (const name of ['admin-tools', 'portfolio-download']) {
  execFileSync(
    'npx',
    ['supabase', 'functions', 'deploy', name, '--project-ref', 'heseilggogbtmqeuwlku', '--use-api'],
    { stdio: 'inherit' },
  );
}
