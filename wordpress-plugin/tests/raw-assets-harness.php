<?php
/**
 * raw-pages.php: files copied from a site's CSS into uploads. A URL like "x.php?a=.png" must never
 * become a .php file, SVG stays remote, and a file whose bytes don't match its type isn't saved.
 * Run: php wordpress-plugin/tests/raw-assets-harness.php   (exit code 0 = all passed)
 */
define('ABSPATH', __DIR__);
class WP_REST_Request {}
class WP_Http { static function make_absolute_url($ref, $base) { return preg_match('#^https?://#', $ref) ? $ref : 'https://site.test/' . ltrim($ref, '/'); } }
function add_action() {}
function is_wp_error($x) { return false; }
$GLOBALS['responses'] = [];
function wp_safe_remote_get($url) { return ['url' => $url, 'body' => $GLOBALS['responses'][$url] ?? '']; }
function wp_remote_retrieve_body($r) { return $r['body']; }
function wp_remote_retrieve_response_code($r) { return isset($GLOBALS['responses'][$r['url']]) ? 200 : 404; }
require __DIR__ . '/../siteforge-connector/raw-pages.php';

$png = "\x89PNG\r\n\x1a\n" . str_repeat('x', 20);
$GLOBALS['responses'] = [
    'https://site.test/style.css' => 'a{background:url(https://evil.test/x.php?a=.png)} b{background:url("/img/ok.png")} c{background:url(/i/icon.svg)} d{background:url(/img/fake.png?v=1)} @font-face{src:url(/f/a.woff2)}',
    'https://evil.test/x.php?a=.png' => '<?php echo "pwned"; ?>',
    'https://site.test/img/ok.png' => $png,
    'https://site.test/i/icon.svg' => '<svg onload="alert(1)"/>',
    'https://site.test/img/fake.png?v=1' => '<?php system($_GET["c"]); ?>',
    'https://site.test/f/a.woff2' => 'wOF2' . str_repeat('y', 20),
];
$dir = sys_get_temp_dir() . '/sf-raw-' . getmypid(); @mkdir($dir);
$budget = ['files' => 20, 'until' => microtime(true) + 30];
$cssUrl = siteforge_raw_copy_css('https://site.test/style.css', $dir, 'https://wp.test/up', $budget);
$files = array_values(array_diff(scandir($dir), ['.', '..']));
$exts = array_map(fn ($f) => pathinfo($f, PATHINFO_EXTENSION), $files);
$css = file_get_contents($dir . '/' . basename((string) $cssUrl));
$fail = 0;
$check = function ($name, $ok) use (&$fail) { echo ($ok ? 'PASS' : 'FAIL') . "  $name\n"; if (!$ok) $fail++; };
$check('no .php file written', !in_array('php', $exts, true));
$check('no .svg file written', !in_array('svg', $exts, true));
$check('real PNG saved locally', in_array('png', $exts, true) && count(array_filter($exts, fn ($e) => $e === 'png')) === 1);
$check('woff2 font saved locally', in_array('woff2', $exts, true));
$check('fake PNG (PHP inside) not saved, left remote', strpos($css, 'https://site.test/img/fake.png?v=1') !== false);
$check('attacker URL left remote', strpos($css, 'https://evil.test/x.php?a=.png') !== false);
foreach ($files as $f) @unlink("$dir/$f"); @rmdir($dir);
exit($fail ? 1 : 0);
