import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Load a kit's global Theme Styles page_settings for preview rendering.
 * Locally-extracted kit files wrap the settings under `content.page_settings`,
 * while the raw ZIP global.json exposes them at the top level. Handle both so
 * QA output matches the app's `extractGlobalPageSettings` (see
 * src/app/api/templates/preview/route.ts) instead of passing the whole file.
 */
export function loadKitPageSettings(kitSlug: string): Record<string, unknown> | undefined {
  if (!kitSlug) return undefined;
  try {
    const json = JSON.parse(
      readFileSync(join(process.cwd(), 'templates', kitSlug, 'global-kit-styles.json'), 'utf8')
    ) as Record<string, unknown>;
    const content = json.content as Record<string, unknown> | undefined;
    const ps =
      (content && (content.page_settings as Record<string, unknown> | undefined)) ||
      (json.page_settings as Record<string, unknown> | undefined);
    return ps || undefined;
  } catch {
    return undefined;
  }
}
