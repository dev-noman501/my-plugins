<?php
/**
 * REST API routes: public submission endpoints and the builder save endpoint.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Registers and handles REST routes.
 */
class LeadLoop_REST {

	const ROUTE_NAMESPACE = 'leadloop/v1';
	const NONCE_ACTION    = 'leadloop_submit';

	/**
	 * Registers all routes.
	 */
	public static function register_routes() {
		register_rest_route(
			self::ROUTE_NAMESPACE,
			'/token',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'issue_token' ),
				'permission_callback' => '__return_true',
			)
		);

		register_rest_route(
			self::ROUTE_NAMESPACE,
			'/submit/(?P<form_id>\d+)',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'handle_submission' ),
				'permission_callback' => '__return_true',
			)
		);

		register_rest_route(
			self::ROUTE_NAMESPACE,
			'/forms/(?P<form_id>\d+)',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'save_form' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);

		register_rest_route(
			self::ROUTE_NAMESPACE,
			'/workflows/(?P<workflow_id>\d+)',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'save_workflow' ),
				'permission_callback' => array( __CLASS__, 'can_manage' ),
			)
		);
	}

	/**
	 * Permission check for admin routes.
	 *
	 * @return bool
	 */
	public static function can_manage() {
		return current_user_can( leadloop_capability() );
	}

	/**
	 * Issues a fresh submission nonce.
	 *
	 * Forms fetch the nonce at runtime so they keep working on cached pages.
	 *
	 * @return WP_REST_Response
	 */
	public static function issue_token() {
		$response = new WP_REST_Response( array( 'nonce' => wp_create_nonce( self::NONCE_ACTION ) ) );
		$response->header( 'Cache-Control', 'no-store, max-age=0' );

		return $response;
	}

	/**
	 * Handles a public form submission.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function handle_submission( WP_REST_Request $request ) {
		$form   = LeadLoop_Forms::get( (int) $request['form_id'] );
		$params = $request->get_json_params();
		$params = is_array( $params ) ? $params : array();

		if ( ! $form || empty( $form['fields'] ) ) {
			return new WP_Error( 'leadloop_form_not_found', __( 'This form is no longer available.', 'leadloop' ), array( 'status' => 404 ) );
		}

		$success = new WP_REST_Response(
			array(
				'success' => true,
				'message' => $form['settings']['success_message'],
			)
		);

		// A filled honeypot means a bot: report success but store nothing.
		if ( ! empty( $params['website'] ) ) {
			return $success;
		}

		if ( ! is_string( $params['nonce'] ?? null ) || ! wp_verify_nonce( $params['nonce'], self::NONCE_ACTION ) ) {
			return new WP_Error( 'leadloop_invalid_token', __( 'Your session expired. Please try again.', 'leadloop' ), array( 'status' => 403 ) );
		}

		if ( LeadLoop_Rate_Limiter::is_limited( $form['id'] ) ) {
			return new WP_Error( 'leadloop_rate_limited', __( 'You have sent this form several times in a short while. Please wait a few minutes and try again.', 'leadloop' ), array( 'status' => 429 ) );
		}

		$values = isset( $params['fields'] ) && is_array( $params['fields'] ) ? $params['fields'] : array();
		$result = LeadLoop_Validator::process( $form, $values );

		if ( $result['errors'] ) {
			return new WP_REST_Response(
				array(
					'success' => false,
					'errors'  => $result['errors'],
				),
				422
			);
		}

		$page_url      = is_string( $params['page_url'] ?? null ) ? $params['page_url'] : '';
		$submission_id = LeadLoop_Submissions::insert( $form['id'], $result['entry'], $page_url );

		if ( ! $submission_id ) {
			return new WP_Error( 'leadloop_save_failed', __( 'Your submission could not be saved. Please try again.', 'leadloop' ), array( 'status' => 500 ) );
		}

		// The contact is saved only once the submission is, so a failed save starts no workflow.
		$contact_id = LeadLoop_Contact_Sync::from_submission( $form, $result['entry'] );

		if ( $contact_id ) {
			LeadLoop_Submissions::set_contact( $submission_id, $contact_id );
		}

		LeadLoop_Rate_Limiter::hit( $form['id'] );
		LeadLoop_Mailer::send( $form, $result['entry'] );

		/**
		 * Fires after a submission is stored and its emails are sent.
		 *
		 * @param int   $submission_id Submission ID.
		 * @param array $form          Form data.
		 * @param array $entry         Clean answers: id, label, type, value.
		 * @param int   $contact_id    Contact the submission belongs to, or 0 for none.
		 */
		do_action( 'leadloop_submission_created', $submission_id, $form, $result['entry'], $contact_id );

		return $success;
	}

	/**
	 * Saves a form from the builder. A form_id of 0 creates a new form.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function save_form( WP_REST_Request $request ) {
		$params = $request->get_json_params();
		$params = is_array( $params ) ? $params : array();

		$form_id = LeadLoop_Forms::save(
			(int) $request['form_id'],
			is_string( $params['title'] ?? null ) ? $params['title'] : '',
			$params['fields'] ?? array(),
			$params['settings'] ?? array()
		);

		if ( is_wp_error( $form_id ) ) {
			return $form_id;
		}

		return new WP_REST_Response(
			array(
				'id'   => $form_id,
				'form' => LeadLoop_Forms::get( $form_id ),
			)
		);
	}

	/**
	 * Saves a workflow from the editor. A workflow_id of 0 creates a new workflow.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function save_workflow( WP_REST_Request $request ) {
		$params = $request->get_json_params();

		$workflow_id = LeadLoop_Workflows::save( (int) $request['workflow_id'], is_array( $params ) ? $params : array() );

		if ( is_wp_error( $workflow_id ) ) {
			return $workflow_id;
		}

		return new WP_REST_Response(
			array(
				'id'       => $workflow_id,
				'workflow' => LeadLoop_Workflows::get( $workflow_id ),
			)
		);
	}
}
