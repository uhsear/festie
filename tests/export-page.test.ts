// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** The printable page, from the real template: days on strips of cloth, sets in time order, and what each row says. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { buildExportHtml } from '../lib/helpers/export-utils';
import { posterBand } from '../packages/shared/src/utils/festivalTint';
import { contrastRatio } from '../packages/shared/src/utils/lockscreenModel';

const TEMPLATE = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'export-template.html'), 'utf8');
const set = (id: string, artist: string, startTime: string | null, endTime: string | null, stageId = 'main') => ({ id, artist, startTime, endTime, stageId });
const festival = {
  name: 'Unit Fest',
  stages: [{ id: 'main', name: 'Main Stage' }],
  days: [
    {
      label: 'Saturday',
      date: '2026-10-31',
      sets: [
        set('late', 'Late Act', '00:30', '02:00'),
        set('tba', 'Secret Guest', null, null),
        set('b', 'Second Act', '20:30', '21:45'),
        set('a', 'First Act', '19:00', '21:00'),
      ],
    },
    { label: 'Sunday', date: '2026-11-01', sets: [set('c', 'Third Act', '20:30', '21:45', 'gone')] },
  ],
};
interface Person {
  id: string;
  name: string;
  picks: Record<string, string>;
  notes?: Record<string, string>;
  reminders?: Record<string, number>;
}
const me: Person = {
  id: 'me',
  name: 'Maya',
  picks: { a: 'maybe', b: 'must', c: 'want-to-see', late: 'must', tba: 'maybe' },
  notes: { b: 'Meet at <the wheel>' },
  reminders: { b: 15 },
};
const page = (profile: Person = me, all: Person[] = []) =>
  buildExportHtml(TEMPLATE, festival, profile, all, '2026-10-31T20:40:00');
/** The markup of one set, by the act's name. */
const rowOf = (html: string, artist: string) => {
  const row = html.split('<div class="set-row').find((part) => part.includes(`<div class="artist">${artist}<`));
  assert.ok(row, `${artist} has a row`);
  return row;
};
const inOrder = (html: string, words: string[]) => {
  const at = words.map((word) => html.indexOf(word));
  assert.ok(!at.includes(-1), `all of ${words.join(', ')} are on the page`);
  assert.deepEqual([...at].sort((x, y) => x - y), at);
};

