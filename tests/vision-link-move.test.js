import { describe, it, expect, beforeEach } from 'vitest';
import { _state, rebindNode, effectiveVisionLink } from './setup.js';

// A move inside a week keeps the link a task lives under (spec
// docs/specs/vision-link.md, the carry rule): the effective link is written as
// the moved root's own value unless the destination parent already gives it,
// the same rule the moves to another week follow.

const branch = (id, children = []) => ({ id, type: 'branch', branch: id, label: id, children, side: 'left', _ts: 0 });
const act = (id, parent, extra = {}) => ({
  id, parent, branch: 'work', type: 'activity', label: id, children: [], done: false, _ts: 1, ...extra,
});
const node = id => _state.get().nodes.find(n => n.id === id);
const byId = () => new Map(_state.get().nodes.map(n => [n.id, n]));

beforeEach(() => {
  _state.reset();
  _state.setMapKind('week');
  _state.setWeekKey('2026-20');
  _state.set({
    nodes: [
      branch('work', ['linked', 'plain', 'ops']),
      act('linked', 'work', { vision: 'v1', children: ['kid', 'kid2'] }),
      act('kid', 'linked'),
      act('kid2', 'linked', { vision: 'v2' }),
      act('plain', 'work'),
      act('ops', 'work', { vision: 'none', children: ['opsKid'] }),
      act('opsKid', 'ops'),
    ],
    tombstones: [],
  });
});

describe('a move inside a week', () => {
  it('under an unlinked parent writes the effective link on the moved root', () => {
    expect(rebindNode('kid', 'plain')).toBe(true);
    expect(node('kid').vision).toBe('v1');
    expect(effectiveVisionLink(node('kid'), byId())).toBe('v1');
  });

  it('to a branch keeps the link too', () => {
    rebindNode('kid', 'work');
    expect(node('kid').vision).toBe('v1');
  });

  it('writes nothing when the destination parent already gives the same link', () => {
    rebindNode('kid', 'linked');
    expect(node('kid').vision).toBeUndefined();
    _state.get().nodes.find(n => n.id === 'plain').vision = 'v1';
    rebindNode('kid', 'plain');
    expect(node('kid').vision).toBeUndefined();
  });

  it('writes the link when the destination parent gives another one', () => {
    rebindNode('kid', 'kid2');
    expect(node('kid').vision).toBe('v1');
  });

  it('keeps an own value as it is, and keeps operations as operations', () => {
    rebindNode('kid2', 'plain');
    expect(node('kid2').vision).toBe('v2');
    rebindNode('opsKid', 'plain');
    expect(node('opsKid').vision).toBe('none');
    expect(effectiveVisionLink(node('opsKid'), byId())).toBe('none');
  });

  it('leaves a task that had no link unlinked', () => {
    rebindNode('plain', 'kid2');
    expect(node('plain').vision).toBeUndefined();
    expect(effectiveVisionLink(node('plain'), byId())).toBe('v2');
  });

  it('does not touch the Vision, which has no links', () => {
    _state.setMapKind('vision');
    rebindNode('kid', 'plain');
    expect(node('kid').vision).toBeUndefined();
  });
});
