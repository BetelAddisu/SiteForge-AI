<?php
/**
 * Plugin Name: SiteForge Connector
 * Description: Lets SiteForge AI publish Elementor pages to this site (and optionally copy their images into the Media Library).
 * Version: 1.5.0
 * Requires at least: 5.6
 * Requires PHP: 7.4
 * Author: SiteForge AI
 * License: GPLv2 or later
 *
 * Security: every REST endpoint requires a logged-in user (SiteForge uses a WordPress
 * Application Password) with the capability to edit pages. The only public entry
 * point is the form submission handler in forms.php (spam-protected, fixed recipient).
 */

if (!defined('ABSPATH')) {
    exit;
}

define('SITEFORGE_CONNECTOR_VERSION', '1.5.0');

require_once __DIR__ . '/forms.php';
require_once __DIR__ . '/raw-pages.php';

add_action('rest_api_init', function () {
    register_rest_route('siteforge/v1', '/status', [
        'methods'             => 'GET',
        'callback'            => 'siteforge_connector_status',
        'permission_callback' => 'siteforge_connector_can_edit',
    ]);
    register_rest_route('siteforge/v1', '/menu', [
        'methods'             => 'POST',
        'callback'            => 'siteforge_connector_save_menu',
        'permission_callback' => 'siteforge_connector_can_edit',
    ]);
    register_rest_route('siteforge/v1', '/pages', [
        'methods'             => 'POST',
        'callback'            => 'siteforge_connector_save_page',
        'permission_callback' => 'siteforge_connector_can_edit',
    ]);
});

function siteforge_connector_can_edit() {
    return is_user_logged_in() && current_user_can('edit_pages');
}

function siteforge_connector_status() {
    $user = wp_get_current_user();
    return [
        'ok'                => true,
        'version'           => SITEFORGE_CONNECTOR_VERSION,
        'elementor'         => defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : null,
        'elementorPro'      => defined('ELEMENTOR_PRO_VERSION') ? ELEMENTOR_PRO_VERSION : null,
        'user'              => $user ? $user->user_login : null,
        'canPublish'        => current_user_can('publish_pages'),
        'canUpload'         => current_user_can('upload_files'),
        'forms'             => true,
        'menus'             => true,
        'rawPages'          => true,
        'fonts'             => true,
    ];
}

/**
 * POST /siteforge/v1/pages
 * { id?, title, slug?, status: draft|publish, elementorData: [...], html?, importImages?: bool, notifyEmail? }
 */