describe('printable page', () => {
  test('lists the sets by day and time, not by rating, with the night and the untimed picks under their own titles', () => {
    const lists = page().split('<section class="section">').slice(1).join('');
    inOrder(lists, [
      'Saturday<small>Oct 31</small>', '>First Act<', '>Second Act<',
      // The night belongs to Saturday, but its date is the next calendar day, here in the next month.
      'After midnight · Sun, Nov 1', '>Late Act<', 'No set time yet', '>Secret Guest<',
      'Sunday<small>Nov 1</small>', '>Third Act<',
    ]);
  });

  test('says the times, the stage, the rating, a reminder and the note of a set', () => {
    const row = rowOf(page(), 'Second Act');
    for (const text of ['8:30 PM<small>to 9:45 PM</small>', 'Main Stage', '</svg>Must</span>', 'Reminder 15m before', 'Meet at &lt;the wheel&gt;']) {
      assert.ok(row.includes(text), text);
    }
    assert.ok(rowOf(page(), 'Secret Guest').includes('>TBA</div>'));
    assert.doesNotMatch(rowOf(page(), 'Third Act'), /undefined|<span><\/span>/, 'an unknown stage is left out');
  });

  test('names a clash on the later set only, and never across two days', () => {
    const html = page();
    assert.ok(rowOf(html, 'Second Act').includes('30 min clash with First Act'));
    assert.doesNotMatch(rowOf(html, 'First Act'), /clash/);
    assert.doesNotMatch(rowOf(html, 'Third Act'), /clash/);
  });

  test('names the crew on a shared set and lists their own days', () => {
    // More than serializeExportCrewProfile hands over: even then, nothing private of a member may reach the page.
    const x: Person = {
      id: 'x', name: 'A<b>', picks: { b: 'maybe', c: 'must' },
      notes: { a: 'xylophone one', b: 'xylophone two', c: 'xylophone three' }, reminders: { a: 47, b: 47, c: 47 },
    };
    const html = page(me, [{ ...me }, x, { id: 'y', name: 'Ben', picks: { b: 'must' } }]);
    assert.doesNotMatch(html, /xylophone|47m/, 'the notes and reminders of a crew member are nowhere on the page');
    const [mine, crew] = html.split('Crew schedules (2)') as [string, string];
    assert.ok(rowOf(mine, 'Second Act').includes('with A&lt;b&gt;, Ben'));
    assert.ok(crew.includes('A&lt;b&gt;<small>2 picks &middot; 2 shared</small>'));
    assert.ok(rowOf(crew, 'Second Act').includes('<span>shared</span>'));
    assert.doesNotMatch(crew, /wheel|Reminder/, 'notes and reminders are private');
  });

  test('escapes every text that a person or an organizer can type', () => {
    const hostile = {
      name: 'fest<b>1',
      location: 'place<b>2',
      stages: [{ id: 'main', name: 'stage<b>3' }],
      days: [{
        label: 'day<b>4',
        date: '2026-10-31',
        sets: [set('a', 'first<b>5', '19:00', '21:00'), set('b', 'second<b>6', '20:30', '21:45'), set('c', 'third<b>7', '22:00', '23:00')],
      }],
    };
    const person: Person = {
      id: 'me', name: 'owner<b>8', picks: { a: 'must', b: 'must' }, notes: { a: 'note<b>9', c: 'note<b>10' }, reminders: { a: 15, c: 30 },
    };
    const html = buildExportHtml(TEMPLATE, hostile, person, [{ id: 'x', name: 'crew<b>11', picks: { b: 'must', c: 'must' } }], '2026-10-31T20:00:00');
    for (const text of ['fest', 'place', 'stage', 'day', 'first', 'second', 'third', 'owner', 'note', 'crew', 'clash with first']) {
      assert.ok(html.includes(`${text}&lt;b&gt;`), `${text} is on the page`);
    }
    // The page's own <b> holds the clash icon and nothing else.
    assert.doesNotMatch(html, /<b>(?!<svg)/);
  });

  test('lists a reminder for a set that is not picked, so every counted reminder is on the page', () => {
    const { b, late } = me.picks as { b: string; late: string };
    const html = page({ ...me, picks: { b, late }, reminders: { b: 15, c: 30, a: 60, gone: 15 } });
    assert.ok(html.includes('<strong>3</strong><span>Reminders</span>'));
    const [list, days] = html.split('Reminders for sets you have not picked</h2>')[1]!.split('</section>') as [string, string];
    // By start time over all days.
    inOrder(list, ['>First Act<', '>Third Act<']);
    assert.ok(rowOf(list, 'First Act').includes('<span>Saturday</span><span>Reminder 1h before</span>'));
    assert.ok(rowOf(list, 'Third Act').includes('<span>Sunday</span><span>Reminder 30m before</span>'));
    assert.doesNotMatch(list, /class="rate"|Second Act/, 'no rating for a set that is not picked, and no picked set');
    assert.ok(rowOf(days + html.split('</section>').slice(1).join(''), 'Second Act').includes('Reminder 15m before'));
    assert.ok(!page().includes('you have not picked'), 'no title without such a reminder');
  });

  test('flies the festival colour with a title that reads on it, and leaves nothing unfilled', () => {
    const html = page();
    const { colour } = posterBand(festival.name);
    const ink = html.match(new RegExp(`<body style="--cloth:${colour};--cloth-ink:(#[0-9a-f]{6})">`))?.[1];
    assert.ok(ink && contrastRatio(ink, colour) >= 4.5);
    assert.doesNotMatch(html, /__[A-Z_]+__|undefined|NaN|\$\{/);
  });

  test('leaves out the cards of the moment when nothing is picked', () => {
    const html = page({ ...me, picks: {}, notes: {}, reminders: {} });
    assert.ok(html.includes('No sets picked yet') && html.includes('<div class="snapshot-grid"></div>'));
  });
});
