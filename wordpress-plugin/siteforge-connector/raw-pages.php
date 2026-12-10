<?php
/**
 * SiteForge "exact copy" pages: a full HTML page (its own CSS/JS) shown as-is,
 * without the theme. Stylesheets and their fonts are copied into this site
 * (browsers refuse fonts from other sites); images and scripts stay linked.
 * Forms on the page post to the SiteForge form handler (forms.php).
 *
 * Only editors who may post unfiltered HTML can save these pages.
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('rest_api_init', function () {
    register_rest_route('siteforge/v1', '/raw-page', [
        'methods'             => 'POST',
        'callback'            => 'siteforge_raw_save',
        'permission_callback' => 'siteforge_connector_can_edit',
    ]);
});


/** The file's first bytes match its extension (fonts and raster images only). */
function siteforge_raw_asset_matches($ext, $body) {
    $h = substr((string) $body, 0, 12);
    switch ($ext) {
        case 'woff2': return strncmp($h, 'wOF2', 4) === 0;
        case 'woff':  return strncmp($h, 'wOFF', 4) === 0;
        case 'ttf':   return strncmp($h, "\x00\x01\x00\x00", 4) === 0 || strncmp($h, 'true', 4) === 0;
        case 'otf':   return strncmp($h, 'OTTO', 4) === 0;
        case 'eot':   return substr((string) $body, 34, 2) === 'LP'; // EOT's magic number sits at byte 34
        case 'png':   return strncmp($h, "\x89PNG", 4) === 0;
        case 'jpg':
        case 'jpeg':  return strncmp($h, "\xFF\xD8\xFF", 3) === 0;
        case 'gif':   return strncmp($h, 'GIF8', 4) === 0;
        case 'webp':  return strncmp($h, 'RIFF', 4) === 0 && substr($h, 8, 4) === 'WEBP';
    }
    return false;
}

/** Copy one stylesheet (and the fonts/images it uses) into uploads/siteforge/<group>/. Returns the local URL or null. */
function siteforge_raw_copy_css($url, $dir, $dir_url, &$budget) {
    if ($budget['files'] <= 0 || microtime(true) > $budget['until']) {
        return null;
    }
    $res = wp_safe_remote_get($url, ['timeout' => 15, 'limit_response_size' => 2000000]);
    if (is_wp_error($res) || wp_remote_retrieve_response_code($res) !== 200) {
        return null;
    }
    $budget['files']--;
    $css = (string) wp_remote_retrieve_body($res);
    $css = preg_replace_callback('#url\(\s*([\'"]?)([^\'")]+)\1\s*\)#i', function ($m) use ($url, $dir, $dir_url, &$budget) {
        $ref = trim($m[2]);
        if (preg_match('#^(data:|\#)#i', $ref)) {
            return $m[0];
        }
        $abs = WP_Http::make_absolute_url($ref, $url);
        // Fonts must be local; small CSS images too (they are often icons/backgrounds).
        // The extension is taken from the URL's path only and must be on the list (a query like
        // "x.php?a=.png" must never become a .php file in uploads). SVG is left remote: it can hold script.
        $ext = strtolower((string) pathinfo((string) parse_url($abs, PHP_URL_PATH), PATHINFO_EXTENSION));
        if (!in_array($ext, ['woff2', 'woff', 'ttf', 'otf', 'eot', 'png', 'jpg', 'jpeg', 'gif', 'webp'], true) || $budget['files'] <= 0 || microtime(true) > $budget['until']) {
            return 'url(' . $m[1] . $abs . $m[1] . ')';
        }
        $name = md5($abs) . '.' . $ext;
        if (!file_exists($dir . '/' . $name)) {
            $r = wp_safe_remote_get($abs, ['timeout' => 15, 'limit_response_size' => 3000000]);
            $budget['files']--;
            if (is_wp_error($r) || wp_remote_retrieve_response_code($r) !== 200 || !siteforge_raw_asset_matches($ext, wp_remote_retrieve_body($r))) {
                return 'url(' . $m[1] . $abs . $m[1] . ')';
            }
            file_put_contents($dir . '/' . $name, wp_remote_retrieve_body($r));
        }
        return 'url(' . $m[1] . $dir_url . '/' . $name . $m[1] . ')';
    }, $css);
    $file = md5($url) . '.css';
    file_put_contents($dir . '/' . $file, $css);
    return $dir_url . '/' . $file;
}

/**
 * POST /siteforge/v1/raw-page
 * { id?, title, slug, status, html, group, key, notifyEmail?, copyAssets? }
 * group = the SiteForge project; key = the page's slug inside it (for links between pages).
 */