function siteforge_connector_save_page(WP_REST_Request $request) {
    if (!defined('ELEMENTOR_VERSION')) {
        return new WP_Error('siteforge_no_elementor', 'Elementor is not active on this site.', ['status' => 400]);
    }
    $params   = $request->get_json_params();
    $title    = isset($params['title']) ? sanitize_text_field($params['title']) : 'SiteForge page';
    $slug     = isset($params['slug']) ? sanitize_title($params['slug']) : '';
    $status   = (isset($params['status']) && $params['status'] === 'publish' && current_user_can('publish_pages')) ? 'publish' : 'draft';
    $elements = isset($params['elementorData']) && is_array($params['elementorData']) ? $params['elementorData'] : null;
    $page_id  = isset($params['id']) ? absint($params['id']) : 0;

    if ($elements === null) {
        return new WP_Error('siteforge_no_data', 'elementorData (array) is required.', ['status' => 400]);
    }
    // Only ever update pages this plugin created; anything else gets a new page.
    if ($page_id && (get_post_type($page_id) !== 'page' || get_post_meta($page_id, '_siteforge_page', true) !== '1' || !current_user_can('edit_post', $page_id))) {
        $page_id = 0;
    }
    // Elementor data is saved as-is, so require the right to post unfiltered HTML
    // (admins/editors on single sites; not editors on multisite).
    if (!current_user_can('unfiltered_html')) {
        return new WP_Error('siteforge_unfiltered_html', 'This WordPress user may not save page designs (missing the unfiltered_html capability). Use an Editor on a single site or an Administrator.', ['status' => 403]);
    }

    $images = ['imported' => 0, 'failed' => 0];
    if (!empty($params['importImages']) && current_user_can('upload_files')) {
        $elements = siteforge_connector_import_images($elements, $images);
    }

    // Fallback HTML for themes/feeds that ignore Elementor (sanitised).
    $html = isset($params['html']) ? wp_kses_post($params['html']) : '';

    $postarr = [
        'post_type'    => 'page',
        'post_title'   => $title,
        'post_status'  => $status,
        'post_content' => $html,
    ];
    if ($slug) {
        $postarr['post_name'] = $slug;
    }
    if ($page_id) {
        // "Send as draft" never takes a page that is already live offline.
        if ($status === 'draft' && get_post_status($page_id) === 'publish') {
            $postarr['post_status'] = 'publish';
        }
        $postarr['ID'] = $page_id;
        $result = wp_update_post($postarr, true);
    } else {
        $result = wp_insert_post($postarr, true);
    }
    if (is_wp_error($result)) {
        return $result;
    }
    $page_id = (int) $result;

    update_post_meta($page_id, '_siteforge_page', '1');
    // The template kit's colours/fonts/theme styles for this page (printed in wp_head, see below).
    if (isset($params['css'])) {
        $css = (string) $params['css'];
        $css = str_replace('<', '\\3c ', $css); // can never close the <style> tag
        update_post_meta($page_id, '_siteforge_css', wp_slash(mb_substr($css, 0, 200000)));
    }
    if (isset($params['fontsUrl'])) {
        $fonts = (string) $params['fontsUrl'];
        if (strpos($fonts, 'https://fonts.googleapis.com/') === 0) {
            update_post_meta($page_id, '_siteforge_fonts', esc_url_raw($fonts));
        } else {
            delete_post_meta($page_id, '_siteforge_fonts');
        }
    }
    // Font files sent with the page (uploaded brand fonts, the Amharic font), saved in this site.
    if (isset($params['fontCss'])) {
        $faces = siteforge_connector_save_fonts(isset($params['fonts']) && is_array($params['fonts']) ? $params['fonts'] : [], (string) $params['fontCss']);
        if ($faces !== '') {
            update_post_meta($page_id, '_siteforge_fontfaces', wp_slash($faces));
        } else {
            delete_post_meta($page_id, '_siteforge_fontfaces');
        }
    }
    // Where this page's form messages are emailed (set by an editor, never by visitors).
    if (isset($params['notifyEmail'])) {
        $notify = sanitize_email($params['notifyEmail']);
        if (is_email($notify)) {
            update_post_meta($page_id, '_siteforge_notify', $notify);
        } else {
            delete_post_meta($page_id, '_siteforge_notify');
        }
    }
    update_post_meta($page_id, '_elementor_edit_mode', 'builder');
    update_post_meta($page_id, '_elementor_template_type', 'wp-page');
    update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
    // A page that brings its own header/footer hides the theme's (no double header).
    update_post_meta($page_id, '_wp_page_template', !empty($params['fullPage']) ? 'elementor_canvas' : 'elementor_header_footer');
    // Elementor expects slashed JSON in this meta.
    update_post_meta($page_id, '_elementor_data', wp_slash(wp_json_encode($elements)));

    // Drop every cached copy of this page so the update shows at once:
    // Elementor's element cache and page assets, WordPress's object cache, page-cache plugins.
    delete_post_meta($page_id, '_elementor_element_cache');
    delete_post_meta($page_id, '_elementor_page_assets');
    delete_post_meta($page_id, '_elementor_css');
    clean_post_cache($page_id);
    do_action('litespeed_purge_post', $page_id);            // LiteSpeed Cache
    if (function_exists('rocket_clean_post')) { rocket_clean_post($page_id); }          // WP Rocket
    if (function_exists('w3tc_flush_post')) { w3tc_flush_post($page_id); }              // W3 Total Cache
    if (function_exists('wp_cache_post_change')) { wp_cache_post_change($page_id); }    // WP Super Cache

    // Regenerate only this page's Elementor CSS (not the whole site's).
    if (class_exists('\Elementor\Core\Files\CSS\Post')) {
        $css = \Elementor\Core\Files\CSS\Post::create($page_id);
        if ($css && method_exists($css, 'delete')) {
            $css->delete();
        }
    }

    return [
        'id'       => $page_id,
        'status'   => get_post_status($page_id),
        'link'     => get_permalink($page_id),
        'editLink' => admin_url('post.php?post=' . $page_id . '&action=elementor'),
        'images'   => $images,
    ];
}

