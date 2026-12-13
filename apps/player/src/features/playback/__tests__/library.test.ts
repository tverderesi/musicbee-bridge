import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePhoneTargetInput } from '../../../phone-storage-target';
import { groupTracks, matchingTracks, namedPlaylists, preferencesSchema } from '../entities/library';
import { queuedNeighbor, shuffleTracks } from '../entities/playback';

const tracks = [
  { id: 'x', title: 'Canção', artist: 'Zoe', album: 'Live', albumArtist: 'Various Artists', folder: 'Music/Live' },
  { id: 'y', title: 'Azure', artist: 'Îris', album: 'Live', albumArtist: 'Various Artists', folder: 'Music/Live' },
  { id: 'z', title: 'Dawn', artist: 'Duo', album: 'Live' },
  { id: 'n', title: 'Untagged.flac' },
];

test('metadata categories keep compilations together and different albums apart', () => {
  const albums = groupTracks(tracks, 'albums', 'en');
  assert.deepEqual(albums.map(album => album.tracks.map(track => track.id)), [['z'], ['x', 'y'], ['n']]);
  assert.deepEqual(groupTracks(tracks, 'folders', 'en').map(folder => folder.tracks.length), [2, 2]);
});

test('search matches all terms across tags and folders without accent sensitivity', () => {
  assert.deepEqual(matchingTracks(tracks, 'iris LIVE', 'pt-BR').map(track => track.id), ['y']);
  assert.deepEqual(matchingTracks(tracks, 'cancao music', 'pt-BR').map(track => track.id), ['x']);
  assert.equal(matchingTracks(tracks, ' ', 'en'), tracks);
});

test('local playlists preserve order and ignore unavailable tracks', () => {
  const prefs = preferencesSchema.parse({ favorites: ['missing', 'x'], playlists: [{ id: 'p', name: 'Mix', trackIds: ['y', 'x'] }] });
  assert.deepEqual(namedPlaylists(tracks, prefs).map(group => group.tracks.map(track => track.id)), [['x'], ['y', 'x']]);
});

test('automatic repeat-one loops the current track, but manual next does not', () => {
  assert.equal(queuedNeighbor(tracks, 'y', 1, 'one', true)?.id, 'y');
  assert.equal(queuedNeighbor(tracks, 'y', 1, 'one')?.id, 'z');
  assert.equal(queuedNeighbor(tracks, 'n', 1, 'all')?.id, 'x');
  assert.equal(queuedNeighbor(tracks, 'x', -1, 'all')?.id, 'n');
  assert.equal(queuedNeighbor(tracks, 'elsewhere', 1, 'all'), undefined);
});

test('shuffle preserves the current track and neither drops nor duplicates any item', () => {
  const shuffled = shuffleTracks(tracks, 'y', () => 0);
  assert.equal(shuffled[0]?.id, 'y');
  assert.deepEqual(shuffled.map(track => track.id).sort(), tracks.map(track => track.id).sort());
  assert.equal(tracks[0]?.id, 'x');
});

test('orders album tracks by disc and track number, with unnumbered tracks last on each disc', () => {
  const tracks = [
    { id: 'x', title: 'Bonus', album: 'Demo' },
    { id: 'd2', title: 'Second disc', album: 'Demo', disc: 2, track: 1 },
    { id: 't2', title: 'Track two', album: 'Demo', track: 2 },
    { id: 't1', title: 'Track one', album: 'Demo', track: 1 },
  ];
  assert.deepEqual(groupTracks(tracks, 'albums', 'en')[0]?.tracks.map(track => track.id), ['t1', 't2', 'x', 'd2']);
});

test('optional storage target round-trips without affecting older library preferences', () => {
  const previous = { favorites: ['x'], playlists: [] };
  assert.deepEqual(preferencesSchema.parse(previous), previous);
  assert.deepEqual(preferencesSchema.parse(JSON.parse(JSON.stringify({ ...previous, phoneTargetGB: 175 }))),
    { ...previous, phoneTargetGB: 175 });
  assert.deepEqual(preferencesSchema.parse({ ...previous, phoneTargetGB: 'sorted' }).favorites, ['x']);
  assert.equal(preferencesSchema.parse({ ...previous, phoneTargetGB: 2001 }).phoneTargetGB, undefined);
  assert.equal(parsePhoneTargetInput('128'), 128);
  for (const invalid of ['', '0', '1e2', '-2', '1.5', '2001']) assert.equal(parsePhoneTargetInput(invalid), null);
});
