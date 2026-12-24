<?php
/**
 * Standalone checks for the calculator, form sanitizer, validator and workflow step sanitizer.
 * Stubs the few WordPress functions those classes call.
 *
 * Usage: php backend-test.php <plugin-dir>
 */

define( 'ABSPATH', __DIR__ );

function __( $text ) {
	return $text;
}
function sanitize_text_field( $value ) {
	return trim( preg_replace( '/[\r\n\t ]+/', ' ', strip_tags( (string) $value ) ) );
}
function sanitize_textarea_field( $value ) {
	return trim( strip_tags( (string) $value ) );
}
function sanitize_email( $value ) {
	return preg_replace( '/[^a-zA-Z0-9@._+\-]/', '', (string) $value );
}
function is_email( $value ) {
	return (bool) filter_var( $value, FILTER_VALIDATE_EMAIL );
}
function sanitize_key( $value ) {
	return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $value ) );
}
function sanitize_hex_color( $value ) {
	return preg_match( '/^#([A-Fa-f0-9]{3}){1,2}$/', (string) $value ) ? $value : null;
}
// WordPress ships this polyfill in wp-includes/compat.php.
if ( ! function_exists( 'mb_substr' ) ) {
	function mb_substr( $value, $start, $length ) {
		return substr( $value, $start, $length );
	}
}
function sanitize_title( $value ) { return trim( preg_replace( '/[^a-z0-9]+/', '-', strtolower( strip_tags( (string) $value ) ) ), '-' ); }
function absint( $value ) {
	return abs( (int) $value );
}
function wp_generate_password( $length ) {
	return substr( str_repeat( 'abcdefgh', 8 ), 0, $length );
}

if ( ! function_exists( 'wp_specialchars_decode' ) ) {
	function wp_specialchars_decode( $value, $flags = ENT_NOQUOTES ) {
		return htmlspecialchars_decode( (string) $value, $flags );
	}
}

$plugin_dir = rtrim( $argv[1], '/\\' );
require $plugin_dir . '/includes/class-leadloop-field-types.php';
require $plugin_dir . '/includes/class-leadloop-calculator.php';
require $plugin_dir . '/includes/class-leadloop-tags.php';
require $plugin_dir . '/includes/class-leadloop-contacts.php';
require $plugin_dir . '/includes/class-leadloop-contact-sync.php';
require $plugin_dir . '/includes/class-leadloop-forms.php';
require $plugin_dir . '/includes/class-leadloop-validator.php';
require $plugin_dir . '/includes/class-leadloop-workflows.php';

$failures = 0;
function check( $name, $actual, $expected ) {
	global $failures;
	$ok = $actual === $expected;
	if ( ! $ok ) {
		++$failures;
	}
	echo ( $ok ? 'PASS' : 'FAIL' ) . "  $name" . ( $ok ? '' : '  got ' . var_export( $actual, true ) . ' expected ' . var_export( $expected, true ) ) . "\n";
}

// Calculator. The same cases are run against the JS evaluator.
$cases = json_decode( file_get_contents( __DIR__ . '/formula-cases.json' ), true );
foreach ( $cases as $case ) {
	$result = LeadLoop_Calculator::evaluate( $case['formula'], $case['numbers'] );
	check( 'calc: ' . $case['formula'], null === $result ? null : round( $result, 6 ), null === $case['expected'] ? null : round( (float) $case['expected'], 6 ) );
}

// Result formatting. The same cases are run against the JS formatter.
foreach ( json_decode( file_get_contents( __DIR__ . '/format-cases.json' ), true ) as $case ) {
	check( 'format: ' . $case['value'] . ' with ' . $case['decimals'] . ' decimals', number_format( $case['value'], $case['decimals'], '.', '' ), $case['expected'] );
}

// Sanitizer.
$fields = LeadLoop_Forms::sanitize_fields(
	array(
		array( 'id' => 'Name 1!', 'type' => 'text', 'label' => '<b>Name</b>', 'required' => 1, 'width' => 'half' ),
		array( 'id' => 'name1', 'type' => 'email', 'label' => 'Email', 'required' => true ),
		array( 'id' => '9bad', 'type' => 'number', 'label' => 'Qty', 'min' => '1', 'max' => '10', 'formula' => 'x' ),
		array( 'id' => 'size', 'type' => 'select', 'label' => 'Size', 'options' => array( array( 'label' => 'Small', 'value' => '10' ), array( 'label' => 'Small', 'value' => '99' ), array( 'label' => 'Large', 'value' => '' ) ) ),
		array( 'id' => 'extras', 'type' => 'checkbox', 'label' => 'Extras', 'options' => array( array( 'label' => 'Wax', 'value' => '5' ), array( 'label' => 'Polish', 'value' => '7.5' ) ) ),
		array( 'id' => 'total', 'type' => 'calculation', 'label' => 'Total', 'formula' => '{number} * {size} + {extras};<?', 'decimals' => 9, 'prefix' => '$' ),
		array( 'id' => 'evil', 'type' => 'script', 'label' => 'x' ),
		'not-an-array',
	)
);
check( 'sanitize: unknown type and junk dropped', count( $fields ), 6 );
check( 'sanitize: id normalised', $fields[0]['id'], 'name1' );
check( 'sanitize: duplicate id made unique', $fields[1]['id'], 'name1_2' );
check( 'sanitize: id starting with digit falls back to type', $fields[2]['id'], 'number' );
check( 'sanitize: label tags stripped', $fields[0]['label'], 'Name' );
check( 'sanitize: width kept', $fields[0]['width'], 'half' );
check( 'sanitize: number has no formula key', isset( $fields[2]['formula'] ), false );
check( 'sanitize: duplicate option label dropped', count( $fields[3]['options'] ), 2 );
check( 'sanitize: empty option value falls back to label', $fields[3]['options'][1]['value'], 'Large' );
check( 'sanitize: formula stripped of illegal chars', $fields[5]['formula'], '{number} * {size} + {extras}' );
check( 'sanitize: decimals capped', $fields[5]['decimals'], 4 );