/**
 * Copy remote images referenced in the page into the Media Library: at most 25
 * per publish, ~60 s budget, 15 s per image; images imported before are reused.
 */
function siteforge_connector_import_images(array $elements, array &$stats) {
    require_once ABSPATH . 'wp-admin/includes/media.php';
    require_once ABSPATH . 'wp-admin/includes/file.php';
    require_once ABSPATH . 'wp-admin/includes/image.php';
    $cache   = [];
    $started = microtime(true);
    $timeout = function () { return 15; };
    add_filter('http_request_timeout', $timeout);
    $walk = function ($value) use (&$walk, &$cache, &$stats, $started) {
        if (!is_array($value)) {
            return $value;
        }
        // Images embedded in the page (e.g. the logo uploaded in SiteForge): save once to the Media Library.
        if (isset($value['url']) && is_string($value['url']) && preg_match('#^data:image/(png|jpeg|webp);base64,#i', $value['url'], $m)) {
            $saved = siteforge_connector_save_data_image($value['url'], strtolower($m[1]));
            if ($saved) {
                $stats['imported']++;
                $value['url'] = $saved['url'];
                $value['id']  = $saved['id'];
            } else {
                $stats['failed']++;
            }
            return $value;
        }
        if (isset($value['url']) && is_string($value['url']) && preg_match('#^https?://.+\.(jpe?g|png|gif|webp)(\?.*)?$#i', $value['url'])) {
            $url = $value['url'];
            if (strpos($url, home_url()) === 0) {
                return $value; // already local
            }
            if (!isset($cache[$url])) {
                $existing = get_posts(['post_type' => 'attachment', 'post_status' => 'inherit', 'meta_key' => '_siteforge_source_url', 'meta_value' => $url, 'fields' => 'ids', 'numberposts' => 1]);
                if ($existing) {
                    $cache[$url] = ['id' => (int) $existing[0], 'url' => wp_get_attachment_url($existing[0])];
                } elseif (($stats['imported'] + $stats['failed']) >= 25 || (microtime(true) - $started) > 60) {
                    return $value;
                } else {
                    $id = media_sideload_image($url, 0, null, 'id');
                    if (is_wp_error($id)) {
                        $stats['failed']++;
                        $cache[$url] = null;
                    } else {
                        $stats['imported']++;
                        update_post_meta($id, '_siteforge_source_url', $url);
                        $cache[$url] = ['id' => (int) $id, 'url' => wp_get_attachment_url($id)];
                    }
                }
            }
            if ($cache[$url]) {
                $value['url'] = $cache[$url]['url'];
                $value['id']  = $cache[$url]['id'];
            }
            return $value;
        }
        foreach ($value as $k => $v) {
            $value[$k] = $walk($v);
        }
        return $value;
    };
    $result = $walk($elements);
    remove_filter('http_request_timeout', $timeout);
    return $result;
}

/**
 * POST /siteforge/v1/menu { slug, name, items: [{ pageId, title }] }
 * Creates or replaces the menu SiteForge keeps for one project (slug "siteforge-…").
 * Only SiteForge menus and SiteForge pages are touched.
 */
