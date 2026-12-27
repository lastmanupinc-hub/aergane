// W6 pairing by name. Names only; no bytes, no clock, nothing random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupsFor, kindOf, normalisePath, partnerOf, splitName, splitPath } from '../src/ways/W6/pairing.ts';

test('names split into stem and lower-case extension; kind is by extension', () => {
  assert.deepEqual(splitName('IMG_0001.JPG'), { stem: 'IMG_0001', ext: 'jpg' });
  assert.deepEqual(splitName('IMG_0001.jpg.supplemental-metadata.json'), { stem: 'IMG_0001.jpg.supplemental-metadata', ext: 'json' });
  assert.deepEqual(splitName('noextension'), { stem: 'noextension', ext: '' });
  assert.deepEqual(splitName('.hidden'), { stem: '.hidden', ext: '' });
  assert.equal(kindOf('a.HEIC'), 'picture');
  assert.equal(kindOf('a.mov'), 'video');
  assert.equal(kindOf('a.json'), undefined);
  assert.equal(kindOf('a.AAE'), undefined);
});

test('paths are normalised to forward slashes without a leading ./ or /', () => {
  assert.equal(normalisePath('./Takeout/Google Photos/a.jpg'), 'Takeout/Google Photos/a.jpg');
  assert.equal(normalisePath('Takeout\\Google Photos\\a.jpg'), 'Takeout/Google Photos/a.jpg');
  assert.equal(normalisePath('/DCIM/100APPLE/IMG_0001.JPG'), 'DCIM/100APPLE/IMG_0001.JPG');
  assert.deepEqual(splitPath('DCIM/100APPLE/IMG_0001.JPG'), { dir: 'DCIM/100APPLE', name: 'IMG_0001.JPG' });
  assert.deepEqual(splitPath('IMG_0001.JPG'), { dir: '', name: 'IMG_0001.JPG' });
});

test('Takeout: an "-edited" file pairs with the same name without the suffix, and with its JSON record', () => {
  const names = [
    'IMG_0001.jpg',
    'IMG_0001-edited.jpg',
    'IMG_0001.jpg.supplemental-metadata.json',
    'IMG_0002.jpg',
    'IMG_0002.jpg.supplemental-metadata.json',
    'notes.txt',
  ];
  const [group, ...rest] = groupsFor('IMG_0001-edited.jpg', names);
  assert.equal(rest.length, 0);
  assert.deepEqual(group, {
    layout: 'google-takeout',
    role: 'later',
    kind: 'picture',
    expected: 'IMG_0001.<extension>',
    earlier: ['IMG_0001.jpg'],
    later: ['IMG_0001-edited.jpg'],
    layer: [],
    sidecars: ['IMG_0001.jpg.supplemental-metadata.json'],
  });

  const [asEarlier] = groupsFor('IMG_0001.jpg', names);
  assert.equal(asEarlier?.role, 'earlier');
  assert.deepEqual(asEarlier?.later, ['IMG_0001-edited.jpg']);

  // A file with a record and no edited sibling is not a pair: the record says nothing about edits.
  assert.deepEqual(groupsFor('IMG_0002.jpg', names), []);
  assert.deepEqual(groupsFor('notes.txt', names), []);
});

test('Takeout: the older record name is found, case is ignored, and names with special characters are matched literally', () => {
  const names = ['Photo (1).JPG', 'photo (1)-EDITED.jpg', 'Photo (1).JPG.json', 'Photo x1y.JPG.json'];
  const [group] = groupsFor('photo (1)-EDITED.jpg', names);
  assert.deepEqual(group?.earlier, ['Photo (1).JPG']);
  assert.deepEqual(group?.sidecars, ['Photo (1).JPG.json']);
  assert.equal(group?.expected, 'photo (1).<extension>');
});

test('Takeout: an edited copy whose earlier file is gone still forms a group, with nothing in `earlier`', () => {
  const [group] = groupsFor('IMG_0009-edited.jpg', ['IMG_0009-edited.jpg', 'IMG_0010.jpg']);
  assert.equal(group?.role, 'later');
  assert.deepEqual(group?.earlier, []);
  assert.equal(group?.expected, 'IMG_0009.<extension>');
  // A name that is only the suffix is not a pair.
  assert.deepEqual(groupsFor('-edited.jpg', ['-edited.jpg']), []);
});

test('Takeout: a name that ends in "-edited" and also has its own edited copy belongs to two groups, later first', () => {
  const names = ['a.jpg', 'a-edited.jpg', 'a-edited-edited.jpg'];
  const groups = groupsFor('a-edited.jpg', names);
  assert.deepEqual(groups.map((g) => g.role), ['later', 'earlier']);
  assert.deepEqual(groups[0]?.earlier, ['a.jpg']);
  assert.deepEqual(groups[1]?.later, ['a-edited-edited.jpg']);
});

