<?php
// Answers a builder save like the REST endpoint: runs the payload through the plugin's real sanitizers.
require __DIR__ . '/stubs.php';
$params   = json_decode( stream_get_contents( STDIN ), true );
$fields   = LeadLoop_Forms::sanitize_fields( $params['fields'] ?? array() );
$settings = LeadLoop_Forms::sanitize_settings( $params['settings'] ?? array(), $fields );
echo json_encode(
	array(
		'id'   => 12,
		'form' => array(
			'id'       => 12,
			'title'    => sanitize_text_field( $params['title'] ?? '' ),
			'fields'   => $fields,
			'settings' => $settings,
		),
	)
);
