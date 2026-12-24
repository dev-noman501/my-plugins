<?php
// Prints the builder's start-up data for a new form, built from the plugin's real classes.
require __DIR__ . '/stubs.php';
$defaults = LeadLoop_Forms::default_settings();
echo json_encode(
	array(
		'form'          => array( 'id' => 0, 'title' => '', 'fields' => array(), 'settings' => $defaults ),
		'fieldTypes'    => LeadLoop_Field_Types::all(),
		'styleDefaults' => $defaults['style'],
		'restUrl'       => '/wp-json/leadloop/v1/',
		'nonce'         => 'qa-nonce',
		'formsUrl'      => '/forms',
		'builderUrl'    => '/?page=leadloop-builder',
		'shortcodeTag'  => LeadLoop_Renderer::SHORTCODE,
		'adminEmail'    => 'owner@example.com',
	)
);
