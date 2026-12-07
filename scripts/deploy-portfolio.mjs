import { execFileSync } from 'node:child_process';
// Apply 202612070029_portfolio_any_file_type.sql to the FormaPoint database first.
// This command only updates the two portfolio-related functions; it never changes other functions.
for (const name of ['admin-tools', 'portfolio-download']) {
  execFileSync(
    'npx',
    ['supabase', 'functions', 'deploy', name, '--project-ref', 'heseilggogbtmqeuwlku', '--use-api'],
    { stdio: 'inherit' },
  );
}
