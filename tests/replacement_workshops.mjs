import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// The pairs give the two suggested programs' expected answers for each classroom example.
const plans = new Map([
  ['schulzeitung', [[true, true], [true, false], [false, false]]],
  ['velokamera', [[true, false], [true, true], [false, false]]],
  ['schulzirkus', [[true, true], [true, false], [false, false]]],
  ['sankt-galler-globus', [[true, true], [true, false], [false, false]]],
  ['spielstrasse', [[true, true], [true, false], [false, false]]],
  ['biberweg', [[true, true], [true, false], [false, false]]],
  ['torentscheid', [[false, false], [true, false], [true, true]]],
]);
const path = name => new URL(name, import.meta.url);
const parse = vm.runInNewContext(
  readFileSync(path('../ui/rule-language.js'), 'utf8') + '\nreadRule',
  {Map, Set, uiText: value => value}
);
const editions = JSON.parse(readFileSync(process.argv[2] || path('../cloud/calendar-cases.json')));
let answers = 0;
for (const [language, lessons] of Object.entries(editions)) {
  for (const [slug, expected] of plans) {
    const lesson = lessons.find(item => item.slug === slug);
    assert.ok(lesson, language + '/' + slug);
    const {workshop} = lesson;
    assert.equal(lesson.options.length, 3);
    assert.equal(lesson.research.length, 2);
    const bounds = new Map(workshop.fields.map(field => [field.name, Math.max(Math.abs(field.min), Math.abs(field.max))]));
    bounds.set('vorschlag', lesson.slider_max);
    const rules = workshop.seeds.map(seed => parse(seed.code, bounds));
    assert.equal(rules.length, 2);
    assert.equal(workshop.trials.length, expected.length);
    const steps = new Set(rules.flatMap(rule => Array.from(rule.steps, step => step.name)));
    assert.deepEqual([...steps].sort(), Object.keys(workshop.step_labels).sort());
    for (let choice = lesson.slider_min; choice <= lesson.slider_max; choice += lesson.step) {
      for (const [i, trial] of workshop.trials.entries()) {
        const inputs = {vorschlag: choice};
        for (const [j, field] of workshop.fields.entries()) {
          const value = trial.values[j];
          assert.ok(Number.isInteger(value) && value >= field.min && value <= field.max);
          inputs[field.name] = value;
        }
        const outcomes = rules.map(rule => {
          const {answer, values} = rule.run(inputs);
          assert.ok(values.length >= 2 && values.every(Number.isFinite));
          return answer;
        });
        assert.deepEqual(outcomes, expected[i], [language, slug, trial.name].join('/'));
        answers += outcomes.length;
      }
    }
    if (slug === 'torentscheid') {
      for (let radius = 1; radius <= 15; radius++) {
        for (let centre = 0; centre <= 40; centre++) {
          const values = {radius, mitte: centre};
          assert.equal(rules[0].calculate(values), centre > 0);
          assert.equal(rules[1].calculate(values), centre > radius);
        }
      }
    }
  }
}
console.log(`Seven case-specific workshop models across five languages passed ${answers} example verdicts and 6,150 goal-line boundary checks.`);
