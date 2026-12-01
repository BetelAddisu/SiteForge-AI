<?php
/**
 * Plugin Name: SiteForge Connector
 * Description: Lets SiteForge AI publish Elementor pages to this site (and optionally copy their images into the Media Library).
 * Version: 1.0.0
 * Requires at least: 5.6
 * Requires PHP: 7.4
 * Author: SiteForge AI
 * License: GPLv2 or later
 *
 * Security: every endpoint requires a logged-in user (SiteForge uses a WordPress
 * Application Password) with the capability to edit pages. Nothing is public.
 */

if (!defined('ABSPATH')) {
    exit;
}

define('SITEFORGE_CONNECTOR_VERSION', '1.0.0');

add_action('rest_api_init', function () {
    register_rest_route('siteforge/v1', '/status', [
        'methods'             => 'GET',
        'callback'            => 'siteforge_connector_status',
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
    ];
}

/**
 * POST /siteforge/v1/pages
 * { id?, title, slug?, status: draft|publish, elementorData: [...], html?, importImages?: bool }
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
    if ($page_id && (get_post_type($page_id) !== 'page' || !current_user_can('edit_post', $page_id))) {
        return new WP_Error('siteforge_bad_page', 'That page does not exist or you cannot edit it.', ['status' => 403]);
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
        $postarr['ID'] = $page_id;
        $result = wp_update_post($postarr, true);
    } else {
        $result = wp_insert_post($postarr, true);
    }
    if (is_wp_error($result)) {
        return $result;
    }
    $page_id = (int) $result;

    update_post_meta($page_id, '_elementor_edit_mode', 'builder');
    update_post_meta($page_id, '_elementor_template_type', 'wp-page');
    update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
    update_post_meta($page_id, '_wp_page_template', 'elementor_header_footer');
    // Elementor expects slashed JSON in this meta.
    update_post_meta($page_id, '_elementor_data', wp_slash(wp_json_encode($elements)));

    // Regenerate this page's Elementor CSS.
    if (class_exists('\Elementor\Plugin')) {
        $plugin = \Elementor\Plugin::$instance;
        if (isset($plugin->files_manager) && method_exists($plugin->files_manager, 'clear_cache')) {
            $plugin->files_manager->clear_cache();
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

/** Copy remote images referenced in the page into the Media Library (max 60 per publish). */
function siteforge_connector_import_images(array $elements, array &$stats) {
    require_once ABSPATH . 'wp-admin/includes/media.php';
    require_once ABSPATH . 'wp-admin/includes/file.php';
    require_once ABSPATH . 'wp-admin/includes/image.php';
    $cache = [];
    $walk = function ($value) use (&$walk, &$cache, &$stats) {
        if (!is_array($value)) {
            return $value;
        }
        if (isset($value['url']) && is_string($value['url']) && preg_match('#^https?://.+\.(jpe?g|png|gif|webp)(\?.*)?$#i', $value['url'])) {
            $url = $value['url'];
            if (strpos($url, home_url()) === 0) {
                return $value; // already local
            }
            if (!isset($cache[$url])) {
                if (($stats['imported'] + $stats['failed']) >= 60) {
                    return $value;
                }
                $id = media_sideload_image($url, 0, null, 'id');
                if (is_wp_error($id)) {
                    $stats['failed']++;
                    $cache[$url] = null;
                } else {
                    $stats['imported']++;
                    $cache[$url] = ['id' => (int) $id, 'url' => wp_get_attachment_url($id)];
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
    return $walk($elements);
}
