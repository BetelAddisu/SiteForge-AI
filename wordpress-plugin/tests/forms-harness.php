<?php
/**
 * Minimal harness for forms.php with stubbed WordPress functions.
 * Run: php wordpress-plugin/tests/forms-harness.php   (exit code 0 = all passed)
 * Not a replacement for testing on a real WordPress site.
 */
define('ABSPATH', __DIR__);
define('DAY_IN_SECONDS', 86400);
define('MINUTE_IN_SECONDS', 60);

class SfExit extends Exception { public $payload; function __construct($p) { $this->payload = $p; parent::__construct('exit'); } }
class WP_Error { public $m; function __construct($c, $m = '') { $this->m = $m; } }
class WP_REST_Request { private $p; function __construct($p = []) { $this->p = $p; } function get_param($k) { return $this->p[$k] ?? null; } }

$GLOBALS['sf'] = ['meta' => [], 'posts' => [], 'mail' => [], 'transients' => [], 'actions' => [], 'shortcodes' => []];
function add_action($h, $cb) { $GLOBALS['sf']['actions'][$h][] = $cb; }
function add_shortcode($t, $cb) { $GLOBALS['sf']['shortcodes'][$t] = $cb; }
function register_post_type() {}
function register_rest_route() {}
function add_meta_box() {}
function shortcode_atts($d, $a) { return array_merge($d, array_intersect_key((array) $a, $d)); }
function esc_attr($s) { return htmlspecialchars((string) $s, ENT_QUOTES); }
function esc_html($s) { return htmlspecialchars((string) $s, ENT_QUOTES); }
function esc_url($s) { return $s; }
function admin_url($p = '') { return 'https://wp.test/wp-admin/' . $p; }
function home_url($p = '') { return 'https://wp.test' . $p; }
function get_the_ID() { return 10; }
function current_time($f) { return date($f); }
function sanitize_text_field($s) { return trim(preg_replace('/[\r\n\t ]+/', ' ', strip_tags((string) $s))); }
function sanitize_textarea_field($s) { return trim(strip_tags((string) $s)); }
function sanitize_key($s) { return preg_replace('/[^a-z0-9_\-]/', '', strtolower((string) $s)); }
function sanitize_email($s) { return preg_replace('/[^a-zA-Z0-9@._+\-]/', '', (string) $s); }
function is_email($s) { return (bool) filter_var($s, FILTER_VALIDATE_EMAIL); }
function wp_unslash($s) { return $s; }
function wp_salt() { return 'salt'; }
function absint($v) { return abs((int) $v); }
function get_post_meta($id, $k, $single = false) { return $GLOBALS['sf']['meta'][$id][$k] ?? ''; }
function update_post_meta($id, $k, $v) { $GLOBALS['sf']['meta'][$id][$k] = $v; }
function get_transient($k) { return $GLOBALS['sf']['transients'][$k] ?? false; }
function set_transient($k, $v) { $GLOBALS['sf']['transients'][$k] = $v; }
function get_option($k) { return $k === 'admin_email' ? 'admin@wp.test' : null; }
function get_permalink($id) { return 'https://wp.test/page-' . $id . '/'; }
function get_the_title($id) { return 'Page ' . $id; }
function get_bloginfo() { return 'Test Site'; }
function wp_specialchars_decode($s) { return $s; }
function is_wp_error($x) { return $x instanceof WP_Error; }
function wp_insert_post($arr) { $id = 100 + count($GLOBALS['sf']['posts']); $GLOBALS['sf']['posts'][$id] = $arr; return $id; }
function wp_mail($to, $subject, $body, $headers) { $GLOBALS['sf']['mail'][] = compact('to', 'subject', 'body', 'headers'); return true; }
function add_query_arg($k, $v = null, $url = null) { if (is_array($k)) { $url = $v; $q = http_build_query($k); } else { $q = $k . '=' . $v; } return $url . '?' . $q; }
function wp_safe_redirect($u) { throw new SfExit(['redirect' => $u]); }
function wp_send_json_success($d) { throw new SfExit(['success' => true, 'data' => $d]); }
function wp_send_json_error($d, $code = 400) { throw new SfExit(['success' => false, 'data' => $d]); }

require dirname(__DIR__) . '/siteforge-connector/forms.php';