$settings = LeadLoop_Forms::sanitize_settings(
	array(
		'submit_label' => '',
		'notify_enabled' => 1,
		'notify_to'   => 'a@example.com, not-an-email, b@example.com',
		'reply_field' => 'name1',
		'style'       => array( 'accent' => 'red; background:url(x)', 'radius' => '-12', 'button_full' => 'yes' ),
	),
	$fields
);
check( 'settings: empty submit label falls back', $settings['submit_label'], 'Submit' );
check( 'settings: invalid recipients dropped', $settings['notify_to'], 'a@example.com, b@example.com' );
check( 'settings: reply field must be an email field', $settings['reply_field'], '' );
check( 'settings: invalid colour falls back', $settings['style']['accent'], '#2563eb' );
check( 'settings: negative int made positive', $settings['style']['radius'], 12 );
check( 'settings: bool cast', $settings['style']['button_full'], true );

$limits = LeadLoop_Forms::sanitize_settings( array( 'style' => array( 'radius' => '999', 'font_size' => '2', 'gap' => '500', 'max_width' => '10' ) ), $fields )['style'];
check( 'settings: style numbers above the limit are capped', array( $limits['radius'], $limits['gap'] ), array( 50, 80 ) );
check( 'settings: style numbers below the limit are raised', array( $limits['font_size'], $limits['max_width'] ), array( 10, 240 ) );

$high = LeadLoop_Forms::sanitize_settings( array( 'style' => array( 'font_size' => '99', 'max_width' => '99999' ) ), $fields )['style'];
check( 'settings: font size and width are capped too', array( $high['font_size'], $high['max_width'] ), array( 40, 2000 ) );

// Nested arrays where one value is expected must not reach the sanitizers.
$notices = array();
set_error_handler(
	static function ( $level, $message ) use ( &$notices ) {
		$notices[] = $message;
		return true;
	}
);
$nested_fields   = LeadLoop_Forms::sanitize_fields(
	array(
		array( 'id' => array( 'x' ), 'type' => 'text', 'label' => array( 'Nested' ), 'placeholder' => array( array( 'deep' ) ) ),
		array( 'id' => 'pick', 'type' => 'select', 'label' => 'Pick', 'options' => array( array( 'label' => array( 'bad' ), 'value' => '1' ), array( 'label' => 'Good', 'value' => array( 2 ) ) ) ),
	)
);
$nested_settings = LeadLoop_Forms::sanitize_settings( array( 'submit_label' => array( 'Send' ), 'notify_to' => array( 'a@example.com' ), 'style' => array( 'accent' => array( '#000000' ), 'radius' => array( 9 ) ) ), $nested_fields );
restore_error_handler();
check( 'nested: fields with array values are still saved', count( $nested_fields ), 2 );
check( 'nested: array label is dropped, not turned into text', strpos( $nested_fields[0]['label'], 'Array' ), false );
check( 'nested: array id falls back to the field type', $nested_fields[0]['id'], 'text' );
check( 'nested: option with an array label is dropped, array value falls back to the label', array_column( $nested_fields[1]['options'], 'value' ), array( 'Good' ) );
check( 'nested: array settings fall back to the defaults', array( $nested_settings['submit_label'], $nested_settings['style']['accent'], $nested_settings['style']['radius'] ), array( 'Submit', '#2563eb', LeadLoop_Forms::sanitize_settings( array(), $nested_fields )['style']['radius'] ) );
check( 'nested: no PHP warnings or notices', $notices, array() );

$settings_ok = LeadLoop_Forms::sanitize_settings( array( 'reply_field' => 'name1_2' ), $fields );
check( 'settings: valid reply field kept', $settings_ok['reply_field'], 'name1_2' );

// Validator.
$form = array( 'fields' => $fields );

