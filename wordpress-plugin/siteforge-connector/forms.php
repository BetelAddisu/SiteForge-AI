<?php
/**
 * SiteForge working forms: contact, booking request, newsletter sign-up.
 *
 * - Shortcode [siteforge_form type="contact|booking|newsletter" title="" button="" success="" services="A,B"]
 *   (works with free Elementor via its Shortcode widget).
 * - Submissions are saved in this site's database (private "SiteForge message" posts,
 *   visible under SiteForge messages in wp-admin) and emailed to the page's
 *   notification address (set by SiteForge on publish) or the site admin email.
 * - Spam protection: hidden honeypot field, minimum fill time, 5 submissions per
 *   10 minutes per visitor. Only pages published by SiteForge accept submissions.
 * - The recipient is never taken from the visitor's request (no open mail relay).
 */

if (!defined('ABSPATH')) {
    exit;
}

const SITEFORGE_FORM_TYPES = ['contact', 'booking', 'newsletter', 'general'];

add_action('init', function () {
    register_post_type('siteforge_entry', [
        'labels'          => ['name' => 'SiteForge messages', 'singular_name' => 'SiteForge message'],
        'public'          => false,
        'show_ui'         => true,
        'show_in_menu'    => true,
        'menu_icon'       => 'dashicons-email-alt',
        'supports'        => ['title', 'editor'],
        'capability_type' => 'page',
        'capabilities'    => ['create_posts' => 'do_not_allow'],
        'map_meta_cap'    => true,
    ]);
    add_shortcode('siteforge_form', 'siteforge_form_shortcode');
});

add_action('admin_post_nopriv_siteforge_submit', 'siteforge_form_handle');
add_action('admin_post_siteforge_submit', 'siteforge_form_handle');

/** Show the fields of a message in wp-admin. */
add_action('add_meta_boxes', function () {
    add_meta_box('siteforge_entry_fields', 'Details', function ($post) {
        $fields = get_post_meta($post->ID, '_sf_fields', true);
        if (!is_array($fields)) {
            return;
        }
        echo '<table class="widefat striped">';
        foreach ($fields as $k => $v) {
            echo '<tr><th style="width:140px">' . esc_html(ucfirst($k)) . '</th><td>' . nl2br(esc_html($v)) . '</td></tr>';
        }
        $page = (int) get_post_meta($post->ID, '_sf_page', true);
        echo '<tr><th>Page</th><td>' . esc_html(get_the_title($page)) . '</td></tr>';
        echo '<tr><th>Email sent</th><td>' . (get_post_meta($post->ID, '_sf_mailed', true) === '1' ? 'yes' : 'no (check the site\'s mail setup)') . '</td></tr>';
        echo '</table>';
    }, 'siteforge_entry', 'normal', 'high');
});

function siteforge_form_fields($type) {
    switch ($type) {
        case 'booking':
            return ['name' => 1, 'email' => 1, 'phone' => 0, 'service' => 0, 'date' => 1, 'time' => 0, 'message' => 0];
        case 'newsletter':
            return ['name' => 0, 'email' => 1];
        case 'general': // forms on exact-copy pages: whatever fields the original form had
            return ['name' => 0, 'email' => 1, 'phone' => 0, 'service' => 0, 'date' => 0, 'time' => 0, 'message' => 0];
        default:
            return ['name' => 1, 'email' => 1, 'phone' => 0, 'message' => 1];
    }
}

