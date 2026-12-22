import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatVillageSummaryText,
  isEditableEventTarget,
  shouldToggleDockForKeyEvent,
} from './villageA11y';

test('shouldToggleDockForKeyEvent ignores bare H and requires Alt+H without Ctrl/Meta', () => {
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: 'h', code: 'KeyH', altKey: false, ctrlKey: false, metaKey: false, target: null },
      true
    ),
    false
  );
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: 'H', code: 'KeyH', altKey: false, ctrlKey: false, metaKey: false, target: null },
      true
    ),
    false
  );
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: 'h', code: 'KeyH', altKey: true, ctrlKey: false, metaKey: false, target: null },
      true
    ),
    true
  );
  // macOS Option+H produces key='˙' with code='KeyH'
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: '˙', code: 'KeyH', altKey: true, ctrlKey: false, metaKey: false, target: null },
      true
    ),
    true
  );
  // Ctrl+Alt+H and Meta+Alt+H are ignored
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: 'h', code: 'KeyH', altKey: true, ctrlKey: true, metaKey: false, target: null },
      true
    ),
    false
  );
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: 'h', code: 'KeyH', altKey: true, ctrlKey: false, metaKey: true, target: null },
      true
    ),
    false
  );
  // Opt-out toggle disables Alt+H
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: 'h', code: 'KeyH', altKey: true, ctrlKey: false, metaKey: false, target: null },
      false
    ),
    false
  );
});

test('shouldToggleDockForKeyEvent ignores editable form and contentEditable targets', () => {
  const inputTarget = { tagName: 'INPUT', isContentEditable: false } as unknown as EventTarget;
  const textareaTarget = { tagName: 'TEXTAREA', isContentEditable: false } as unknown as EventTarget;
  const selectTarget = { tagName: 'SELECT', isContentEditable: false } as unknown as EventTarget;
  const editableDiv = { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget;
  const nestedEditable = {
    tagName: 'SPAN',
    isContentEditable: false,
    closest: (sel: string) => (sel.includes('contenteditable') ? {} : null),
  } as unknown as EventTarget;
  const buttonTarget = { tagName: 'BUTTON', isContentEditable: false } as unknown as EventTarget;

  for (const target of [inputTarget, textareaTarget, selectTarget, editableDiv, nestedEditable]) {
    assert.equal(isEditableEventTarget(target), true);
    assert.equal(
      shouldToggleDockForKeyEvent(
        { key: 'h', code: 'KeyH', altKey: true, ctrlKey: false, metaKey: false, target },
        true
      ),
      false
    );
  }

  assert.equal(isEditableEventTarget(buttonTarget), false);
  assert.equal(
    shouldToggleDockForKeyEvent(
      { key: 'h', code: 'KeyH', altKey: true, ctrlKey: false, metaKey: false, target: buttonTarget },
      true
    ),
    true
  );
});

test('formatVillageSummaryText includes pipeline count, active station, stage label, and weather', () => {
  const text = formatVillageSummaryText({
    activePipelinesCount: 2,
    activeStationId: 'ST-02',
    workingStageLabel: 'AI 编码中',
    weatherText: '晴',
    tempText: '26°',
  });
  assert.match(text, /2 条流水线运转中/);
  assert.match(text, /Gemini 编码圣殿/);
  assert.match(text, /ST-02/);
  assert.match(text, /AI 编码中/);
  assert.match(text, /晴 26°/);
});
