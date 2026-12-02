import test from 'node:test';
import assert from 'node:assert/strict';
import { namesMatch } from '../server/names.mjs';

test('name match accepts the variants REC-16 allows', () => {
  const yes = [
    ['Jane Citizen', 'Citizen, Jane'],
    ['Jane Citizen', 'JANE CITIZEN'],
    ['Jane Citizen', 'Citizen Jane'],
    ['Jane Citizen', 'J Citizen'],
    ['Jane Citizen', 'Citizen, J.'],
    ['Zoë Ng-Smith', 'Zoe Ng Smith'],
    ['Seán O\'Brien', 'Sean OBrien'],
    ['Jane Mary Citizen', 'Citizen, Jane'],
    ['  Jane   Citizen ', 'Jane Citizen'],
  ];
  for (const [a, b] of yes) assert.ok(namesMatch(a, b), `${a} ~ ${b}`);
});

test('name match refuses other names', () => {
  const no = [
    ['Jane Citizen', 'John Citizen'],
    ['Jane Citizen', 'Jane Smith'],
    ['Jane Citizen', 'Citizen'],
    ['Jane Citizen', ''],
    ['Bob Mate', 'Citizen, Jane'],
    ['Robert Smith', 'Bob Smith'], // nicknames are an open question, so they fail
  ];
  for (const [a, b] of no) assert.ok(!namesMatch(a, b), `${a} !~ ${b}`);
});