function siteforge_raw_save(WP_REST_Request $request) {
    if (!current_user_can('unfiltered_html')) {
        return new WP_Error('siteforge_unfiltered_html', 'This WordPress user may not save full pages (missing the unfiltered_html capability). Use an Editor on a single site or an Administrator.', ['status' => 403]);
    }
    $p     = $request->get_json_params();
    $html  = isset($p['html']) ? (string) $p['html'] : '';
    $group = isset($p['group']) ? sanitize_key($p['group']) : '';
    $key   = isset($p['key']) ? sanitize_title($p['key']) : '';
    if ($html === '' || strlen($html) > 6000000 || $group === '') {
        return new WP_Error('siteforge_bad_page', 'html (max 6 MB) and group are required.', ['status' => 400]);
    }
    $page_id = isset($p['id']) ? absint($p['id']) : 0;
    if ($page_id && (get_post_type($page_id) !== 'page' || get_post_meta($page_id, '_siteforge_raw', true) !== '1' || !current_user_can('edit_post', $page_id))) {
        $page_id = 0;
    }

    $copied = 0;
    if (!empty($p['copyAssets'])) {
        $up      = wp_upload_dir();
        $dir     = trailingslashit($up['basedir']) . 'siteforge/' . $group;
        $dir_url = trailingslashit($up['baseurl']) . 'siteforge/' . $group;
        wp_mkdir_p($dir);
        $budget = ['files' => 160, 'until' => microtime(true) + 70];
        $html   = preg_replace_callback('#<link\b[^>]*rel=["\']?stylesheet["\']?[^>]*>#i', function ($m) use ($dir, $dir_url, &$budget, &$copied) {
            if (!preg_match('#href=["\'](https?://[^"\']+)["\']#i', $m[0], $h) || strpos($h[1], home_url()) === 0 || strpos($h[1], 'fonts.googleapis.com') !== false) {
                return $m[0];
            }
            $local = siteforge_raw_copy_css(html_entity_decode($h[1]), $dir, $dir_url, $budget);
            if (!$local) {
                return $m[0];
            }
            $copied++;
            return str_replace($h[1], esc_url($local), $m[0]);
        }, $html);
    }

    $title   = isset($p['title']) ? sanitize_text_field($p['title']) : 'SiteForge page';
    $status  = (isset($p['status']) && $p['status'] === 'publish' && current_user_can('publish_pages')) ? 'publish' : 'draft';
    $postarr = ['post_type' => 'page', 'post_title' => $title, 'post_status' => $status, 'post_content' => ''];
    if (!empty($p['slug'])) {
        $postarr['post_name'] = sanitize_title($p['slug']);
    }
    if ($page_id) {
        if ($status === 'draft' && get_post_status($page_id) === 'publish') {
            $postarr['post_status'] = 'publish'; // never take a live page offline
        }
        $postarr['ID'] = $page_id;
        $result        = wp_update_post($postarr, true);
    } else {
        $result = wp_insert_post($postarr, true);
    }
    if (is_wp_error($result)) {
        return $result;
    }
    $page_id = (int) $result;
    update_post_meta($page_id, '_siteforge_page', '1');
    update_post_meta($page_id, '_siteforge_raw', '1');
    update_post_meta($page_id, '_siteforge_group', $group);
    update_post_meta($page_id, '_siteforge_key', $key);
    update_post_meta($page_id, '_siteforge_raw_html', wp_slash($html));
    if (isset($p['notifyEmail'])) {
        $n = sanitize_email($p['notifyEmail']);
        if (is_email($n)) {
            update_post_meta($page_id, '_siteforge_notify', $n);
        }
    }
    clean_post_cache($page_id);
    do_action('litespeed_purge_post', $page_id);
    if (function_exists('rocket_clean_post')) { rocket_clean_post($page_id); }
    return ['id' => $page_id, 'status' => get_post_status($page_id), 'link' => get_permalink($page_id), 'stylesheetsCopied' => $copied];
}

/** Show exact-copy pages as they are (no theme around them). */
add_action('template_redirect', function () {
    if (!is_singular('page')) {
        return;
    }
    $id = get_queried_object_id();
    if (get_post_meta($id, '_siteforge_raw', true) !== '1') {
        return;
    }
    if (get_post_status($id) !== 'publish' && !current_user_can('edit_post', $id)) {
        return; // drafts: only for people who may see them
    }
    $html  = (string) get_post_meta($id, '_siteforge_raw_html', true);
    $group = (string) get_post_meta($id, '_siteforge_group', true);
    // Links between the copied pages of the same project.
    $html = preg_replace_callback('#\{\{SF_PAGE:([a-z0-9\-]*)\}\}#', function ($m) use ($group) {
        $q = get_posts(['post_type' => 'page', 'post_status' => ['publish', 'draft'], 'numberposts' => 1, 'fields' => 'ids', 'meta_query' => [['key' => '_siteforge_group', 'value' => $group], ['key' => '_siteforge_key', 'value' => $m[1]]]]);
        return $q ? esc_url(get_permalink($q[0])) : '#';
    }, $html);
    $html = str_replace(['{{SF_FORM_ACTION}}', '{{SF_PAGE_ID}}', '{{SF_TS}}'], [esc_url(admin_url('admin-post.php')), (string) $id, (string) time()], $html);
    if (function_exists('siteforge_form_script') && strpos($html, 'sf-form') !== false) {
        $html = preg_replace('#</body>#i', siteforge_form_script() . '</body>', $html, 1);
    }
    nocache_headers();
    header('Content-Type: text/html; charset=utf-8');
    echo $html; // saved by an editor with unfiltered_html, like any custom HTML
    exit;
}, 0);
