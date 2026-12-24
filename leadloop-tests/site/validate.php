<?php
// Reads a submission payload on stdin and answers like the REST submit handler (validation part).
require __DIR__ . '/stubs.php';
$params = json_decode( stream_get_contents( STDIN ), true );
$form   = LeadLoop_Forms::get( 7 );
$result = LeadLoop_Validator::process( $form, is_array( $params['fields'] ?? null ) ? $params['fields'] : array() );
echo json_encode(
	$result['errors']
		? array( 'status' => 422, 'body' => array( 'success' => false, 'errors' => $result['errors'] ) )
		: array( 'status' => 200, 'body' => array( 'success' => true, 'message' => $form['settings']['success_message'] ), 'entry' => $result['entry'] )
);
