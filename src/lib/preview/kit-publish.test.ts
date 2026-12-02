import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { kitStylesForPublish } from './render';

describe('kitStylesForPublish', () => {
  it('turns a real kit into scoped colour variables, theme styles and a fonts URL', () => {
    const kit = JSON.parse(readFileSync('templates/digicy-digital-agency-elementor-template-kit/global-kit-styles.json', 'utf8'));
    const settings = kit.content.page_settings ?? kit.content.content?.page_settings ?? kit.content;
    const { css, fontsUrl } = kitStylesForPublish(settings);
    expect(css).toMatch(/body\.siteforge-page \{[^}]*--e-global-color-primary: #[0-9a-f]{3,8}/i);
    expect(css).not.toContain('</');
    expect(fontsUrl).toMatch(/^https:\/\/fonts\.googleapis\.com\/css2\?family=/);
  });
  it('is harmless without kit settings', () => {
    expect(kitStylesForPublish(undefined).css).toContain('body.siteforge-page');
  });
});
