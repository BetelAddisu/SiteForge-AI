import { describe, it, expect } from 'vitest';
import { buildShortcode, convertForms, formSection, hasForms, parseShortcode, renderFormPreview } from './siteforge-form';
import { renderElementorToHtml } from '../preview/render';

describe('siteforge forms', () => {
  it('builds and parses the shortcode, stripping characters that would break it', () => {
    const code = buildShortcode({ type: 'booking', title: 'Book "now" [today]', services: ['Cut, wash', 'Colour'] });
    expect(code).toBe('[siteforge_form type="booking" title="Book now today" services="Cut  wash,Colour"]');
    expect(parseShortcode(code)).toEqual({ type: 'booking', title: 'Book now today', services: ['Cut  wash', 'Colour'] });
    expect(parseShortcode('[contact-form-7 id="1"]')).toBeNull();
    expect(parseShortcode('[siteforge_form type="evil"]')?.type).toBe('contact');
  });

  it('previews the same fields as the plugin and escapes text', () => {
    const html = renderFormPreview({ type: 'booking', title: '<b>x</b>', services: ['A'] });
    expect(html).toContain('name="sf_date"');
    expect(html).toContain('<option>A</option>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(renderFormPreview({ type: 'newsletter' })).not.toContain('sf_message');
  });

  it('renders inside a page through the Shortcode widget', () => {
    const html = renderElementorToHtml([formSection('contact', { businessName: 'Rose & Co' })] as never);
    expect(html).toContain('class="sf-form sf-form-contact"');
    expect(html).toContain('Rose &amp; Co');
  });

  it('converts kit forms that would not work, keeps Pro forms when Pro is installed', () => {
    const page = [{ id: 'c', elType: 'container', elements: [
      { id: 'f1', elType: 'widget', widgetType: 'form', settings: { form_name: 'Contact us', button_text: 'Go' } },
      { id: 'f2', elType: 'widget', widgetType: 'shortcode', settings: { shortcode: '[contact-form-7 id="12"]' } },
    ] }];
    const noPro = convertForms(page, { hasElementorPro: false });
    expect(noPro.converted).toBe(2);
    expect(noPro.elements[0].elements![0]).toMatchObject({ id: 'f1', widgetType: 'shortcode', settings: { shortcode: '[siteforge_form type="contact" title="Contact us" button="Go"]' } });
    expect(hasForms(noPro.elements)).toBe(true);
    const pro = convertForms(page, { hasElementorPro: true });
    expect(pro.converted).toBe(1);
    expect(pro.elements[0].elements![0].widgetType).toBe('form');
  });
});
