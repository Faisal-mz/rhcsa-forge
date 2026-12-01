// Glossary unit tests — run: npx tsx tests/glossary.ts
import { GLOSSARY, lookupGloss, glossTokenFallback } from '../src/data/glossary';
import type { GlossEntry } from '../src/data/glossary';

let failures = 0;
function t(label: string, cond: boolean, extra?: string) {
  if (cond) console.log(`  ✔ ${label}`);
  else { console.log(`  ✘ ${label}${extra ? ' — ' + extra : ''}`); failures++; }
}

console.log('== lookupGloss ==');
{
  const echo: GlossEntry | null = lookupGloss('echo');
  t("lookupGloss('echo') exists", !!echo);
  t("echo category is 'command'", echo?.category === 'command');
  t('echo summary mentions print, >40 chars, non-generic',
    !!echo && echo.summary.length > 40 && /print/i.test(echo.summary) && !/^echo\s+is\b/i.test(echo.summary),
    echo?.summary);
  t('echo has a non-empty example', !!echo && !!echo.example && echo.example.length > 0);

  const cat = lookupGloss('cat');
  t("lookupGloss('cat') exists with example + exampleOutput",
    !!cat && !!cat.example && !!cat.exampleOutput && cat.exampleOutput.length > 0);

  const manK = lookupGloss('man -k');
  t("lookupGloss('man -k') mentions keyword/search/apropos (not generic flag text)",
    !!manK && /(keyword|search|apropos)/i.test(manK.summary), manK?.summary);

  const twoGt = lookupGloss('2>');
  t("lookupGloss('2>') exists and mentions stderr", !!twoGt && /stderr/i.test(twoGt.summary));

  const mkdirP = lookupGloss('mkdir -p');
  t("lookupGloss('mkdir -p') mentions parent(s)/existing",
    !!mkdirP && /(parent|existing)/i.test(mkdirP.summary));

  const fstab = lookupGloss('/etc/fstab');
  t("lookupGloss('/etc/fstab') mentions filesystem/mount",
    !!fstab && /(file ?system|mount)/i.test(fstab.summary));

  const aG = lookupGloss('-aG') ?? lookupGloss('usermod -aG');
  t("'-aG' (or 'usermod -aG') entry mentions append/supplementary",
    !!aG && /(append|supplementary)/i.test(aG.summary));

  const and = lookupGloss('&&');
  const or = lookupGloss('||');
  t("'&&' and '||' exist with distinct summaries",
    !!and && !!or && and.summary !== or.summary);

  t('lookupGloss miss returns null', lookupGloss('definitely-not-a-real-entry-xyz') === null);
  t('lookupGloss is case/whitespace tolerant', lookupGloss('  ECHO ')?.term === 'echo');
}

console.log('== glossTokenFallback ==');
{
  const f1 = glossTokenFallback('how do I use 2>');
  t("glossTokenFallback('how do I use 2>') finds the 2> entry", f1?.term === '2>', f1?.term);
  const f2 = glossTokenFallback('  nonsense qwertyzz  ');
  t("glossTokenFallback(' nonsense qwertyzz ') returns null", f2 === null, String(f2));
  const f3 = glossTokenFallback('check usermod -aG first');
  t('fallback finds usermod (token match; combo needs exact text)',
    f3?.term === 'usermod -aG' || f3?.term === '-aG' || f3?.term === 'usermod', f3?.term);
  const f4 = glossTokenFallback('read /etc/fstab.');
  t('fallback strips trailing punctuation', f4?.term === '/etc/fstab', f4?.term);
  const f5 = glossTokenFallback('mkdir -p');
  t('fallback matches multi-token combo keys on exact selection', f5?.term === 'mkdir -p', f5?.term);
  t('fallback never throws on empty input', glossTokenFallback('') === null);
}

console.log('== integrity ==');
{
  const entries = Object.values(GLOSSARY);
  t('at least 180 entries', entries.length >= 180, `got ${entries.length}`);
  t('every summary >= 20 chars', entries.every(e => e.summary.length >= 20));
  t('every entry with example has non-empty exampleOutput',
    entries.every(e => !e.example || (e.exampleOutput ?? '').length > 0));
  t('no summary contains TODO or lorem', entries.every(e => !/todo|lorem/i.test(e.summary)));
  t('every key resolves case-insensitively via lookupGloss',
    Object.keys(GLOSSARY).every(k => lookupGloss(k)?.term === GLOSSARY[k].term));
  t('keys have no surrounding whitespace or newlines',
    Object.keys(GLOSSARY).every(k => k === k.trim() && !/\s/.test(k.replace(/ /g, ''))));
  t('all categories valid',
    entries.every(e => ['command', 'flag', 'combo', 'operator', 'path', 'concept'].includes(e.category)));
  t('term matches key for every entry',
    entries.every(e => e.term === Object.keys(GLOSSARY).find(k => GLOSSARY[k] === e)));
  t('both -k and man -k exist separately', !!GLOSSARY['-k'] && !!GLOSSARY['man -k']);
  t('>, >>, 2>, 2>>, &> all present separately',
    !!GLOSSARY['>'] && !!GLOSSARY['>>'] && !!GLOSSARY['2>'] && !!GLOSSARY['2>>'] && !!GLOSSARY['&>']);
}

console.log(failures === 0 ? '\nALL GLOSSARY TESTS PASSED ✔' : `\n${failures} FAILURES ✘`);
process.exit(failures === 0 ? 0 : 1);
