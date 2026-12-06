import { _state } from './setup.js';

// A rebuild destroys the element that owed the mouseleave. An id that survives
// it (a task living in both weeks) used to stay hovered away from the pointer,
// and the next node hotkey edited it from the empty canvas.
describe('Hover follows the pointer across a rebuild', () => {
  const branch = () => ({ id: 'work', type: 'branch', branch: 'work', label: 'work', children: ['a1', 'a2'], side: 'left', _ts: 0 });
  const task = (id) => ({ id, type: 'activity', branch: 'work', parent: 'work', label: id, children: [], done: false, _ts: 0 });

  function press(key) {
    _state.triggerKeydown({
      key, preventDefault: () => {}, stopPropagation: () => {}, target: { tagName: 'DIV' },
      metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
    });
  }

  beforeEach(() => {
    _state.setCurrentView('mindmap');
    _state.setEditState(null);
    _state.set({ nodes: [branch(), task('a1'), task('a2')] });
    _state.setKbFocusId(null);
  });

  afterEach(() => {
    _state.setHoveredNode(null);
    _state.setKbFocusId(null);
    _state.setMouseOver(undefined);
  });

  test('a surviving id is dropped when the pointer is over nothing', () => {
    _state.setHoveredNode('a1');
    _state.setMouseOver(null);
    _state.resyncHover();
    expect(_state.getHoveredNode()).toBeNull();
  });

  test('the day hotkey then leaves the stale task alone', () => {
    _state.setHoveredNode('a1');
    _state.setMouseOver(null);
    _state.resyncHover();
    press('5');
    const a1 = _state.get().nodes.find(n => n.id === 'a1');
    expect(a1.label).toBe('a1');
    expect(_state.get().nodes.some(n => n.dayChild)).toBe(false);
  });

  test('the hover moves to the node now under the pointer', () => {
    _state.setHoveredNode('a1');
    _state.setMouseOver('a2');
    _state.resyncHover();
    expect(_state.getHoveredNode()).toBe('a2');
  });

  test('the keyboard ring keeps its node', () => {
    _state.setHoveredNode('a1');
    _state.setKbFocusId('a1');
    _state.setMouseOver(null);
    _state.resyncHover();
    expect(_state.getHoveredNode()).toBe('a1');
  });

  test('with no mouse seen the hover is left as it was', () => {
    _state.setHoveredNode('a1');
    _state.resyncHover();
    expect(_state.getHoveredNode()).toBe('a1');
  });
});
