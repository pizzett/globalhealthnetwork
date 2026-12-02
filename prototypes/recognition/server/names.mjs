// Name match (PRD REC-16).
//
// Compare the name on the credential with the name the LMS sends, after
// normalising case, accents, spacing, hyphens and punctuation. Given and
// family names may come in either order (SCORM 1.2 LMSs usually send
// "Family, Given"), and an initial may stand for a given name. Anything else
// fails. Nicknames, previous names and other scripts are an open question in
// the PRD, so they fail here too.

export function nameTokens(name) {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // accents
    .toLowerCase()
    .replace(/['’`]/g, '') // O'Brien -> obrien
    .replace(/[^a-z0-9]+/g, ' ') // hyphens, commas, dots, extra spaces
    .trim()
    .split(' ')
    .filter(Boolean);
}

// "Smith, Jane" from an LMS means family name first. Without a comma we
// don't know the order, so we try both.
function orderings(name) {
  const raw = String(name ?? '');
  const tokens = nameTokens(raw);
  if (raw.includes(',')) {
    const [family, ...rest] = raw.split(',');
    const f = nameTokens(family);
    const g = nameTokens(rest.join(' '));
    return [{ given: g, family: f }];
  }
  if (tokens.length < 2) return [{ given: [], family: tokens }];
  const out = [];
  // Last token(s) as family name, or first token(s) as family name.
  for (let i = 1; i < tokens.length; i++) {
    out.push({ given: tokens.slice(0, i), family: tokens.slice(i) });
    out.push({ given: tokens.slice(i), family: tokens.slice(0, i) });
  }
  return out;
}

function givenMatches(a, b) {
  if (a.length === 0 || b.length === 0) return false;
  // Every given name on the shorter side must match the start of the longer
  // side, exactly or as an initial. "J Smith" matches "Jane Smith";
  // "Jane Smith" matches "Jane Mary Smith".
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every((s, i) => {
    const l = long[i];
    return s === l || (s.length === 1 && l.startsWith(s)) || (l.length === 1 && s.startsWith(l));
  });
}

export function namesMatch(credentialName, lmsName) {
  const a = orderings(credentialName);
  const b = orderings(lmsName);
  for (const x of a) {
    for (const y of b) {
      if (x.family.join(' ') === y.family.join(' ') && x.family.length > 0 && givenMatches(x.given, y.given)) return true;
    }
  }
  return false;
}