$good = LeadLoop_Validator::process(
	$form,
	array( 'name1' => ' Ali <script>x</script>', 'name1_2' => 'ali@example.com', 'number' => '3', 'size' => 'Small', 'extras' => array( 'Wax', 'Polish' ), 'total' => '999999' )
);
check( 'validate: no errors on good data', $good['errors'], array() );
check( 'validate: text sanitized', $good['entry'][0]['value'], 'Ali x' );
check( 'validate: checkbox joined', $good['entry'][4]['value'], 'Wax, Polish' );
check( 'validate: total computed on server, client value ignored', $good['entry'][5]['value'], '$42.5000' );

$bad = LeadLoop_Validator::process(
	$form,
	array( 'name1' => '', 'name1_2' => 'nope', 'number' => '11', 'size' => 'Huge', 'extras' => array( 'Wax', 'Hack' ) )
);
check( 'validate: required', $bad['errors']['name1'] ?? '', 'This field is required.' );
check( 'validate: email', $bad['errors']['name1_2'] ?? '', 'Please enter a valid email address.' );
check( 'validate: max', $bad['errors']['number'] ?? '', 'Please enter a number of 10 or less.' );
check( 'validate: unknown select option', $bad['errors']['size'] ?? '', 'Please choose a valid option.' );
check( 'validate: unknown checkbox option', $bad['errors']['extras'] ?? '', 'Please choose a valid option.' );

$odd = LeadLoop_Validator::process( $form, array( 'name1' => array( 'x' ), 'name1_2' => 'a@example.com', 'number' => 'abc', 'extras' => 'Wax' ) );
check( 'validate: array for text field treated as empty', $odd['errors']['name1'] ?? '', 'This field is required.' );
check( 'validate: non-numeric number', $odd['errors']['number'] ?? '', 'Please enter a number.' );
check( 'validate: string for checkbox treated as none', $odd['entry'][4]['value'], '' );

foreach ( array( '1e999', '-1e999', 'INF', 'NAN' ) as $huge ) {
	$infinite = LeadLoop_Validator::process( $form, array( 'name1' => 'Ali', 'name1_2' => 'a@example.com', 'number' => $huge ) );
	check( 'validate: number ' . $huge . ' is refused', $infinite['errors']['number'] ?? '', 'Please enter a number.' );
}

// Contacts and tags (pure helpers; database paths are covered by the browser QA).
check( 'tags: parse trims, dedupes by slug, drops empties', LeadLoop_Tags::parse_names( ' New Lead, website ,, new lead,<b>VIP</b> ' ), array( 'New Lead', 'website', 'VIP' ) );
check( 'contacts: phone normalised to digits', LeadLoop_Contacts::normalize_phone( '+1 (555) 010-2000' ), '+15550102000' );
check( 'contacts: phone without plus', LeadLoop_Contacts::normalize_phone( '0300-1234567' ), '03001234567' );
check( 'contacts: phone with no digits is empty', LeadLoop_Contacts::normalize_phone( 'n/a' ), '' );
check( 'contacts: email lower-cased', LeadLoop_Contacts::normalize_email( ' Jane@Example.COM ' ), 'jane@example.com' );
check( 'contacts: invalid email is empty', LeadLoop_Contacts::normalize_email( 'jane@' ), '' );

$contact_settings = LeadLoop_Forms::sanitize_settings(
	array( 'contact_tags' => ' Lead , lead, <i>Hot</i>', 'contact_name_field' => 'name1', 'contact_email_field' => 'name1', 'contact_phone_field' => 'missing' ),
	$fields
);
check( 'settings: contacts on by default', $contact_settings['contact_enabled'], true );
check( 'settings: contact tags cleaned', $contact_settings['contact_tags'], 'Lead, Hot' );
check( 'settings: name field must be a text field', $contact_settings['contact_name_field'], 'name1' );
check( 'settings: email field of the wrong type is reset', $contact_settings['contact_email_field'], '' );
check( 'settings: unknown phone field is reset', $contact_settings['contact_phone_field'], '' );
check( 'settings: contacts can be switched off', LeadLoop_Forms::sanitize_settings( array( 'contact_enabled' => false ), $fields )['contact_enabled'], false );

// Workflow steps.
$notices = array();
set_error_handler(
	static function ( $level, $message ) use ( &$notices ) {
		$notices[] = $message;
		return true;
	}
);
$steps = LeadLoop_Workflows::sanitize_steps(
	array(
		array( 'type' => 'condition', 'rule' => 'field_empty', 'field_id' => 'text_1' ),
		array( 'type' => 'condition', 'rule' => 'field_equals', 'field_id' => 'text_1', 'value' => array( 'x' ) ),
		array( 'type' => 'condition', 'rule' => 'field_greater', 'field_id' => 'number_1', 'value' => 100 ),
	)
);
restore_error_handler();
check( 'workflow: condition without a value saves an empty value', $steps[0]['value'] ?? null, '' );
check( 'workflow: condition with an array value saves an empty value', $steps[1]['value'] ?? null, '' );
check( 'workflow: condition with a number keeps it as text', $steps[2]['value'] ?? null, '100' );
check( 'workflow: no PHP warnings or notices', $notices, array() );

echo $failures ? "\n$failures FAILED\n" : "\nALL PASSED\n";
exit( $failures ? 1 : 0 );