function siteforge_connector_save_menu(WP_REST_Request $request) {
    $p    = $request->get_json_params();
    $slug = isset($p['slug']) ? sanitize_title($p['slug']) : '';
    if (strpos($slug, 'siteforge-') !== 0) {
        return new WP_Error('siteforge_bad_menu', 'Menu slug must start with siteforge-.', ['status' => 400]);
    }
    $name  = isset($p['name']) ? sanitize_text_field($p['name']) : $slug;
    $items = isset($p['items']) && is_array($p['items']) ? array_slice($p['items'], 0, 30) : [];

    $menu = wp_get_nav_menu_object($slug);
    if (!$menu) {
        $menu_id = wp_create_nav_menu($slug); // name = slug, so widgets can find it by slug
        if (is_wp_error($menu_id)) {
            return $menu_id;
        }
    } else {
        $menu_id = (int) $menu->term_id;
        foreach ((array) wp_get_nav_menu_items($menu_id) as $old) {
            wp_delete_post($old->ID, true);
        }
    }
    $count = 0;
    foreach ($items as $i => $item) {
        $page_id = isset($item['pageId']) ? absint($item['pageId']) : 0;
        if (!$page_id || get_post_meta($page_id, '_siteforge_page', true) !== '1') {
            continue;
        }
        wp_update_nav_menu_item($menu_id, 0, [
            'menu-item-title'     => isset($item['title']) ? sanitize_text_field($item['title']) : get_the_title($page_id),
            'menu-item-object'    => 'page',
            'menu-item-object-id' => $page_id,
            'menu-item-type'      => 'post_type',
            'menu-item-status'    => 'publish',
            'menu-item-position'  => $i + 1,
        ]);
        $count++;
    }
    return ['id' => $menu_id, 'slug' => $slug, 'name' => $name, 'count' => $count];
}

/** SiteForge pages: mark the body and add the template kit's styles, on that page only. */
function siteforge_connector_is_page() {
    return is_singular('page') && get_post_meta(get_queried_object_id(), '_siteforge_page', true) === '1';
}
add_filter('body_class', function ($classes) {
    if (siteforge_connector_is_page()) {
        $classes[] = 'siteforge-page';
    }
    return $classes;
});
add_action('wp_head', function () {
    if (!siteforge_connector_is_page()) {
        return;
    }
    $id    = get_queried_object_id();
    $fonts = get_post_meta($id, '_siteforge_fonts', true);
    $css   = get_post_meta($id, '_siteforge_css', true);
    $faces = get_post_meta($id, '_siteforge_fontfaces', true);
    if ($fonts) {
        echo '<link rel="stylesheet" id="siteforge-fonts" href="' . esc_url($fonts) . '">' . "\n";
    }
    if ($faces) {
        echo '<style id="siteforge-font-faces">' . str_replace('<', '\\3c ', $faces) . "</style>\n";
    }
    if ($css) {
        echo '<style id="siteforge-kit">' . str_replace('<', '\\3c ', $css) . "</style>\n";
    }
}, 100);

/**
 * Save font files (base64, max 4 files of 3 MB) in uploads/siteforge-fonts/ (same file = same name,
 * so it is stored once) and return the @font-face CSS with each "siteforge-font:<name>" link
 * replaced by the saved file's address. Only @font-face rules are kept.
 */