$fail = 0;
function check($name, $ok) { global $fail; echo ($ok ? 'PASS' : 'FAIL') . "  $name\n"; if (!$ok) $fail++; }
function submit($post) {
    $_POST = $post; $_SERVER['REMOTE_ADDR'] = $post['_ip'] ?? '1.2.3.4';
    try { siteforge_form_handle(); } catch (SfExit $e) { return $e->payload; }
    return null;
}
$base = ['sf_page' => 10, 'sf_form' => 1, 'sf_ts' => time() - 10, 'sf_ajax' => '1'];
update_post_meta(10, '_siteforge_page', '1');
update_post_meta(10, '_siteforge_notify', 'owner@biz.test');

// Shortcode output
$html = siteforge_form_shortcode(['type' => 'booking', 'services' => 'Cut,Colour', 'title' => '<b>Book</b>']);
check('booking form has date + service options', strpos($html, 'name="sf_date"') && strpos($html, '<option>Colour</option>'));
check('title is escaped', strpos($html, '&lt;b&gt;Book') !== false);
check('unknown type falls back to contact', strpos(siteforge_form_shortcode(['type' => 'x']), 'sf-form-contact') !== false);

// Valid contact
$r = submit($base + ['sf_type' => 'contact', 'sf_name' => 'Abebe', 'sf_email' => 'a@x.test', 'sf_message' => "Hello\nthere"]);
check('valid contact is accepted', $r['success'] === true);
$m = end($GLOBALS['sf']['mail']);
check('email goes to the page notify address, not the visitor', $m['to'] === 'owner@biz.test');
check('reply-to is the visitor', $m['headers'][0] === 'Reply-To: a@x.test');
$id = $r['data']['id'];
check('entry stored with fields', get_post_meta($id, '_sf_fields')['name'] === 'Abebe' && get_post_meta($id, '_sf_mailed') === '1');

// Booking validation
check('booking in the past is refused', submit($base + ['sf_type' => 'booking', 'sf_name' => 'B', 'sf_email' => 'b@x.test', 'sf_date' => '2001-01-01'])['success'] === false);
check('booking with a valid date is accepted', submit($base + ['sf_type' => 'booking', 'sf_name' => 'B', 'sf_email' => 'b@x.test', 'sf_date' => date('Y-m-d', time() + 86400 * 3), 'sf_time' => '10:30', '_ip' => '9.9.9.9'])['success'] === true);
check('bad email refused', submit($base + ['sf_type' => 'newsletter', 'sf_email' => 'nope', '_ip' => '9.9.9.8'])['success'] === false);
check('missing required field refused', submit($base + ['sf_type' => 'contact', 'sf_email' => 'a@x.test', '_ip' => '9.9.9.7'])['success'] === false);

// Spam / abuse
check('honeypot refused', submit($base + ['sf_type' => 'newsletter', 'sf_email' => 'a@x.test', 'sf_website' => 'spam', '_ip' => '8.8.8.1'])['success'] === false);
check('too fast refused', submit(['sf_ts' => time()] + $base + ['sf_type' => 'newsletter', 'sf_email' => 'a@x.test', '_ip' => '8.8.8.2'])['success'] === false);
check('non-SiteForge page refused', submit(['sf_page' => 11] + $base + ['sf_type' => 'newsletter', 'sf_email' => 'a@x.test', '_ip' => '8.8.8.3'])['success'] === false);
$mailsBefore = count($GLOBALS['sf']['mail']);
$results = [];
for ($i = 0; $i < 7; $i++) $results[] = submit($base + ['sf_type' => 'newsletter', 'sf_email' => "n$i@x.test", '_ip' => '7.7.7.7'])['success'];
check('6th+ message within 10 minutes refused', $results === [true, true, true, true, true, false, false]);
check('visitor cannot choose the recipient', !in_array('evil@x.test', array_column($GLOBALS['sf']['mail'], 'to'), true) && submit($base + ['sf_type' => 'newsletter', 'sf_email' => 'z@x.test', 'to' => 'evil@x.test', '_ip' => '6.6.6.6']) && end($GLOBALS['sf']['mail'])['to'] === 'owner@biz.test');

// Fallback without JS: redirect back to the page
$r = submit(['sf_ajax' => null] + $base + ['sf_type' => 'newsletter', 'sf_email' => 'r@x.test', '_ip' => '5.5.5.5']);
check('without JS it redirects back with sf_sent', strpos($r['redirect'], 'page-10/?sf_sent=1#sf-form-1') !== false);
// Admin email fallback
update_post_meta(10, '_siteforge_notify', '');
submit($base + ['sf_type' => 'newsletter', 'sf_email' => 'q@x.test', '_ip' => '4.4.4.4']);
check('falls back to the admin email', end($GLOBALS['sf']['mail'])['to'] === 'admin@wp.test');

echo $fail ? "\n$fail failed\n" : "\nall passed\n";
exit($fail ? 1 : 0);