function siteforge_form_shortcode($atts) {
    static $n = 0;
    $n++;
    $a = shortcode_atts([
        'type'     => 'contact',
        'title'    => '',
        'button'   => '',
        'success'  => '',
        'services' => '',
    ], $atts, 'siteforge_form');
    $type = in_array($a['type'], SITEFORGE_FORM_TYPES, true) ? $a['type'] : 'contact';
    $defaults = [
        'contact'    => ['Send message', 'Thank you! Your message has been sent.'],
        'booking'    => ['Request booking', 'Thank you! We received your booking request and will confirm soon.'],
        'newsletter' => ['Subscribe', 'Thank you for subscribing!'],
    ];
    $button  = $a['button'] !== '' ? $a['button'] : $defaults[$type][0];
    $success = $a['success'] !== '' ? $a['success'] : $defaults[$type][1];
    $id      = 'sf-form-' . $n;
    $labels  = ['name' => 'Name', 'email' => 'Email', 'phone' => 'Phone', 'service' => 'Service', 'date' => 'Preferred date', 'time' => 'Preferred time', 'message' => $type === 'booking' ? 'Notes' : 'Message'];

    $sent = isset($_GET['sf_sent']) && $_GET['sf_sent'] === (string) $n;
    $err  = isset($_GET['sf_error']) && isset($_GET['sf_form']) && $_GET['sf_form'] === (string) $n ? sanitize_text_field(wp_unslash($_GET['sf_error'])) : '';

    ob_start();
    echo '<form id="' . esc_attr($id) . '" class="sf-form sf-form-' . esc_attr($type) . '" method="post" action="' . esc_url(admin_url('admin-post.php')) . '" data-success="' . esc_attr($success) . '">';
    if ($a['title'] !== '') {
        echo '<h3 class="sf-form-title">' . esc_html($a['title']) . '</h3>';
    }
    echo '<input type="hidden" name="action" value="siteforge_submit">';
    echo '<input type="hidden" name="sf_type" value="' . esc_attr($type) . '">';
    echo '<input type="hidden" name="sf_page" value="' . esc_attr(get_the_ID()) . '">';
    echo '<input type="hidden" name="sf_form" value="' . esc_attr($n) . '">';
    echo '<input type="hidden" name="sf_ts" value="' . esc_attr(time()) . '">';
    echo '<div style="position:absolute;left:-9999px" aria-hidden="true"><label>Website <input type="text" name="sf_website" tabindex="-1" autocomplete="off"></label></div>';
    foreach (siteforge_form_fields($type) as $field => $required) {
        $req   = $required ? ' required' : '';
        $label = esc_html($labels[$field]) . ($required ? ' *' : '');
        echo '<p class="sf-field sf-field-' . esc_attr($field) . '"><label>' . $label . '<br>';
        if ($field === 'message') {
            echo '<textarea name="sf_' . $field . '" rows="5" maxlength="5000"' . $req . '></textarea>';
        } elseif ($field === 'service' && $a['services'] !== '') {
            echo '<select name="sf_service"><option value="">—</option>';
            foreach (array_filter(array_map('trim', explode(',', $a['services']))) as $s) {
                echo '<option>' . esc_html($s) . '</option>';
            }
            echo '</select>';
        } else {
            $input = ['email' => 'email', 'phone' => 'tel', 'date' => 'date', 'time' => 'time'][$field] ?? 'text';
            $min   = $field === 'date' ? ' min="' . esc_attr(current_time('Y-m-d')) . '"' : '';
            echo '<input type="' . $input . '" name="sf_' . $field . '" maxlength="200"' . $min . $req . '>';
        }
        echo '</label></p>';
    }
    echo '<p><button type="submit" class="elementor-button sf-form-submit">' . esc_html($button) . '</button></p>';
    echo '<p class="sf-form-status" role="status" aria-live="polite">' . ($sent ? esc_html($success) : esc_html($err)) . '</p>';
    echo '</form>';
    if ($n === 1) {
        echo siteforge_form_script();
    }
    return ob_get_clean();
}

/** Sends forms without leaving the page (without JS the form still posts normally). Runs first, so theme scripts don't take over. */
function siteforge_form_script() {
    return "<script>document.addEventListener('submit',function(e){var f=e.target;if(!f||!f.classList||!f.classList.contains('sf-form'))return;e.preventDefault();e.stopImmediatePropagation();var s=f.querySelector('.sf-form-status'),b=f.querySelector('button,[type=submit]');if(b)b.disabled=true;if(s)s.textContent='Sending…';var d=new FormData(f);d.append('sf_ajax','1');fetch(f.getAttribute('action'),{method:'POST',body:d,credentials:'same-origin'}).then(function(r){return r.json().catch(function(){return null;})}).then(function(j){var m=j&&j.success?f.getAttribute('data-success'):((j&&j.data&&j.data.message)||'Sorry, something went wrong.');if(j&&j.success)f.reset();if(s)s.textContent=m;else alert(m);}).catch(function(){if(s)s.textContent='Sorry, something went wrong. Please try again.';}).finally(function(){if(b)b.disabled=false;});},true);</script>";
}

function siteforge_form_fail($message, $form, $page) {
    if (!empty($_POST['sf_ajax'])) {
        wp_send_json_error(['message' => $message], 400);
    }
    $back = $page ? get_permalink($page) : home_url('/');
    wp_safe_redirect(add_query_arg(['sf_error' => rawurlencode($message), 'sf_form' => $form], $back) . '#sf-form-' . $form);
    exit;
}

