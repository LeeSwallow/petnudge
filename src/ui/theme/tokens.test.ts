import { describe, expect, it } from 'vitest';
import { HIT_COLORS, HIT_OTHER_COLOR } from '../../domain/character/clips';
import { COLOR, toCssVars } from './tokens';

describe('design tokens', () => {
  it('exposes the scales as variables', () => {
    const css = toCssVars();
    expect(css).toContain('--space-1: 4px;');
    expect(css).toContain('--shadow-md: 4px;');
    expect(css).toContain('--color-ink: #f4edff;');
    expect(css).toContain('--type-body: 12px;');
    expect(css).toContain('--color-edge-lo: #4b3f7a;');
  });

  it('gives the touch-box colours of the editor from the palette', () => {
    expect([HIT_COLORS.head, HIT_COLORS.chest, HIT_COLORS.belly, HIT_OTHER_COLOR]).toEqual([COLOR.long, COLOR.break, COLOR.goal, COLOR['ink-2']]);
  });
});
