const test = require('node:test');
const assert = require('node:assert/strict');
const { legalSections } = require('../data/legal');
const { LANGUAGES } = require('../i18n/translate');

test('the Terms and Privacy Policy exist in every app language with the same sections', () => {
  for (const doc of ['terms', 'privacy']) {
    const english = legalSections(doc, 'en');
    assert.ok(english.length > 0, `${doc} has content`);
    for (const language of LANGUAGES) {
      const sections = legalSections(doc, language);
      assert.equal(sections.length, english.length, `${doc} in ${language} has every section`);
      for (const section of sections) {
        assert.ok(section.heading, `${doc} in ${language}: every section has a heading`);
        assert.ok((section.body ?? []).length + (section.bullets ?? []).length > 0, `${doc} in ${language}: "${section.heading}" has text`);
      }
    }
  }
});

test('an unknown document is empty and an unknown language falls back to English', () => {
  assert.deepEqual(legalSections('cookies', 'en'), []);
  assert.deepEqual(legalSections('terms', 'xx'), legalSections('terms', 'en'));
});
