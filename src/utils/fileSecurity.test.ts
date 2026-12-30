import assert from 'node:assert/strict';
import test from 'node:test';
import { getParticipantInitials, sanitizeFileName } from './fileSecurity.ts';

test('sanitizeFileName removes path traversal and unsafe characters', () => {
  assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFileName('C:\\Users\\test\\meu comprovante (1).pdf'), 'meu_comprovante_1_.pdf');
  assert.equal(sanitizeFileName('...'), 'comprovante');
});

test('getParticipantInitials hides full name for public receipt verification', () => {
  assert.equal(getParticipantInitials('Mariana Duarte'), 'M.D.');
  assert.equal(getParticipantInitials('Carlos Eduardo Silva'), 'C.S.');
  assert.equal(getParticipantInitials('Ana'), 'AN');
  assert.equal(getParticipantInitials('   '), 'PA');
});