test('Apple device import: IMG_E pairs with IMG_ of the same number and with the AAE record', () => {
  const names = ['IMG_1234.JPG', 'IMG_E1234.JPG', 'IMG_1234.AAE', 'IMG_O1234.AAE', 'IMG_1235.JPG', 'IMG_123.JPG', 'IMG_E123.JPG'];
  const [group, ...rest] = groupsFor('IMG_E1234.JPG', names);
  assert.equal(rest.length, 0);
  assert.deepEqual(group, {
    layout: 'apple-device',
    role: 'later',
    kind: 'picture',
    expected: 'IMG_1234.<extension>',
    earlier: ['IMG_1234.JPG'],
    later: ['IMG_E1234.JPG'],
    layer: [],
    sidecars: ['IMG_1234.AAE', 'IMG_O1234.AAE'],
  });
  assert.equal(groupsFor('IMG_1234.JPG', names)[0]?.role, 'earlier');
  // No edited copy and no adjustment record: not a pair. Fewer than four digits: not this naming.
  assert.deepEqual(groupsFor('IMG_1235.JPG', names), []);
  assert.deepEqual(groupsFor('IMG_E123.JPG', names), []);
});

test('Apple device import: a file with only an adjustment record beside it is the earlier file of an edit not in the set', () => {
  const [group] = groupsFor('IMG_2000.HEIC', ['IMG_2000.HEIC', 'IMG_2000.AAE']);
  assert.equal(group?.role, 'earlier');
  assert.deepEqual(group?.later, []);
  assert.deepEqual(group?.sidecars, ['IMG_2000.AAE']);
});

test('Snapchat Memories: main and overlay pair only when both are present', () => {
  const names = ['2024-05-01_ab12-main.mp4', '2024-05-01_ab12-overlay.png', '2024-05-02_cd34-main.jpg', 'x-overlay.png'];
  const [main] = groupsFor('2024-05-01_ab12-main.mp4', names);
  assert.deepEqual(main, {
    layout: 'snapchat-memories',
    role: 'earlier',
    kind: 'video',
    expected: '2024-05-01_ab12-main.<extension>',
    earlier: ['2024-05-01_ab12-main.mp4'],
    later: [],
    layer: ['2024-05-01_ab12-overlay.png'],
    sidecars: [],
  });
  const [layer] = groupsFor('2024-05-01_ab12-overlay.png', names);
  assert.equal(layer?.role, 'layer');
  assert.deepEqual(layer?.earlier, ['2024-05-01_ab12-main.mp4']);
  assert.deepEqual(groupsFor('2024-05-02_cd34-main.jpg', names), []);
  assert.deepEqual(groupsFor('x-overlay.png', names), []);
});

test('the partner is the only file of the same kind, or the only one with the same extension; otherwise none or several', () => {
  assert.deepEqual(partnerOf('IMG_1-edited.jpg', ['IMG_1.jpg']), { found: 'one', name: 'IMG_1.jpg' });
  // A still and its motion clip share a stem: the picture pairs with the picture.
  assert.deepEqual(partnerOf('IMG_E1.JPG', ['IMG_1.HEIC', 'IMG_1.MOV']), { found: 'one', name: 'IMG_1.HEIC' });
  assert.deepEqual(partnerOf('IMG_E1.MOV', ['IMG_1.HEIC', 'IMG_1.MOV']), { found: 'one', name: 'IMG_1.MOV' });
  assert.deepEqual(partnerOf('a-edited.jpg', ['a.jpg', 'a.png']), { found: 'one', name: 'a.jpg' });
  assert.deepEqual(partnerOf('a-edited.jpg', ['a.heic', 'a.png']), { found: 'several', names: ['a.heic', 'a.png'] });
  assert.deepEqual(partnerOf('a-edited.jpg', ['a.mp4']), { found: 'none' });
  assert.deepEqual(partnerOf('a-edited.jpg', []), { found: 'none' });
});

test('grouping does not depend on the order the folder is listed in', () => {
  const names = ['IMG_0001.jpg', 'IMG_0001-edited.jpg', 'IMG_0001.jpg.supplemental-metadata.json', 'IMG_0001.HEIC'];
  const a = groupsFor('IMG_0001-edited.jpg', names);
  const b = groupsFor('IMG_0001-edited.jpg', [...names].reverse());
  assert.deepEqual(a, b);
});
