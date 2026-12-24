<?php
if ( ! function_exists( 'wp_specialchars_decode' ) ) {
	function wp_specialchars_decode( $value, $flags = ENT_NOQUOTES ) {
		return htmlspecialchars_decode( (string) $value, $flags );
	}
}
/**
 * Minimal WordPress stubs so the plugin's real classes can run from the CLI.
 * Loads a sample form through the real sanitizer.
 */
define( 'ABSPATH', __DIR__ );

function __( $text ) { return $text; }
function esc_html__( $text ) { return htmlspecialchars( $text, ENT_QUOTES ); }
function esc_html_e( $text ) { echo htmlspecialchars( $text, ENT_QUOTES ); }
function esc_attr_e( $text ) { echo htmlspecialchars( $text, ENT_QUOTES ); }
function esc_html( $text ) { return htmlspecialchars( (string) $text, ENT_QUOTES ); }
function esc_attr( $text ) { return htmlspecialchars( (string) $text, ENT_QUOTES ); }
function wp_json_encode( $data ) { return json_encode( $data ); }
function wp_kses( $html ) { return $html; }
function shortcode_atts( $defaults, $attributes ) { return array_merge( $defaults, (array) $attributes ); }
function current_user_can() { return true; }
function leadloop_capability() { return 'manage_options'; }
function wp_enqueue_style() {}
function wp_enqueue_script() {}
function sanitize_text_field( $value ) { return trim( preg_replace( '/[\r\n\t ]+/', ' ', strip_tags( (string) $value ) ) ); }
function sanitize_textarea_field( $value ) { return trim( strip_tags( (string) $value ) ); }
function sanitize_email( $value ) { return preg_replace( '/[^a-zA-Z0-9@._+\-]/', '', (string) $value ); }
function is_email( $value ) { return (bool) filter_var( $value, FILTER_VALIDATE_EMAIL ); }
function sanitize_key( $value ) { return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $value ) ); }
function sanitize_hex_color( $value ) { return preg_match( '/^#([A-Fa-f0-9]{3}){1,2}$/', (string) $value ) ? $value : null; }
function sanitize_title( $value ) { return trim( preg_replace( '/[^a-z0-9]+/', '-', strtolower( strip_tags( (string) $value ) ) ), '-' ); }
function absint( $value ) { return abs( (int) $value ); }
if ( ! function_exists( 'mb_substr' ) ) {
	function mb_substr( $value, $start, $length ) { return substr( $value, $start, $length ); }
}
function get_post( $post_id ) {
	return 7 === (int) $post_id ? (object) array( 'ID' => 7, 'post_type' => 'leadloop_form', 'post_status' => 'publish', 'post_title' => 'Quote request' ) : null;
}
function get_post_meta( $post_id, $key ) {
	return '_leadloop_fields' === $key ? $GLOBALS['qa_fields'] : $GLOBALS['qa_settings'];
}

$plugin_dir = getenv( 'LEADLOOP_DIR' );
foreach ( array( 'field-types', 'calculator', 'tags', 'contacts', 'contact-sync', 'forms', 'validator', 'renderer' ) as $class_file ) {
	require $plugin_dir . '/includes/class-leadloop-' . $class_file . '.php';
}

$GLOBALS['qa_fields'] = LeadLoop_Forms::sanitize_fields(
	array(
		array( 'id' => 'first_name', 'type' => 'text', 'label' => 'First name', 'required' => true, 'width' => 'half', 'placeholder' => 'Jane' ),
		array( 'id' => 'email', 'type' => 'email', 'label' => 'Email', 'required' => true, 'width' => 'half', 'placeholder' => 'jane@example.com' ),
		array( 'id' => 'phone', 'type' => 'tel', 'label' => 'Phone', 'help' => 'Optional. We only call about your quote.' ),
		array( 'id' => 'rooms', 'type' => 'number', 'label' => 'Number of rooms', 'required' => true, 'min' => '1', 'max' => '20', 'default' => '1', 'width' => 'half' ),
		array( 'id' => 'service', 'type' => 'select', 'label' => 'Service', 'required' => true, 'width' => 'half', 'placeholder' => 'Choose a service', 'options' => array( array( 'label' => 'Standard clean', 'value' => '40' ), array( 'label' => 'Deep clean', 'value' => '75' ) ) ),
		array( 'id' => 'frequency', 'type' => 'radio', 'label' => 'How often?', 'options' => array( array( 'label' => 'One time', 'value' => '' ), array( 'label' => 'Weekly', 'value' => '' ) ) ),
		array( 'id' => 'extras', 'type' => 'checkbox', 'label' => 'Extras', 'options' => array( array( 'label' => 'Inside oven', 'value' => '25' ), array( 'label' => 'Inside fridge', 'value' => '20' ), array( 'label' => 'Windows', 'value' => '30.5' ) ) ),
		array( 'id' => 'visit_date', 'type' => 'date', 'label' => 'Preferred date', 'width' => 'half' ),
		array( 'id' => 'total', 'type' => 'calculation', 'label' => 'Estimated total', 'formula' => '{rooms} * {service} + {extras}', 'decimals' => 2, 'prefix' => '$', 'width' => 'half' ),
		array( 'id' => 'notes', 'type' => 'textarea', 'label' => 'Anything else?', 'placeholder' => 'Tell us about your home' ),
	)
);

$GLOBALS['qa_settings'] = LeadLoop_Forms::sanitize_settings(
	array(
		'submit_label'    => 'Get my quote',
		'success_message' => "Thank you!\nWe will be in touch soon.",
	),
	$GLOBALS['qa_fields']
);
