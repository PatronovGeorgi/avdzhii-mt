import { targetWeekend } from './weekend.ts';

const cases: [string, string[]][] = [
  ['2026-12-10', ['2026-12-12', '2026-12-13']],
  ['2026-12-11', ['2026-12-12', '2026-12-13']],
  ['2026-12-17', ['2026-12-19', '2026-12-20']],
  ['2026-12-12', ['2026-12-12', '2026-12-13']],
  ['2026-12-13', ['2026-12-13']],
];

let failed = 0;
for (const [input, expected] of cases) {
  const got = targetWeekend(input);
  const ok = JSON.stringify(got) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} targetWeekend('${input}') = ${JSON.stringify(got)}` +
      (ok ? '' : ` expected ${JSON.stringify(expected)}`)
  );
}

if (failed > 0) {
  console.error(`${failed} case(s) FAILED`);
  Deno.exit(1);
}
console.log('All cases passed.');
