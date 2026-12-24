<?php
// Prints a full page containing the form rendered by the plugin's real renderer.
require __DIR__ . '/stubs.php';
$form_html = LeadLoop_Renderer::render_shortcode( array( 'id' => 7 ) );
?>
<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Form QA</title>
<link rel="stylesheet" href="/plugin/assets/css/frontend.css">
<style>body{font-family:system-ui,sans-serif;margin:0;padding:24px;background:#f3f4f6}main{background:#fff;padding:24px;border-radius:12px;max-width:820px;margin:0 auto}</style>
</head><body><main><h1>Request a quote</h1>
<?php echo $form_html; ?>
</main>
<script>window.leadloopFrontend = { restUrl: '/wp-json/leadloop/v1/', i18n: { sending: 'Sending…', failed: 'Something went wrong. Please try again.', fix: 'Please correct the highlighted fields.' } };</script>
<script src="/plugin/assets/js/frontend.js"></script>
</body></html>
