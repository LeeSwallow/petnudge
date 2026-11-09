import { beforeEach, describe, expect, it, vi } from 'vitest';

const made: Array<Record<string, any>> = [];
vi.mock('electron', () => ({
  BrowserWindow: class {
    handlers: Record<string, () => void> = {};
    show = vi.fn();
    showInactive = vi.fn();
    focus = vi.fn();
    restore = vi.fn();
    isMinimized = () => false;
    isDestroyed = () => false;
    on = vi.fn();
    once = (event: string, handler: () => void) => void (this.handlers[event] = handler);
    loadFile = vi.fn();
    webContents = { on: vi.fn(), setWindowOpenHandler: vi.fn() };
    constructor() {
      made.push(this);
    }
  }
}));

import { createEditorWindow } from './editorWindow';

beforeEach(() => void (made.length = 0));

describe('editor window focus', () => {
  it('shows and focuses in the foreground', () => {
    const editor = createEditorWindow({ page: 'p', preload: 'l' });
    editor.open();
    made[0].handlers['ready-to-show']();
    editor.open();
    expect(made[0].show).toHaveBeenCalledTimes(2);
    expect(made[0].focus).toHaveBeenCalledOnce();
  });

  it('shows inactive and never focuses in the background', () => {
    const editor = createEditorWindow({ page: 'p', preload: 'l', background: true });
    editor.open();
    made[0].handlers['ready-to-show']();
    editor.open();
    expect(made[0].showInactive).toHaveBeenCalledTimes(2);
    expect(made[0].show).not.toHaveBeenCalled();
    expect(made[0].focus).not.toHaveBeenCalled();
  });
});