function siteforge_form_handle() {
    $page = isset($_POST['sf_page']) ? absint($_POST['sf_page']) : 0;
    $form = isset($_POST['sf_form']) ? absint($_POST['sf_form']) : 1;
    $type = isset($_POST['sf_type']) ? sanitize_key(wp_unslash($_POST['sf_type'])) : '';

    if (!$page || get_post_meta($page, '_siteforge_page', true) !== '1' || !in_array($type, SITEFORGE_FORM_TYPES, true)) {
        siteforge_form_fail('This form is not available.', $form, $page);
    }
    // Bots fill hidden fields and submit instantly.
    $ts = isset($_POST['sf_ts']) ? (int) $_POST['sf_ts'] : 0;
    // (No upper age limit: cached pages, e.g. LiteSpeed, serve old timestamps.)
    if (!empty($_POST['sf_website']) || $ts <= 0 || time() - $ts < 3) {
        siteforge_form_fail('Please try again.', $form, $page);
    }
    $ip_key = 'sf_rate_' . md5((isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '') . wp_salt());
    $count  = (int) get_transient($ip_key);
    if ($count >= 5) {
        siteforge_form_fail('Too many messages. Please try again in a few minutes.', $form, $page);
    }

    $values = [];
    foreach (siteforge_form_fields($type) as $field => $required) {
        $raw = isset($_POST['sf_' . $field]) ? wp_unslash($_POST['sf_' . $field]) : '';
        $v   = $field === 'message' ? sanitize_textarea_field($raw) : sanitize_text_field($raw);
        $v   = mb_substr($v, 0, $field === 'message' ? 5000 : 200);
        if ($field === 'email' && $v !== '') {
            $v = sanitize_email($v);
            if (!is_email($v)) {
                siteforge_form_fail('Please enter a valid email address.', $form, $page);
            }
        }
        if ($field === 'date' && $v !== '') {
            $d = DateTime::createFromFormat('Y-m-d', $v);
            if (!$d || $d->format('Y-m-d') !== $v || $v < current_time('Y-m-d')) {
                siteforge_form_fail('Please choose a date from today on.', $form, $page);
            }
        }
        if ($field === 'time' && $v !== '' && !preg_match('/^\d{2}:\d{2}$/', $v)) {
            siteforge_form_fail('Please enter a valid time.', $form, $page);
        }
        if ($required && $v === '') {
            siteforge_form_fail('Please fill in all required fields.', $form, $page);
        }
        if ($v !== '') {
            $values[$field] = $v;
        }
    }
    set_transient($ip_key, $count + 1, 10 * MINUTE_IN_SECONDS);

    $names = ['contact' => 'Message', 'booking' => 'Booking request', 'newsletter' => 'Newsletter sign-up', 'general' => 'Message'];
    $who   = isset($values['name']) ? $values['name'] : $values['email'];
    $entry = wp_insert_post([
        'post_type'    => 'siteforge_entry',
        'post_status'  => 'private',
        'post_title'   => $names[$type] . ' from ' . $who,
        'post_content' => isset($values['message']) ? $values['message'] : '',
    ], true);
    if (is_wp_error($entry)) {
        siteforge_form_fail('Sorry, your message could not be saved. Please try again.', $form, $page);
    }
    update_post_meta($entry, '_sf_type', $type);
    update_post_meta($entry, '_sf_page', $page);
    update_post_meta($entry, '_sf_fields', $values);

    $to = sanitize_email((string) get_post_meta($page, '_siteforge_notify', true));
    if (!is_email($to)) {
        $to = get_option('admin_email');
    }
    $lines = [];
    foreach ($values as $k => $v) {
        $lines[] = ucfirst($k) . ': ' . $v;
    }
    $lines[] = '';
    $lines[] = 'Page: ' . get_the_title($page) . ' (' . get_permalink($page) . ')';
    $lines[] = 'All messages: ' . admin_url('edit.php?post_type=siteforge_entry');
    $headers = ['Reply-To: ' . $values['email']];
    $mailed  = wp_mail($to, '[' . wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES) . '] ' . $names[$type] . ' from ' . $who, implode("\n", $lines), $headers);
    update_post_meta($entry, '_sf_mailed', $mailed ? '1' : '0');

    if (!empty($_POST['sf_ajax'])) {
        wp_send_json_success(['id' => $entry]);
    }
    wp_safe_redirect(add_query_arg('sf_sent', $form, get_permalink($page)) . '#sf-form-' . $form);
    exit;
}

/** GET /siteforge/v1/entries — recent messages for SiteForge (editors only). */
function siteforge_form_entries(WP_REST_Request $request) {
    $per = min(100, max(1, (int) $request->get_param('per_page') ?: 50));
    $q   = new WP_Query(['post_type' => 'siteforge_entry', 'post_status' => 'private', 'posts_per_page' => $per, 'orderby' => 'date', 'order' => 'DESC', 'no_found_rows' => true]);
    $out = [];
    foreach ($q->posts as $p) {
        $page  = (int) get_post_meta($p->ID, '_sf_page', true);
        $out[] = [
            'id'     => $p->ID,
            'type'   => get_post_meta($p->ID, '_sf_type', true),
            'date'   => get_post_time('c', true, $p),
            'page'   => ['id' => $page, 'title' => get_the_title($page)],
            'fields' => get_post_meta($p->ID, '_sf_fields', true) ?: new stdClass(),
            'mailed' => get_post_meta($p->ID, '_sf_mailed', true) === '1',
        ];
    }
    return $out;
}

add_action('rest_api_init', function () {
    register_rest_route('siteforge/v1', '/entries', [
        'methods'             => 'GET',
        'callback'            => 'siteforge_form_entries',
        'permission_callback' => 'siteforge_connector_can_edit',
    ]);
});