function siteforge_connector_save_fonts($fonts, $font_css) {
    if (!current_user_can('upload_files')) {
        return '';
    }
    $up = wp_upload_dir();
    if (!empty($up['error'])) {
        return '';
    }
    $dir     = trailingslashit($up['basedir']) . 'siteforge-fonts';
    $dir_url = trailingslashit($up['baseurl']) . 'siteforge-fonts';
    $urls    = [];
    foreach (array_slice($fonts, 0, 4) as $font) {
        $name   = isset($font['name']) ? preg_replace('/[^a-z0-9\-]/', '', strtolower((string) $font['name'])) : '';
        $format = isset($font['format']) ? (string) $font['format'] : '';
        $raw    = isset($font['data']) ? base64_decode((string) $font['data'], true) : false;
        if ($name === '' || $raw === false || strlen($raw) > 3000000 || !in_array($format, ['woff2', 'woff', 'ttf', 'otf'], true)) {
            continue;
        }
        // Must really be a font file of that type (first bytes).
        $sig = substr($raw, 0, 4);
        $ok  = ($format === 'woff2' && $sig === 'wOF2') || ($format === 'woff' && $sig === 'wOFF')
            || ($format === 'ttf' && ($sig === "\x00\x01\x00\x00" || $sig === 'true')) || ($format === 'otf' && $sig === 'OTTO');
        if (!$ok) {
            continue;
        }
        if (!wp_mkdir_p($dir)) {
            return '';
        }
        $file = sha1($raw) . '.' . $format;
        if (!file_exists($dir . '/' . $file) && file_put_contents($dir . '/' . $file, $raw) === false) {
            continue;
        }
        $urls[$name] = $dir_url . '/' . $file;
    }
    $out = [];
    if (preg_match_all('/@font-face\s*\{[^{}<]*\}/i', $font_css, $m)) {
        foreach ($m[0] as $rule) {
            $missing = false;
            $rule    = preg_replace_callback('/url\(\s*"siteforge-font:([a-z0-9\-]+)"\s*\)/', function ($x) use ($urls, &$missing) {
                if (!isset($urls[$x[1]])) {
                    $missing = true;
                    return 'url("")';
                }
                return 'url("' . esc_url_raw($urls[$x[1]]) . '")';
            }, $rule);
            // Rules may only point at the files saved here.
            if (!$missing && !preg_match('/url\(\s*(?!["\']?' . preg_quote($dir_url, '/') . ')/i', $rule)) {
                $out[] = $rule;
            }
        }
    }
    return mb_substr(implode("\n", $out), 0, 200000);
}

/** Save a base64 PNG/JPEG/WebP (max 1.5 MB) to the Media Library; the same image is reused. */
function siteforge_connector_save_data_image($data_url, $type) {
    $raw = base64_decode(substr($data_url, strpos($data_url, ',') + 1), true);
    if ($raw === false || strlen($raw) > 1500000) {
        return null;
    }
    // Must really be an image of the declared type.
    $info = @getimagesizefromstring($raw);
    $mime = $type === 'jpeg' ? 'image/jpeg' : 'image/' . $type;
    if (!$info || $info['mime'] !== $mime) {
        return null;
    }
    $hash     = md5($raw);
    $existing = get_posts(['post_type' => 'attachment', 'post_status' => 'inherit', 'meta_key' => '_siteforge_source_hash', 'meta_value' => $hash, 'fields' => 'ids', 'numberposts' => 1]);
    if ($existing) {
        return ['id' => (int) $existing[0], 'url' => wp_get_attachment_url($existing[0])];
    }
    $ext    = $type === 'jpeg' ? 'jpg' : $type;
    $upload = wp_upload_bits('siteforge-' . substr($hash, 0, 10) . '.' . $ext, null, $raw);
    if (!empty($upload['error'])) {
        return null;
    }
    $id = wp_insert_attachment(['post_mime_type' => $mime, 'post_title' => 'SiteForge image', 'post_status' => 'inherit'], $upload['file']);
    if (is_wp_error($id) || !$id) {
        return null;
    }
    wp_update_attachment_metadata($id, wp_generate_attachment_metadata($id, $upload['file']));
    update_post_meta($id, '_siteforge_source_hash', $hash);
    return ['id' => (int) $id, 'url' => wp_get_attachment_url($id)];
}
